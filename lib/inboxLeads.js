// Turns enquiry emails in the business inbox into leads (and applies a client's replies to the lead they belong to).
import { detectBillTo, getBillTo, setBillTo, mentionsOtherHousehold } from "./billTo";
// Pure logic, no network: the route (app/api/leads/inbox) reads the mailbox and calls these.
//
// Deliberately cautious, like the text version: an email only becomes a NEW lead when it is the first message of a conversation
// (not a reply), is from a person rather than a mailing list or a robot, reads like a fencing enquiry, and says where (a suburb or
// street) or how to reach them (a phone number). Everything else is ignored, and the email itself is never stored whole — only a
// short cleaned-up version of what the client wrote, with the quoted history and signatures stripped.
import { detectEnquiry, extractAddress, localPhone } from "./enquiry";
import { isWebsiteForm } from "./websiteForm";
import { parseAvailability, parseNotesAvailability, withAvailability, detectCancellation } from "./availability";
import { BIZ } from "./constants";
import { isPlaceholderName, introducedName } from "./leadName";
import { relevantParts } from "./relevant";
import { noteReferral } from "./referrals";
import { detectVisitRequest, visitWantedLine, VISIT_WANTED, NO_VISIT } from "./visitRequest";

const tail = (s) => String(s || "").replace(/\D/g, "").slice(-9);

