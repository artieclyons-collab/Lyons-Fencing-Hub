// Two clients can share a name (two different Bens), so a name on its own is never enough to put their records together.
// Works on leads ({ name, phone, email, address }) and quotes / invoices ({ clientName, clientPhone, clientEmail, address }). No imports, so
// the screens and the server can both use it.

const nameOf = (r) => String(r?.clientName ?? r?.name ?? "").toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^\p{L}\p{N}]/gu, "");
const phoneOf = (r) => { const d = String(r?.clientPhone ?? r?.phone ?? "").replace(/\D/g, "").slice(-9); return d.length >= 8 ? d : ""; };
const emailOf = (r) => String(r?.clientEmail ?? r?.email ?? "").trim().toLowerCase().replace(/^mailto:/, "");
// number + street name: "31/15 Bronberg Court, Southport" -> "31/15 bronberg"
const streetOf = (r) => String(r?.address ?? "").toLowerCase().replace(/^\s*unit\s+/, "").replace(/[^a-z0-9/ ]/g, " ").trim().split(/\s+/).slice(0, 2).join(" ");
const oneWordName = (r) => String(r?.clientName ?? r?.name ?? "").replace(/\(.*?\)/g, " ").replace(/\?/g, "").trim().split(/\s+/).length < 2;

// Is there proof these are two different people? The same phone or email means one person (a property manager with many addresses).
// Otherwise different phones or different emails mean two people. With neither to compare, a first-name-only client at another
// address is treated as someone else.
export function differentPeople(a, b) {
  const pa = phoneOf(a), pb = phoneOf(b), ea = emailOf(a), eb = emailOf(b);
  if ((pa && pa === pb) || (ea && ea === eb)) return false;
  if ((pa && pb) || (ea && eb)) return true;
  const sa = streetOf(a), sb = streetOf(b);
  return /\d/.test(sa) && /\d/.test(sb) && sa !== sb && (oneWordName(a) || oneWordName(b));
}

// Same name, and nothing says they're different people.
export const sameClient = (a, b) => !!nameOf(a) && nameOf(a) === nameOf(b) && !differentPeople(a, b);

// A phone number for a record that has none (an invoice): only when every record of this client agrees on it.
export function phoneFor(record, others) {
  const found = new Map();
  for (const o of others || []) {
    const p = phoneOf(o);
    if (p && sameClient(record, o) && !found.has(p)) found.set(p, o.clientPhone ?? o.phone);
  }
  return found.size === 1 ? [...found.values()][0] : "";
}
