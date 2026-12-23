// A lead who says they've gone with someone else (or aren't interested) and has no quote and no invoice with us is removed from the hub, so the
// Leads list only holds people still worth chasing. A lead WITH a quote or invoice is never removed here: its quote is marked Declined and the
// lead Lost (lib/quoteDecision.js), because those are records. A copy of every removed lead is kept in one System row so it can be put back.
// Server only (database + push).
import { detectDecision, quotesForLead } from "./quoteDecision";
import { sendPush } from "./push";
import { SYSTEM_CATEGORY } from "./systemRows";
import { differentPeople } from "./samePerson";

export const REMOVED_ID = "sys-removed";
const KEEP = 40;

// -> true when the lead was removed
export async function removeIfWentElsewhere(db, lead, text) {
  try {
    if (!db || !lead?.id || detectDecision(text) !== "decline") return false;
    const { data: full } = await db.from("leads").select("*").eq("id", lead.id).maybeSingle();
    if (!full || !["New", "Contacted"].includes(full.status)) return false; // quoted, won or lost leads are left to the quote logic
    const [{ data: quotes }, { data: invoices }] = await Promise.all([
      db.from("quotes").select("id,clientName,clientPhone,clientEmail"),
      db.from("invoices").select("id,clientName,clientEmail"),
    ]);
    if (quotesForLead(quotes || [], full).length) return false;
    const mail = String(full.email || "").trim().toLowerCase();
    const name = String(full.name || "").trim().toLowerCase();
    if ((invoices || []).some((i) => (mail && String(i.clientEmail || "").toLowerCase() === mail) || (name && String(i.clientName || "").trim().toLowerCase() === name && !differentPeople(full, i)))) return false;

    // keep a copy first, so a wrong guess can be undone
    const { data: row } = await db.from("expenses").select("description").eq("id", REMOVED_ID).maybeSingle();
    let list = [];
    try { list = JSON.parse(row?.description || "[]") || []; } catch { list = []; }
    const now = new Date().toISOString();
    list = [{ removedAt: now, why: "said they'd gone elsewhere or weren't interested", lead: full }, ...list].slice(0, KEEP);
    const { error: logErr } = await db.from("expenses").upsert({ id: REMOVED_ID, category: SYSTEM_CATEGORY, description: JSON.stringify(list), amount: "0", date: now.slice(0, 10) });
    if (logErr) return false; // no copy, no removal

    const { error } = await db.from("leads").delete().eq("id", full.id);
    if (error) return false;
    await db.from("expenses").delete().eq("id", `reply-${full.id}`); // any reply drafted for them
    try { await sendPush(db, { title: `Removed: ${full.name || "a lead"}`, body: "They said they've gone elsewhere, so they're off your leads.", tag: `lost-${full.id}`, url: "/" }); } catch { /* the removal stands */ }
    console.log("lost lead: removed a lead who went elsewhere");
    return true;
  } catch (e) {
    console.log("lost lead: not removed —", String(e?.message || e).slice(0, 100));
    return false;
  }
}
