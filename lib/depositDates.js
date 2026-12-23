// A deposit invoice says when the job starts and is due the day before. When the job is moved, an unpaid deposit invoice
// follows it, so nobody is chased (or shown as overdue) against the old date. Lines you've reworded and due dates you've
// typed yourself are left alone. Safe for the screens and the server.
import { isDepositInvoice } from "./logic";

const au = (iso) => iso.split("-").reverse().join("/");
const dayBefore = (iso) => new Date(Date.parse(`${iso}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);

// -> [{ id, items, dueDate }] for the invoices that need changing (empty when everything already matches)
export function depositUpdates(quotes, invoices) {
  const out = [];
  for (const inv of invoices || []) {
    if (inv.status === "Paid" || !inv.quoteId || !isDepositInvoice(inv)) continue;
    const q = (quotes || []).find((x) => x.id === inv.quoteId);
    if (!q || q.status !== "Accepted" || !/^\d{4}-\d{2}-\d{2}$/.test(q.startDate || "")) continue;
    const line = inv.items.find((it) => /^Deposit \(/i.test(it.desc || ""));
    const m = /, starting (\d{2})\/(\d{2})\/(\d{4})\.$/.exec(line.desc);
    const was = m ? `${m[3]}-${m[2]}-${m[1]}` : "";
    if (was === q.startDate || (!m && !/ job\.$/.test(line.desc))) continue;
    const due = (start) => (dayBefore(start) < (inv.issuedDate || "") ? inv.issuedDate : dayBefore(start));
    const ours = !inv.dueDate || (!!was && inv.dueDate === due(was));
    const desc = line.desc.replace(/(?:, starting \d{2}\/\d{2}\/\d{4})?\.$/, `, starting ${au(q.startDate)}.`);
    out.push({ id: inv.id, items: inv.items.map((it) => (it === line ? { ...it, desc } : it)), dueDate: ours ? due(q.startDate) : inv.dueDate });
  }
  return out;
}
