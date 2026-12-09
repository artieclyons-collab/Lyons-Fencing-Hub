// A first reply to a new email enquiry, written for you and WAITING: nothing is sent until you press Send on the Board.
// One System row per lead in the expenses table, "reply-<leadId>" (the draft: subject, body, the email it answers). Sending or skipping removes it.
// The wording is plain rules, not AI, so it is always predictable; the "Kind regards, Artie" signature and logo are added when it's sent.
export const REPLY_PREFIX = "reply-";
export const replyId = (leadId) => `${REPLY_PREFIX}${leadId}`;

const JOB = { "Timber fencing": "your timber fence", Colorbond: "your Colorbond fence", "Aluminium fencing": "your aluminium fence", "Chain wire fencing": "your chain wire fence", Gates: "your gate", "Retaining wall": "your retaining wall", Repairs: "your fence repair" };
const firstName = (name) => {
  const n = String(name || "").trim().split(/\s+/)[0] || "";
  return /^(?:enquiry|info|admin|sales|office|n\/?a|the)$/i.test(n) || /[@\d]/.test(n) ? "" : n;
};

// -> { subject, body } for a new email lead
export function draftReply(lead, { subject = "", hasPhotos = false } = {}) {
  const notes = String(lead?.notes || "");
  const name = firstName(lead?.name);
  const asksVisit = /on-?\s?site|come\s+(?:out|and|over|have)|inspect|site\s+(?:visit|meeting)|have a look|attend\s+to\s+(?:assess|measure)|assess\s+and\s+measure/i.test(notes);
  const gaveLength = /\b\d+(?:\.\d+)?\s*(?:m|metres?|meters?|lm)\b/i.test(notes);
  const gaveStreet = /\d/.test(String(lead?.address || ""));
  const want = hasPhotos ? [] : ["a few photos"]; // (photos that came with the email are already here)
  if (!gaveLength) want.push("the rough length");
  if (!gaveStreet) want.push("the address");
  if (!String(lead?.phone || "").trim()) want.push("the best number to reach you on");
  const list = want.length === 1 ? want[0] : `${want.slice(0, -1).join(", ")} and ${want[want.length - 1]}`;
  const body = [
    `Hi${name ? ` ${name}` : ""},`,
    `Thanks for getting in touch about ${JOB[lead?.jobType] || "your fence"}. ${asksVisit ? "Yes, I come out and quote on site. I'll be in contact within a day to arrange a time." : "I'll be in contact within a day to arrange a time to have a look."}`,
    want.length ? `Could you send through ${list}?` : "",
  ].filter(Boolean).join("\n\n");
  const s = String(subject || "").replace(/^\s*(?:re|fwd?)\s*:\s*/i, "").trim();
  return { subject: s ? `Re: ${s}` : "Lyons Fencing & Services - your enquiry", body };
}

export const parseReply = (row) => {
  try {
    const d = JSON.parse(row?.description || "null");
    return d && d.leadId && d.body ? d : null;
  } catch { return null; }
};
export const replyDrafts = (expenses) => (expenses || []).filter((e) => e && typeof e.id === "string" && e.id.startsWith(REPLY_PREFIX)).map(parseReply).filter(Boolean).sort((a, b) => String(b.when).localeCompare(String(a.when)));

export const replyRow = (lead, { subject = "", messageId = "", hasPhotos = false, now = new Date() } = {}) => {
  const d = draftReply(lead, { subject, hasPhotos });
  return {
    id: replyId(lead.id), category: "System", amount: "0", date: now.toISOString().slice(0, 10),
    description: JSON.stringify({ leadId: lead.id, when: now.toISOString(), subject: d.subject, body: d.body, inReplyTo: /^<.+>$/.test(messageId) ? messageId : "" }),
  };
};

// server: keep a draft for a new email lead (db is the Supabase admin client). -> true when saved
export async function saveReplyDraft(db, lead, opts) {
  if (!lead?.id || !String(lead.email || "").includes("@")) return false;
  try {
    const { error } = await db.from("expenses").upsert(replyRow(lead, opts), { onConflict: "id", ignoreDuplicates: true });
    return !error;
  } catch { return false; }
}
