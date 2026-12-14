// Quote requests from the form on lyonsfencingservices.com.au. Formspree emails them from noreply@formspree.io, so they are recognised
// by that address and read field by field ("Name:", "Phone:", "Job details:"…) into a lead with source "website".
import { detectEnquiry, extractAddress } from "./enquiry";
import { relevantParts } from "./relevant";

export const isWebsiteForm = ({ address, subject }) => /@(?:[\w-]+\.)*formspree\.io$/i.test(String(address || "")) && /\bnew (?:form )?submission\b/i.test(String(subject || ""));

const LABELS = { name: "name", phone: "phone", email: "email", suburb: "suburb", "job type": "jobType", "how did you hear about us": "heard", "job details": "details" };
// someone using the form to sell to you, not to get a fence
const PITCH = /calendly\.com|discovery call|\bAI (?:assistant|projects|agency|automation)\b|\bSEO\b|search engine|google rankings?|marketing (?:agency|services|company)|lead generation|web ?design (?:agency|services)/i;

export function readForm(text) {
  const out = {};
  let key = null;
  for (const raw of String(text || "").replace(/\r/g, "").split("\n")) {
    const line = raw.trim();
    if (/^(?:Submitted \d|---|You are receiving this)/i.test(line)) break;
    const m = /^\*?([A-Za-z ]+?)\*?\s*(?::\s*(.*))?$/.exec(line);
    const field = m ? LABELS[m[1].trim().toLowerCase()] : null;
    if (field && (line.includes(":") || !key || key !== "details")) { key = field; out[key] = (m[2] || "").trim(); continue; }
    if (key && line) out[key] = out[key] ? `${out[key]}\n${line}` : line;
  }
  return out;
}

const local = (phone) => {
  const d = String(phone || "").replace(/[^\d+]/g, "");
  return d.startsWith("+61") ? `0${d.slice(3)}` : d.startsWith("61") && d.length === 11 ? `0${d.slice(2)}` : d;
};

// -> a lead row, { pitch: true } for a sales pitch, or null when the email has no name and no way to reach them
export function leadFromWebsiteForm({ text, receivedAt = new Date() }) {
  const f = readForm(text);
  const phone = local(f.phone);
  const email = String(f.email || "").trim().toLowerCase();
  if (!phone && !email) return null;
  const details = String(f.details || "").trim();
  if (PITCH.test(details)) return { pitch: true };
  const suburb = /^(?:tbc|n\/?a|unsure|-)?$/i.test(String(f.suburb || "").trim()) ? "" : String(f.suburb).trim();
  const street = extractAddress(details);
  const address = street && /^\d/.test(street.street || "") ? (suburb && !street.full.toLowerCase().includes(suburb.toLowerCase()) ? `${street.full}, ${suburb}` : street.full) : suburb;
  // the street address has its own box, so a line that is only the address stays out of the notes
  const body = details.split("\n").filter((l) => !(street && l.trim().length < 70 && extractAddress(l)?.street === street.street && /^\d/.test(l.trim()))).join("\n").trim();
  const tail = phone.replace(/\D/g, "").slice(-9);
  return {
    id: `web${tail.length === 9 ? tail : email.replace(/[^a-z0-9]/g, "").slice(0, 24)}`,
    name: String(f.name || "").split("\n")[0].trim() || `Enquiry ${phone || email}`,
    phone,
    email,
    address,
    jobType: ((t) => (t === "Gates" && /fenc/i.test(details) ? "Other" : t))(detectEnquiry(`${f.jobType || ""}\n${details}`).jobType), // "a front fence and possibly a gate" is a fence job
    status: "New",
    notes: relevantParts(body, { max: 700 }) || body.replace(/\s*\n\s*/g, " ").slice(0, 300),
    createdAt: new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(receivedAt),
    source: "website",
  };
}
