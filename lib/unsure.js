// "Not sure about": messages from people the hub doesn't know that MIGHT be a customer but weren't clear enough to make a lead from. They are kept
// (the text, short) in one System row, "sys-unsure", for two weeks so they show on the Board with an "It's a lead" button, instead of being lost.
// Only messages the AI judged "could be a customer" are ever kept: ordinary chat and promotions are dropped without a trace.
export const UNSURE_ID = "sys-unsure";
export const UNSURE_DAYS = 14;
export const UNSURE_MAX = 12;
// the loose hint that a message is about work at all: only messages that pass it are sent for a second opinion when they come from a saved contact
export const WORKISH = /\b(?:quote|quotes|price|pricing|cost|how\s+much|estimate|fenc\w*|gates?|colou?rbond|timber|alumin\w*|retaining|palings?|posts?|rails?|boundary|yard|neighbou?r|come\s+(?:out|and|look|over)|look\s+at|job)\b/i;

export const parseUnsure = (row) => {
  try {
    const a = JSON.parse(row?.description || "[]");
    return Array.isArray(a) ? a.filter((x) => x && x.id && x.text) : [];
  } catch { return []; }
};
const fresh = (list, now = Date.now()) => list.filter((x) => now - Date.parse(x.when) < UNSURE_DAYS * 86400000);

// server: add one (db is the Supabase admin client). entry: { channel, from, name, email, text, reason }
export async function rememberUnsure(db, entry) {
  try {
    const { data } = await db.from("expenses").select("*").eq("id", UNSURE_ID).maybeSingle();
    const now = new Date();
    const list = fresh(parseUnsure(data), now.getTime());
    const text = String(entry.text || "").replace(/\s+/g, " ").trim().slice(0, 240);
    if (list.some((x) => x.text === text && x.from === String(entry.from || "").slice(0, 80))) return; // the same message again
    list.unshift({ id: Math.random().toString(36).slice(2, 10), when: now.toISOString(), channel: entry.channel === "email" ? "email" : "text", from: String(entry.from || "").slice(0, 80), name: String(entry.name || "").slice(0, 60), email: String(entry.email || "").slice(0, 80), text, reason: String(entry.reason || "").slice(0, 160) });
    await db.from("expenses").upsert({ id: UNSURE_ID, category: "System", description: JSON.stringify(list.slice(0, UNSURE_MAX)), amount: "0", date: now.toISOString().slice(0, 10) });
  } catch (e) {
    console.log("unsure: couldn't keep it —", String(e?.message || e).slice(0, 100));
  }
}

export const unsureList = (expenses) => fresh(parseUnsure((expenses || []).find((e) => e && e.id === UNSURE_ID)));