// Header block (as the raw text IMAP gives it) -> { name: value } with lower-case names.
export function headerMap(raw) {
  const out = {};
  const unfolded = String(raw || "").replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const i = line.indexOf(":");
    if (i > 0) out[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return out;
}

const ROBOT = /^(?:no-?reply|do-?not-?reply|donotreply|mailer-daemon|postmaster|notifications?|alerts?|news(?:letter)?|marketing|bounce[s]?|automated|billing|orders?|receipts?|system|updates?|deploy|support|helpdesk|customer-?(?:care|service|support)|webmaster|root|daemon|api|bot)\b/i;
const HIPAGES = /(?:^|\.)(?:hipages\.com\.au|viteknologies\.com\.au)$/i; // hipages and the systems that send its emails
const AUTOMATED = /\b(?:customer\s+support\s+team|like\s+us\s+on\s+facebook|you\s+will\s+shortly\s+receive|(?:we're|we\s+are)\s+pleased\s+to\s+let\s+you\s+know|this\s+is\s+an?\s+automated|dear\s+artie\s+(?:campbell|lyons)|manage\s+your\s+preferences)\b/i;
const FIRST_PERSON = /\b(?:i|i'm|im|i'd|i've|ive|we|we're|we'd|we've|my|our|me|us)\b|\b(?:can|could|would|do|are)\s+you\b/i;
const SPAM = /\b(?:seo|backlinks?|guest post|web ?(?:site )?design|google (?:ranking|rankings|maps)|digital marketing|lead generation|crypto|bitcoin|loan offer|verify your|click here|unsubscribe|your invoice|payment (?:received|confirmation)|order confirmation)\b/i;

// What kind of email is this, going by its envelope and headers alone (before downloading the whole message)?
//   "hipages" -> a hipages email (handled by lib/hipages.js)      "client" -> might be from a person       null -> ignore
export function classifyWhy({ address, subject, headers = {}, self = "" }) {
  const addr = String(address || "").toLowerCase();
  const [local = "", domain = ""] = addr.split("@");
  if (!addr || !domain) return { kind: null, why: "no sender address" };
  if (HIPAGES.test(domain)) return { kind: "hipages" };
  // a machine's address (many labels, "prod", "aws") is never a customer
  if (domain.split(".").length >= 5 || /(?:^|[.-])(?:prod|staging|internal|compute|amazonaws)(?:[.-]|$)/.test(domain)) return { kind: null, why: "looks like a machine's address" };
  if (self && addr === String(self).toLowerCase()) return { kind: null, why: "from your own address" };
  // your own website's quote form (Formspree sends it from noreply@, which would otherwise count as automated)
  if (isWebsiteForm({ address: addr, subject })) return { kind: "website" };
  // a property manager's work order (PropertyMe etc.) is a job approval, even though it has an unsubscribe link: see lib/workOrder.js
  if (/\bwork\s*order\b/i.test(subject || "") && !/^\s*(?:re|fwd?)\s*:/i.test(subject || "")) return { kind: "workorder" };
  if (ROBOT.test(local)) return { kind: null, why: `the sender's address (${local}@) looks automated` };
  if (headers["list-unsubscribe"] || headers["list-id"]) return { kind: null, why: "it has a mailing-list / unsubscribe header" };
  if (/^(?:bulk|list|junk)$/i.test(headers.precedence || "")) return { kind: null, why: "it's marked as bulk mail" };
  const auto = headers["auto-submitted"];
  if (auto && !/^no$/i.test(auto)) return { kind: null, why: "it's marked as an automatic message" };
  if (/^\s*(?:out of office|automatic reply|undeliverable|delivery status)/i.test(subject || "")) return { kind: null, why: "an automatic reply" };
  return { kind: "client" };
}
export const classify = (args) => classifyWhy(args).kind;

// A forward that isn't part of an email thread ("Fwd: Fence quote" with no in-reply-to): someone passing an enquiry on, not a reply.
export const isPlainForward = ({ subject, headers = {} }) => /^\s*fwd?\s*:/i.test(subject || "") && !headers["in-reply-to"] && !headers.references;

// The street address in a subject line ("Fence Quote Request (22 Bellagio Cr, Coomera)"): the sender chose to put it there, so it beats
// one that only comes up in the body ("between 22 and 24 Bellagio Crescent").
const subjectAddress = (subject) => {
  const a = extractAddress(subject || "");
  return a && /^\d/.test(a.street) ? a : null;
};

// Is this message part of a conversation already under way (a reply, or one that quotes an earlier email)?
export const isReply = ({ subject, headers = {} }) => !!(headers["in-reply-to"] || headers.references) || /^\s*(?:re|fwd?)\s*:/i.test(subject || "");

// The new part of an email: quoted history ("On … wrote:", "> …", forwarded blocks) and phone-app signatures removed.
export function cleanBody(text) {
  const lines = String(text || "").replace(/\r/g, "").replace(/[​-‍﻿]/g, "").split("\n");
  const kept = [];
  for (const [at, line] of lines.entries()) {
    if (/^\s*(?:on\s.+\bwrote:?|on\s.+,\s*at\s.+\bwrote:?)\s*$/i.test(line)) break;
    // Gmail wraps a long "On Tue, 8 Dec … <address> wrote:" heading onto two or three lines
    if (/^\s*on\s+(?:mon|tue|wed|thu|fri|sat|sun|\d)/i.test(line) && [1, 2].some((n) => /\bwrote:\s*$/i.test(lines.slice(at, at + n + 1).join(" ")))) break;
    if (/^\s*on\s.{5,80}$/i.test(line) && kept.length && /wrote:?\s*$/i.test(`${line} `)) break;
    if (/^\s*-{2,}\s*(?:original message|forwarded message)/i.test(line)) break;
    if (/^\s*(?:from|sent):\s.+/i.test(line) && kept.length > 2) break;
    if (/^\s*>/.test(line)) continue;
    if (/^\s*(?:sent from my .+|get outlook for .+|sent from (?:mail|yahoo mail|outlook).*)\s*$/i.test(line)) continue;
    kept.push(line);
  }
  return kept.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

// A phone number written in the message (not the business's own). -> "0472529008" or ""
export function findPhone(text) {
  const t = String(text || "").replace(/\((0[2-8])\)/g, "$1"); // "(07) 5555 1234"
  const found = [];
  for (const m of t.matchAll(/(?:\+?61[\s.-]?|0)[2-478](?:[\s.-]?\d){8}/g)) {
    const p = localPhone(m[0].replace(/\./g, ""));
    if (p.length === 10 && tail(p) !== tail(BIZ.phone)) found.push(p);
  }
  // a signature often has an office number and a mobile: the mobile is the one to text
  const mobile = found.find((p) => p.startsWith("04"));
  if (mobile) return mobile;
  if (found.length) return found[0];
  // a business number: "1300 136 036", "1800 123 456", "13 11 14"
  const biz = /\b(1[38]00[\s.-]?\d{3}[\s.-]?\d{3}|13[\s.-]\d{2}[\s.-]\d{2})\b/.exec(t);
  return biz ? biz[1].replace(/[\s.-]+/g, " ").trim() : "";
}

const GENERIC_NAMES = /^(?:bigpond|gmail|hotmail|outlook|yahoo|icloud|telstra|optus|admin|info|mail|email|contact|sales|enquiries|office|me|user|unknown)$/i;
const titleWord = (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();

// Who is writing? Preferred: how they signed off ("Many thanks\nSelena"), then the name on the email, then the part before the @.
export function guessName({ display, body, address, strict = false }) {
  const sign = /(?:^|\n)\s*(?:many thanks|thanks(?: so much| again)?|thank you|kind regards|regards|cheers|best regards|warm regards|sincerely|yours sincerely|best|thanks and regards)[,.!]*\s*\n+\s*([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\s*(?:\n|$)/i.exec(String(body || "").replace(/[*_]/g, "")); // (*Tina Li* in bold is still a name)
  if (sign && !GENERIC_NAMES.test(sign[1]) && !/^(?:sent|from|phone|mobile|ph|regards|thanks)\b/i.test(sign[1])) return sign[1].split(/\s+/).map(titleWord).join(" ");
  const d = String(display || "").replace(/["<>]/g, "").trim();
  // an email from a company's mailbox ("Triline Realty") that says "This is Tina Li": the person is the lead, not the company
  const intro = introducedName(body);
  if (intro && (!d || /\b(?:realty|real estate|pty|ltd|group|management|strata|body corporate|services|propert(?:y|ies)|constructions?|builders?|holdings|trust|corp|company)\b/i.test(d))) return intro;
  if (d && !d.includes("@") && !GENERIC_NAMES.test(d) && d.split(/\s+/).length <= 4) return d.split(/\s+/).map(titleWord).join(" ");
  if (strict) return "";
  const local = String(address || "").split("@")[0].replace(/\d+/g, "").replace(/^(?:ms|mr|mrs|miss|dr)[._-]/i, "");
  const bits = local.split(/[._-]+/).filter((b) => b.length > 1);
  return bits.length ? bits.slice(0, 2).map(titleWord).join(" ") : "";
}

const stampOf = (d) =>
  new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Brisbane", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true })
    .format(d)
    .replace(",", "")
    .replace(/\s?([ap])m/i, (_, x) => `${x.toLowerCase()}m`);
const brisbaneDay = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(d);

// A first email from someone new -> a lead row, or null when it doesn't read like an enquiry.
export function leadFromEmail({ display, address, subject, text, receivedAt = new Date() }) {
  const body = cleanBody(text);
  if (!body || body.length > 3000) return null;
  const whole = `${subject || ""}\n${body}`;
  if (SPAM.test(whole)) return null;
  // Automated or template wording ("Customer Support Team", "Like us on Facebook"), and anything about hipages (those emails have their own path).
  if (AUTOMATED.test(whole) || /hipages/i.test(whole)) return null;
  // A customer writes about their own fence ("I", "we", "our", "can you…"); a notice or newsletter doesn't.
  if (!FIRST_PERSON.test(body)) return null;
  const enq = detectEnquiry(whole);
  if (!enq.isEnquiry) return null;
  const phone = findPhone(body);
  const addr = subjectAddress(subject) || extractAddress(body);
  const located = !!(addr || enq.address);
  if (!located && !phone) return null;
  const email = String(address).toLowerCase();
  const name = guessName({ display, body, address }) || `Enquiry ${phone || email}`;
  // Only the details that matter (size, material, access, timing), in the same plain style as hipages notes, so Start quote can read them.
  let notes = relevantParts(body, { max: 700 }) || body.replace(/\s*\n\s*/g, " ").slice(0, 200);
  const found = parseAvailability(body);
  if (found.notBefore != null || found.notAfter != null) notes = withAvailability(notes, found);
  notes = noteReferral(notes, body); // "Sam Jones recommended you" -> "Referred by: Sam Jones." (lib/referrals.js)
  const idTail = tail(phone).length === 9 && phone.startsWith("0") ? tail(phone) : email.replace(/[^a-z0-9]/g, "").slice(0, 24);
  return {
    id: `eml${idTail}`,
    name,
    phone,
    email,
    address: addr?.full || enq.address || "",
    jobType: enq.jobType,
    status: "New",
    notes,
    createdAt: brisbaneDay(receivedAt),
    source: "email",
  };
}

// A first email the rules didn't recognise but Claude judged to be a real enquiry (lib/enquiryAi.js) -> a lead row built from what the email says.
// The sender's email address is the contact, so no phone or street address is needed.
export function leadFromEmailAi({ display, address, subject, text, receivedAt = new Date(), ai = {} }) {
  const body = cleanBody(text);
  if (!body) return null;
  const phone = findPhone(body);
  const addr = subjectAddress(subject) || extractAddress(body);
  const email = String(address).toLowerCase();
  const name = ai.name || guessName({ display, body, address }) || `Enquiry ${phone || email}`;
  let notes = relevantParts(body, { max: 700 }) || body.replace(/\s*\n\s*/g, " ").slice(0, 300);
  const found = parseAvailability(body);
  if (found.notBefore != null || found.notAfter != null) notes = withAvailability(notes, found);
  notes = noteReferral(notes, body);
  const idTail = tail(phone).length === 9 && phone.startsWith("0") ? tail(phone) : email.replace(/[^a-z0-9]/g, "").slice(0, 24);
  const JOBS = ["Timber fencing", "Colorbond", "Aluminium fencing", "Chain wire fencing", "Gates", "Retaining wall", "Repairs", "Other"];
  return {
    id: `eml${idTail}`, name, phone, email, address: addr?.full || ai.address || "",
    jobType: JOBS.includes(ai.jobType) ? ai.jobType : detectEnquiry(`${subject || ""}\n${body}`).jobType || "Other",
    status: "New", notes, createdAt: brisbaneDay(receivedAt), source: "email",
  };
}

// A client's message (reply or follow-up) -> { patch, applied[] } to change on the lead they belong to, or null when it changes nothing.
// Same rules as the forwarded texts: an address updates the address, "free from 3:30" updates what the planner reads, a cancellation
// or a request to move the visit is kept as a short record. Anything else ("ok thanks") is ignored.
// "6 Dwyer Cl, Tallebudgera" and "6 Dwyer Close Tallebudgera" are the same address.
const ABBREV = { cl: "close", st: "street", rd: "road", dr: "drive", ave: "avenue", av: "avenue", cres: "crescent", ct: "court", pl: "place", pde: "parade", cct: "circuit", ln: "lane", tce: "terrace", blvd: "boulevard", hwy: "highway" };
const addrKey = (s) => String(s || "").toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).map((w) => ABBREV[w] || w).join("");

export function applyClientMessage(lead, text, receivedAt = new Date(), { skipCancel = false, display = "", address = "" } = {}) {
  const body = cleanBody(text);
  if (!body) return null;
  const clean = body.replace(/\s*\n\s*/g, " ").slice(0, 600);
  const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const existing = String(lead.notes || "");
  let notes = existing;
  const patch = {};
  const applied = [];

  // A lead with no name yet ("N/A") whose email says who they are gets their name (see lib/leadName.js).
  if (isPlaceholderName(lead.name)) {
    const who = introducedName(body) || guessName({ display, body, address, strict: true });
    if (who) { patch.name = who; applied.push("name"); }
  }

  const addr = mentionsOtherHousehold(body) ? null : extractAddress(body); // (an address in a message about the neighbour isn't this client's)
  if (addr) {
    const cur = String(lead.address || "").trim();
    if (addrKey(cur) !== addrKey(addr.full)) {
      patch.address = addr.full;
      applied.push("address");
      if (/\d/.test(cur)) notes = [notes.trim(), `Address changed by email (was: ${cur}).`].filter(Boolean).join("\n");
    }
  }
  const found = parseAvailability(body);
  if (found.notBefore != null || found.notAfter != null) {
    const cur = parseNotesAvailability(existing);
    const withNew = withAvailability(notes, { notBefore: found.notBefore ?? cur.notBefore, notAfter: found.notAfter ?? cur.notAfter });
    if (withNew !== notes) { notes = withNew; applied.push("availability"); }
  }
  // "Can you put Gooding Drive Villas CTS 38702 in the invoice, it's required by the body corporate": quotes and invoices are made out to that
  const billTo = detectBillTo(body);
  if (billTo && getBillTo(notes) !== billTo) { notes = setBillTo(notes, billTo); applied.push("bill to"); }
  const referred = noteReferral(notes, body);
  if (referred !== notes) { notes = referred; applied.push("referral"); }
  // "Could you come out and have a look at the quote in person this week?": a site visit to plan, by the day they asked for
  if (!skipCancel) {
    const visit = detectVisitRequest(body, brisbaneDay(receivedAt));
    if (visit && !VISIT_WANTED.test(notes) && !NO_VISIT.test(notes)) { notes = [notes.trim(), visitWantedLine(visit.by)].filter(Boolean).join("\n"); applied.push("site visit wanted"); }
  }
  if (!String(lead.phone || "").trim()) {
    const phone = findPhone(body);
    if (phone) { patch.phone = phone; applied.push("phone"); }
  }
  let fold = null;
  const mood = detectCancellation(body);
  if (!skipCancel && (mood.cancelled || mood.reschedule) && !existing.includes(clean)) {
    notes = [notes.trim(), `Text ${stampOf(receivedAt)} (email): ${clean}`].filter(Boolean).join("\n");
    applied.push(mood.cancelled ? "possible cancellation" : "request to move the visit");
  }
  // Anything else worth keeping from the email (a new detail, a change, access info), as a short record — not the whole message.
  if (!skipCancel && !applied.some((a) => /cancellation|move the visit/.test(a))) {
    // not added to the notes here: the route folds it into the one "Updates" line (lib/noteSummary.js), once per email
    const rel = relevantParts(body, { max: 320 });
    if (rel) fold = { text: rel, when: stampOf(receivedAt).split(" ").slice(0, 2).join(" ") };
  }
  if (!applied.length && !fold) return null;
  if (notes !== existing) patch.notes = notes.slice(-4000);
  return { patch, applied, fold };
}

const nameKey = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, "").replace(/\s+/g, " ").trim();

// The names a person could go by in someone's inbox: "Aaron Pruss" is also just "aaron".
export const nameKeys = (display) => {
  const full = nameKey(display);
  return full ? [...new Set([full, full.split(" ")[0]])] : [];
};

// Which existing lead does this email belong to? By the sender's address, then by a phone number written in the message,
// then (only when `display` is passed, for replies to your own emails) by name: exactly one lead called "Aaron Pruss" or just "Aaron".
export function matchLead(leads, { address, text, display }) {
  const email = String(address || "").trim().toLowerCase();
  const byEmail = email ? leads.find((l) => String(l.email || "").trim().toLowerCase() === email) : null;
  if (byEmail) return byEmail;
  // the same mailbox written another way: "ms.burnett@bigpond.com" and "msburnett@bigpond.com" are one person (dots and "+tags" don't matter)
  const sameBox = (x) => String(x || "").trim().toLowerCase().replace(/^mailto:/, "").replace(/\+[^@]*@/, "@").replace(/^([^@]+)@/, (_, l) => `${l.replace(/\./g, "")}@`);
  const box = sameBox(email);
  const byBox = box ? leads.filter((l) => sameBox(l.email) === box) : [];
  if (byBox.length === 1) return byBox[0];
  const p = tail(findPhone(cleanBody(text)));
  const byPhone = p.length === 9 ? leads.find((l) => tail(l.phone) === p) : null;
  if (byPhone) return byPhone;
  const keys = nameKeys(display);
  if (keys.length === 0) return null;
  const hits = leads.filter((l) => keys.includes(nameKey(l.name)));
  return hits.length === 1 ? hits[0] : null;
}
