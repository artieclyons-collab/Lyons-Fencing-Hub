// Small bookkeeping rows the hub keeps in the expenses table (category "System") so they need no database change.
// "sys-text-in": when the iPhone Shortcut last got a text through to /api/leads/inbound-text, and when one last arrived empty.
export const SYSTEM_CATEGORY = "System";
export const TEXT_IN_ID = "sys-text-in";
// "sys-email-in": what the hub did with each email it looked at (sender, subject, outcome), so a missed one can be traced.
export const EMAIL_IN_ID = "sys-email-in";
// "sys-inbox-cursor": when the inbox was last read (used when the settings table has no inboxCursor column).
export const INBOX_CURSOR_ID = "sys-inbox-cursor";
// "sys-draft-queue": quote requests waiting to be drafted. "sys-draft-checks": what to check on each auto-drafted quote.
export const DRAFT_QUEUE_ID = "sys-draft-queue";
export const DRAFT_CHECKS_ID = "sys-draft-checks";
// -> the things to check on an auto-drafted quote
export function draftChecksOf(expenses, docNumber) {
  const row = (expenses || []).find((r) => r && r.id === DRAFT_CHECKS_ID);
  try {
    const list = JSON.parse(row?.description || "{}")[docNumber];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}
export const isSystemRow = (r) => !!r && r.category === SYSTEM_CATEGORY;

// -> [{ r: received ISO, from, subj, o: outcome }] newest first
export function emailLogOf(expenses) {
  const row = (expenses || []).find((r) => r && r.id === EMAIL_IN_ID);
  try {
    const list = JSON.parse(row?.description || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

// -> { last: ISO | "", empty: ISO | "", count } from the expenses rows
export function textLinkStatus(expenses) {
  const row = (expenses || []).find((r) => r && r.id === TEXT_IN_ID);
  if (!row) return { last: "", empty: "", count: 0, log: [] };
  try {
    const s = JSON.parse(row.description);
    return { last: s.last || "", empty: s.empty || "", count: Number(s.n) || 0, log: Array.isArray(s.log) ? s.log : [] };
  } catch {
    return { last: "", empty: "", count: 0, log: [] };
  }
}
