// A client accepted a quote on their own (online, by text or by email): raise its deposit invoice, the same as marking it
// Accepted in the hub does. It is only created (Unpaid) — nothing is sent to the client. Server only.
import { depositInvoiceFor, depositIdFor } from "./depositInvoice";
import { itemsTotal } from "./logic";

const NUMBER = /^LFS(\d+)$/;

// -> the new invoice, or null (not accepted, nothing to bill, already invoiced, or it couldn't be saved)
export async function raiseDeposit(db, quoteId) {
  try {
    const { data: q } = await db.from("quotes").select("*").eq("id", quoteId).maybeSingle();
    if (!q || q.status !== "Accepted" || !(itemsTotal(q.items || []) > 0)) return null;
    const [quotes, invoices, settings] = await Promise.all([
      db.from("quotes").select("docNumber"),
      db.from("invoices").select("docNumber,quoteId"),
      db.from("settings").select("nextDocNumber").eq("id", "1").maybeSingle(),
    ]);
    if (quotes.error || invoices.error) return null;
    if (invoices.data.some((i) => i.quoteId === quoteId)) return null;
    const used = [...quotes.data, ...invoices.data].map((r) => Number(NUMBER.exec(String(r.docNumber || ""))?.[1] || 0));
    const n = Math.max(Number(settings.data?.nextDocNumber) || 0, Math.max(0, ...used) + 1);
    let row = depositInvoiceFor(q, { id: depositIdFor(quoteId), lineId: `${depositIdFor(quoteId)}-1`, docNumber: `LFS${n}` });
    // (the database may be missing a newer column: save without it rather than not at all)
    for (let attempt = 0; attempt < 6; attempt++) {
      const { error } = await db.from("invoices").insert(row);
      if (!error) {
        await db.from("settings").update({ nextDocNumber: String(n + 1) }).eq("id", "1");
        return row;
      }
      const missing = /Could not find the '([^']+)' column/.exec(error.message || "")?.[1];
      if (!missing || !(missing in row)) { console.log(`deposit invoice: not saved — ${String(error.message).slice(0, 120)}`); return null; }
      const { [missing]: _drop, ...rest } = row;
      row = rest;
    }
    return null;
  } catch (e) {
    console.log("deposit invoice: not raised —", String(e?.message || e).slice(0, 120));
    return null;
  }
}
