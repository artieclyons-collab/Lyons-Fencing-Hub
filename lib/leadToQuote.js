// Turns a lead into the starting details of a quote, so a quote never begins from a blank form.
import { JOB_TYPES } from "./constants";
import { SUBURBS } from "./enquiry";
import { parseSiteJobs } from "./siteNotes";
import { ownNotes } from "./availability";
import { uid, suggestedNotes, repairNote } from "./logic";
import { setPalingSide, palingSide } from "./palingSide";
import { getBillTo } from "./billTo";
import { findColours, withColour } from "./colours";

const NO_ADDRESS = /^(n\/?a|none|-|tbc|tba|unknown)$/i;

// "5 Test St, Robina" / "2/16 Gardendale Crescent Burleigh Waters" / "Robina" -> { address, suburb }
export function splitAddress(raw) {
  const a = String(raw || "").trim().replace(/\s+/g, " ");
  if (!a || NO_ADDRESS.test(a)) return { address: "", suburb: "" };
  // Ends with a suburb we know (optionally followed by QLD/NSW and a postcode).
  for (const s of SUBURBS) {
    const re = new RegExp(`(?:^|[,\\s])${s.replace(/\s+/g, "\\s+")}\\s*(?:,?\\s*(?:QLD|NSW))?\\s*\\d{0,4}\\s*$`, "i");
    const m = re.exec(a);
    if (m) return { address: a.slice(0, m.index).replace(/[,\s]+$/, ""), suburb: s };
  }
  // Otherwise a last comma-separated part with no digits is taken as the suburb.
  const parts = a.split(",").map((x) => x.trim()).filter(Boolean);
  if (parts.length > 1 && !/\d/.test(parts[parts.length - 1])) return { address: parts.slice(0, -1).join(", "), suburb: parts[parts.length - 1] };
  return { address: a, suburb: "" };
}

// "Haydn (site visit)" -> "Haydn", "Sandy ?" -> "Sandy"
export const cleanLeadName = (name) => String(name || "").replace(/\(.*?\)/g, "").replace(/\?/g, "").replace(/\s+/g, " ").trim();

// Everything a quote can take from a lead. `_fromLeadId` lets the app mark the lead Quoted when the quote is saved
// (it isn't a stored column, so it never reaches the database).
const NSW = new Set(["tweed heads", "tweed heads south", "banora point", "terranora", "kingscliff", "pottsville", "murwillumbah", "cobaki", "piggabeen"]);

// One or more quotes from a lead. Site notes written on the lead ("26m 1.8 colorbond raked / remove old fence / 1 gate") become the draft
// lines. If the notes hold several quotes (paragraphs separated by a blank line, e.g. "Left side", "Right side", "Front fence"), each one
// is its own draft; they carry _batch ({ index, total, title, titles }) so the screen can open them one after another.
// The lead's notes as the quote builder should read them: what the client said, without the hub's own bookkeeping lines
// ("Site visit wanted.", "Available from…", "Needs a reply (…)", "Referred by…", "Work order #…" and so on), which are not job details.
const BOOKKEEPING = /^\s*(?:draft quote:|site visit wanted|no site visit needed|available from|needs to be done before|needs a reply|replied \(|referred by|referral reward|gave another email|work order #|checked:|cancelled:|address changed|colour:|note \(|asked to change|reported a problem|reacted )/i;
export const jobNotes = (notes) => ownNotes(notes).split("\n").filter((l) => !BOOKKEEPING.test(l)).join("\n");

export function quotesFromLead(lead) {
  const { address, suburb } = splitAddress(lead.address);
  const base = {
    clientName: cleanLeadName(lead.name),
    clientPhone: lead.phone || "",
    clientEmail: lead.email || "",
    address,
    // Quotes read "Burleigh Heads QLD 4220", so the state goes on when the suburb is one we know.
    suburb: suburb && SUBURBS.includes(suburb) ? `${suburb} ${NSW.has(suburb.toLowerCase()) ? "NSW" : "QLD"}` : suburb,
    jobType: JOB_TYPES.includes(lead.jobType) ? lead.jobType : JOB_TYPES[0],
    items: [],
    _fromLeadId: lead.id,
  };
  const drafts = parseSiteJobs(jobNotes(lead.notes), { jobType: lead.jobType }, uid).filter((d) => d.items.length > 0);
  if (drafts.length === 0) return [base];
  const titles = drafts.map((d, i) => d.title || `Quote ${i + 1}`);
  // a colour in the lead's notes or later texts ("monument") is stated on the Colorbond lines, so the quote says which colour it's quoted in
  const named = findColours(lead.notes);
  const colour = named.length === 1 ? named[0] : ""; // two different colours in the notes = different quotes, so nothing is guessed
  const coloured = (items) => (colour ? items.map((it) => (/\bremov/i.test(String(it.desc || "").slice(0, 60)) ? it : { ...it, desc: withColour(it.desc, colour) })) : items);
  return drafts.map((draft, i) => {
    const jobType = draft.jobType || base.jobType;
    return {
      ...base,
      jobType,
      title: "", // the Title box is optional and only used for the email (file name and subject); it isn't filled in automatically
      billName: getBillTo(lead.notes),
      items: coloured(draft.items),
      jobLength: draft.jobLength ? String(draft.jobLength) : "",
      fenceHeight: draft.fenceHeight || "1.8",
      notes: draft.service ? repairNote(jobType, draft.items) : (() => {
        const n = suggestedNotes(jobType, draft.jobLength, draft.items).join("\n");
        return draft.palingSide && palingSide(n) ? setPalingSide(n, draft.palingSide) : n;
      })(),
      _draft: { source: drafts.length > 1 ? draft.source || "" : jobNotes(lead.notes), summary: draft.summary, assumptions: draft.assumptions, needsPrice: draft.needsPrice, remarks: draft.remarks || [] },
      ...(drafts.length > 1 ? { _batch: { index: i + 1, total: drafts.length, title: titles[i], titles } } : {}),
    };
  });
}

// The first (usually only) quote from a lead.
export const quoteFromLead = (lead) => quotesFromLead(lead)[0];
