// The deposit invoice for an accepted quote. One definition, used by the screens (marking a quote Accepted) and by the
// server (the client accepting online, by text or by email). The ex-GST line works out so that once GST is added back on,
// the invoice total lands exactly on the deposit % of the full job.
import { itemsTotal, today, formatDateAU, DEPOSIT_DUE_NOTE } from "./logic";
import { addDaysIso } from "./jobSchedule";

// The invoice raised automatically on acceptance always has this id, so one quote can't end up with two.
export const depositIdFor = (quoteId) => `dep-${quoteId}`;

export function depositInvoiceFor(q, { id, lineId, docNumber }) {
  const depositPct = Number(q.depositPercent) || 10;
  return {
    id,
    docNumber,
    title: q.title || "",
    billName: q.billName || "",
    clientName: q.clientName,
    clientEmail: q.clientEmail || "",
    address: q.address,
    suburb: q.suburb,
    jobType: q.jobType,
    items: [{
      id: lineId,
      desc: `Deposit (${depositPct}%) for ${q.docNumber || "quote"} — ${q.jobType || "fencing"} job${q.startDate ? `, starting ${formatDateAU(q.startDate)}` : ""}.`,
      qty: 1,
      rate: Number((itemsTotal(q.items) * (depositPct / 100)).toFixed(2)),
      unit: "job",
    }],
    status: "Unpaid",
    issuedDate: today(),
    // A deposit is due before the job starts: the day before the start date, or today if that's already passed.
    dueDate: q.startDate ? (addDaysIso(q.startDate, -1) < today() ? today() : addDaysIso(q.startDate, -1)) : "",
    notes: `${DEPOSIT_DUE_NOTE}, per quote ${q.docNumber || ""}.`,
    quoteId: q.id,
  };
}
