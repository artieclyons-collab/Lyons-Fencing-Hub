// A second opinion on "is this a lead?" for a text or an email from someone the hub doesn't know. The rules in lib/enquiry.js and lib/inboxLeads.js
// look for fencing words, which lets two kinds of mistake through: someone promoting their own business ("we can get you more fencing leads") reads
// like an enquiry because it says "fencing", and a real request in different words ("can someone come and price up my back yard", "do you do gates?")
// reads like nothing. Claude reads the message like a person would. Server only. Never changes anything itself: the routes decide what to do with the answer.
import Anthropic from "@anthropic-ai/sdk";
import { parseJson } from "./replyDrafts";

const SYSTEM = `You help Lyons Fencing & Services, a one-man fencing business on the Gold Coast (Queensland, and northern NSW), decide whether a message that just arrived on his phone or email is a NEW CUSTOMER ENQUIRY.
He builds and repairs Colorbond, timber, aluminium slat and chain wire fences, gates, retaining walls, and does posts and rails repairs and removals. Customers write short, casual, sometimes vague messages.

Answer with one verdict:
- "lead": a person (homeowner, tenant, landlord, property manager, body corporate, builder) who wants fencing-type work done or priced: asking for a quote, price, "can you come and look", availability, whether he does a type of job, or describing a fence problem they want fixed, even if short or without an address ("Hi, can I get a quote for a Colorbond fence at the back?", "do you do gates", "my fence blew over in the storm, can you fix it").
- "promo": someone trying to sell something to the business or promoting their own business or service: marketing, SEO, websites, lead generation or lead-selling, social media, software, finance, insurance, advertising, a supplier or wholesaler offer, a subcontractor, labourer or apprentice looking for work, recruitment, surveys, scams, mass or automated messages. IMPORTANT: a message can mention fencing and quotes and still be a promo ("we can send you fencing leads", "I noticed your business could rank higher").
A person who has already spoken to him by phone or met him and is now sending their details or following up ("thanks for offering to look at...", "as discussed, my address is...") is a "lead": the hub has no record of them yet.
- "personal": ordinary chat that is not asking for fencing work: friends, family, thanks, "ok", reactions, scheduling about something unrelated, or messages from people he already works with.
- "other": an automated notification, receipt, newsletter, system message or anything else that is not a person.

Give "confidence" from 0 to 1 for your verdict. If a message could be a customer but you can't tell, say "lead" with confidence below 0.6.
Also copy out, only if clearly written in the message: "name" (the sender's own name: look at the sign-off and signature at the END as well as any introduction; a person's name, not the company's), "phone" (their mobile if there is one, else the number given), "email", "address" (a street address or suburb for the job), and "jobType" (one of Timber fencing, Colorbond, Aluminium fencing, Chain wire fencing, Gates, Retaining wall, Repairs, Other).
Return ONLY raw JSON, no markdown: {"verdict": "lead|promo|personal|other", "confidence": 0.0, "reason": "one short sentence", "name": "", "phone": "", "email": "", "address": "", "jobType": ""}`;

// -> { verdict, confidence, reason, name, address, jobType } or null when it can't be judged (no key, error): the caller then keeps the rules' answer.
export async function judgeEnquiry({ channel = "text", from = "", subject = "", text = "" }) {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  // (keep the end of a long email: that's where the signature with their name and number is)
  const full = String(text || "").trim();
  const body = full.length > 2600 ? `${full.slice(0, 1800)}\n[…]\n${full.slice(-800)}` : full;
  if (!body && !subject) return null;
  try {
    const client = new Anthropic();
    const user = `Channel: ${channel === "email" ? "email" : "text message"}${from ? `\nFrom: ${String(from).slice(0, 80)}` : ""}${subject ? `\nSubject: ${String(subject).slice(0, 160)}` : ""}\n\nMessage:\n${body}`;
    const resp = await client.messages.create({ model: "claude-haiku-5-5", max_tokens: 300, system: SYSTEM, messages: [{ role: "user", content: user }] });
    const out = parseJson((resp.content || []).filter((x) => x.type === "text").map((x) => x.text).join(" "));
    const verdict = ["lead", "promo", "personal", "other"].includes(out.verdict) ? out.verdict : null;
    if (!verdict) return null;
    const conf = Math.max(0, Math.min(1, Number(out.confidence)));
    const s = (v, n) => String(v || "").replace(/\s+/g, " ").trim().slice(0, n);
    return { verdict, confidence: Number.isFinite(conf) ? conf : 0.5, reason: s(out.reason, 160), name: s(out.name, 60), phone: s(out.phone, 24), email: s(out.email, 80), address: s(out.address, 120), jobType: s(out.jobType, 30) };
  } catch (e) {
    console.log("judgeEnquiry failed —", String(e?.message || e).slice(0, 120));
    return null;
  }
}

// What to do with the answer, given what the rules said (ruleSaysLead).
//   "keep"    the rules' answer stands
//   "skip"    it isn't a lead (a promo, or not a customer): don't make one
//   "make"    the rules missed it but it is a lead: make one
//   "unsure"  could be a customer: don't make a lead, but keep it where it can be looked at (the Board's "Not sure about" card)
export function decideEnquiry(ruleSaysLead, ai) {
  if (!ai) return "keep";
  const { verdict, confidence } = ai;
  if (ruleSaysLead) {
    // (only a promotion or an automated message overrules the rules: missing a real customer costs far more than one extra lead to delete)
    if ((verdict === "promo" || verdict === "other") && confidence >= 0.8) return "skip";
    return "keep";
  }
  if (verdict === "lead") return confidence >= 0.7 ? "make" : "unsure";
  return "skip";
}

// Whatever the rules couldn't work out for a new lead (name, phone, address), taken from Claude's reading. A made-up-looking name
// ("Enquiry 0412…", the bit before an @) is replaced; anything already found is kept. -> the same row, filled in.
export function fillFromAi(row, ai) {
  if (!row || !ai) return row;
  const out = { ...row };
  const weakName = !String(out.name || "").trim() || /^(?:enquiry|info|admin|sales|office|accounts|contact|hello)\b/i.test(out.name) || (out.email && String(out.name).toLowerCase().replace(/[^a-z]/g, "") === String(out.email).split("@")[0].toLowerCase().replace(/[^a-z]/g, ""));
  if (ai.name && weakName) out.name = ai.name;
  if (!out.phone && ai.phone && String(ai.phone).replace(/\D/g, "").length >= 6) out.phone = ai.phone;
  if (!out.address && ai.address) out.address = ai.address;
  return out;
}

// Messages that are only a phone reaction ("Reacted 👍 to “…”", "Loved “…”"): never a message from a customer.
export const isTapback = (text) => /^\s*(?:reacted\s+\S+\s+to|(?:liked|loved|disliked|laughed\s+at|emphasi[sz]ed|questioned)\s+(?:an?\s+(?:image|photo|attachment|message)|["“”]))/i.test(String(text || ""));
