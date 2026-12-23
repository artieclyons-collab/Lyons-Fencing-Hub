// Phone alerts (web push), server side. Subscriptions are rows in the expenses table (category "System", id "push-…"), so no database
// change is needed. Needs VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY (and NEXT_PUBLIC_VAPID_PUBLIC_KEY for the browser) in the environment.
import { hasQuote } from "./leadQuotes";
import { dueTexts, DEFAULT_TEXTS } from "./dueTexts";
import { invoicedThisWeek } from "./labourWeek";
import { needsReply } from "./needsReply";
import { referralRewards, REFERRAL_REWARD } from "./referrals";
import { raiseDeposit } from "./raiseDeposit";

// web-push is a CommonJS package: load it when needed and take its default export if the bundler gives one.
let wp = null;
async function webpushLib() {
  if (!wp) { const m = await import("web-push"); wp = m.default || m; }
  return wp;
}

export const pushConfigured = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
const NUDGE_ID = "sys-nudge";

// Sends { title, body, tag?, url? } to every phone that turned alerts on. Dead subscriptions are removed. -> { sent, removed }
export async function sendPush(db, payload) {
  if (!pushConfigured() || !db) return { sent: 0, removed: 0 };
  const webpush = await webpushLib();
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || "mailto:lyonsfencingservices@gmail.com", process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
  const { data } = await db.from("expenses").select("id,description").like("id", "push-%");
  let sent = 0;
  const dead = [];
  for (const row of data || []) {
    let sub;
    try { sub = JSON.parse(row.description); } catch { dead.push(row.id); continue; }
    try {
      await webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 3600 });
      sent++;
    } catch (e) {
      if (e?.statusCode === 404 || e?.statusCode === 410) dead.push(row.id);
      else console.log("push: a send failed —", String(e?.message || e).slice(0, 100));
    }
  }
  if (dead.length) await db.from("expenses").delete().in("id", dead);
  return { sent, removed: dead.length };
}

// One alert a day, from 8am (Brisbane), when there are follow-up texts to send: quote follow-ups, start-date texts, invoice chasers and
// review requests (the same list as "Texts to send" on the Board; new hipages leads are left out because they have their own alerts).
// It's sent once per day; the day it was last sent is kept in one small row. -> { sent, due }
const DIGEST_ID = "sys-digest";
const DIGEST_FROM_HOUR = 8;
const DIGEST_TO_HOUR = 17;
const PLURAL = { quote: ["quote follow-up", "quote follow-ups"], job: ["start-date text", "start-date texts"], invoice: ["invoice chaser", "invoice chasers"], review: ["review request", "review requests"], ask: ["question before a job", "questions before a job"] };

export async function dailyTextsDigest(db, nowDate = new Date()) {
  if (!pushConfigured() || !db) return { sent: 0, due: 0 };
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(nowDate).map((p) => [p.type, p.value]));
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  const hour = Number(parts.hour);
  if (hour < DIGEST_FROM_HOUR || hour >= DIGEST_TO_HOUR) return { sent: 0, due: 0 };

  const { data: stateRow } = await db.from("expenses").select("description").eq("id", DIGEST_ID).maybeSingle();
  let state = {};
  try { state = JSON.parse(stateRow?.description || "{}") || {}; } catch { state = {}; }
  if (state.day === day) return { sent: 0, due: 0 };

  const [{ data: leads }, { data: quotes }, { data: invoices }] = await Promise.all([db.from("leads").select("*"), db.from("quotes").select("*"), db.from("invoices").select("*")]);
  const due = dueTexts({ leads: leads || [], quotes: quotes || [], invoices: invoices || [] }, DEFAULT_TEXTS, day).filter((x) => x.kind !== "lead");
  if (due.length === 0) return { sent: 0, due: 0 };

  const counts = {};
  for (const x of due) counts[x.kind] = (counts[x.kind] || 0) + 1;
  const bits = Object.keys(PLURAL).filter((k) => counts[k]).map((k) => `${counts[k]} ${PLURAL[k][counts[k] === 1 ? 0 : 1]}`);
  // people, not texts: a client with three quotes out counts once in the headline
  const people = new Set(due.map((x) => String(x.who || "").trim().toLowerCase()));
  const res = await sendPush(db, { title: `${people.size} ${people.size === 1 ? "person" : "people"} to text today`, body: `${bits.join(", ")}. Open the hub and tap to send.`, tag: "texts-digest", url: "/" });
  if (res.sent > 0) await db.from("expenses").upsert({ id: DIGEST_ID, category: "System", description: JSON.stringify({ day, n: due.length }), amount: "0", date: day });
  return { sent: res.sent, due: due.length };
}

// Every Sunday from 9am (Brisbane): "do Usher's invoice". Once a day at most, and only if this week's invoice hasn't been made out yet
// (any labourer invoice with a day in this Monday-to-Sunday week counts: lib/labourWeek.js).
// Tapping it opens the Labourer invoice screen. The day it was last sent is kept in one small row. -> { sent }
const LABOUR_REMIND_ID = "sys-labour-remind";
export async function sundayLabourReminder(db, nowDate = new Date()) {
  if (!pushConfigured() || !db) return { sent: 0 };
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", weekday: "short", hourCycle: "h23" }).formatToParts(nowDate).map((p) => [p.type, p.value]));
  if (parts.weekday !== "Sun" || Number(parts.hour) < 9 || Number(parts.hour) >= 20) return { sent: 0 };
  const day = `${parts.year}-${parts.month}-${parts.day}`;
  const { data: stateRow } = await db.from("expenses").select("description").eq("id", LABOUR_REMIND_ID).maybeSingle();
  let state = {};
  try { state = JSON.parse(stateRow?.description || "{}") || {}; } catch { state = {}; }
  if (state.day === day) return { sent: 0 };
  const { data: invoices } = await db.from("expenses").select("id,description,date").eq("category", "Labour invoice");
  if (invoicedThisWeek(invoices || [], day)) return { sent: 0 }; // this week's is already made out
  const res = await sendPush(db, { title: "Do Usher's invoice", body: "It's Sunday. Open the hub and make out his invoice for the week.", tag: "labour-invoice", url: "/?tab=finances&labour=1" });
  if (res.sent > 0) await db.from("expenses").upsert({ id: LABOUR_REMIND_ID, category: "System", description: JSON.stringify({ day }), amount: "0", date: day });
  return { sent: res.sent };
}

// Clients waiting on your reply (a line "Needs a reply (...)" on their lead, see lib/needsReply.js) get a nag: 2 hours after the hub first saw it, then
// every 4 hours, 8am to 8pm Brisbane, up to 6 times, until you tap Replied (or the line is removed). State: one small System row.
const REPLY_NUDGE_ID = "sys-replynudge";
export async function nudgeNeedsReply(db, nowDate = new Date()) {
  if (!pushConfigured() || !db) return { sent: 0 };
  const hour = Number(new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Brisbane", hour: "2-digit", hourCycle: "h23" }).format(nowDate));
  const { data: leads } = await db.from("leads").select("id,name,notes");
  const waiting = (leads || []).filter((l) => needsReply(l.notes));
  const { data: row } = await db.from("expenses").select("description").eq("id", REPLY_NUDGE_ID).maybeSingle();
  let state = {};
  try { state = JSON.parse(row?.description || "{}") || {}; } catch { state = {}; }
  let changed = false;
  for (const id of Object.keys(state)) if (!waiting.some((l) => l.id === id)) { delete state[id]; changed = true; } // replied: forget it
  let sent = 0;
  const now = nowDate.getTime();
  for (const l of waiting) {
    const s = state[l.id] || (state[l.id] = { first: nowDate.toISOString(), n: 0, last: null });
    if (!row || !state[l.id].first) changed = true;
    const due = s.n === 0 ? now - Date.parse(s.first) >= 2 * 3600000 : now - Date.parse(s.last) >= 4 * 3600000;
    if (!due || s.n >= 6 || hour < 8 || hour >= 20) continue;
    const r = await sendPush(db, { title: `Still waiting on your reply: ${l.name}`, body: `${needsReply(l.notes).summary} Open Leads, then tap Replied when you've answered.`.slice(0, 150), tag: `reply-${l.id}`, url: "/?tab=leads" });
    if (r.sent > 0) { s.n += 1; s.last = nowDate.toISOString(); sent += 1; changed = true; }
  }
  if (changed) await db.from("expenses").upsert({ id: REPLY_NUDGE_ID, category: "System", description: JSON.stringify(state), amount: "0", date: nowDate.toISOString().slice(0, 10) });
  return { sent };
}

// A referred client's final invoice has just been paid: the referrer has earned their $100 gift card (lib/referrals.js). One buzz per referral,
// remembered in a small row; the card on the Board stays until "gift card given" is tapped.
const REF_NUDGE_ID = "sys-refnudge";
export async function referralDueAlert(db, nowDate = new Date()) {
  if (!pushConfigured() || !db) return { sent: 0 };
  const [{ data: leads }, { data: quotes }, { data: invoices }, { data: row }] = await Promise.all([
    db.from("leads").select("id,name,phone,email,status,notes").ilike("notes", "%Referred by:%"),
    db.from("quotes").select("id,clientName,clientPhone,clientEmail,status,items"),
    db.from("invoices").select("id,quoteId,clientName,status,items"),
    db.from("expenses").select("description").eq("id", REF_NUDGE_ID).maybeSingle(),
  ]);
  const owed = referralRewards(leads || [], quotes || [], invoices || []).filter((r) => r.state === "owed");
  if (!owed.length) return { sent: 0 };
  let told = [];
  try { told = JSON.parse(row?.description || "[]") || []; } catch { told = []; }
  let sent = 0;
  for (const r of owed) {
    if (told.includes(r.lead.id)) continue;
    const res = await sendPush(db, { title: `Referral reward due: ${r.referrer}`, body: `${r.lead.name}'s final invoice is paid. Time for ${r.referrer}'s $${REFERRAL_REWARD} gift card.`.slice(0, 150), tag: `referral-${r.lead.id}`, url: "/" });
    if (res.sent > 0) { told.push(r.lead.id); sent += 1; }
  }
  if (sent) await db.from("expenses").upsert({ id: REF_NUDGE_ID, category: "System", description: JSON.stringify(told.slice(-200)), amount: "0", date: nowDate.toISOString().slice(0, 10) });
  return { sent };
}

// A client said yes or no to a quote (online, by text or by email): buzz the phone. dec = what decideQuote returned.
export async function decisionAlert(db, dec) {
  const accepted = dec.decision === "accept";
  // an acceptance raises the deposit invoice too (lib/raiseDeposit.js never throws; nothing is sent to the client)
  const deposit = accepted ? await raiseDeposit(db, dec.quote?.id) : null;
  try {
    const name = dec.quote?.clientName || "a client";
    return await sendPush(db, { title: accepted ? `Quote accepted: ${name}` : `Quote declined: ${name}`, body: `${dec.quote?.docNumber || "Their quote"}${deposit ? `. Deposit invoice ${deposit.docNumber} is ready to send` : ""}${accepted ? ". Tap to set a start date." : ""}`, tag: `decision-${dec.quote?.id}`, url: "/?tab=quotes" });
  } catch { return { sent: 0 }; } // the alert is a bonus: never block the decision
}

// A hipages lead that's still waiting for a first reply gets a reminder 10 minutes after the hub first saw it, then every 30 minutes,
// up to 4 times, and only while it's fresh (under 12 hours). What's been sent is kept in one small row.
export async function nudgeUnanswered(db) {
  if (!pushConfigured() || !db) return { nudged: 0 };
  const [{ data: leads }, { data: quotes }, { data: stateRow }] = await Promise.all([
    db.from("leads").select("id,name,phone,email,source,status,createdAt"),
    db.from("quotes").select("id,docNumber,clientName,clientPhone,clientEmail,status,address,suburb"),
    db.from("expenses").select("description").eq("id", NUDGE_ID).maybeSingle(),
  ]);
  let state = {};
  try { state = JSON.parse(stateRow?.description || "{}") || {}; } catch { state = {}; }
  const now = Date.now();
  // only leads from today or yesterday (Brisbane), so an old lead nobody ever replied to doesn't start buzzing
  const day = (offset) => new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(new Date(now + offset * 86400000));
  const oldest = day(-1);
  const waiting = (leads || []).filter((l) => l.source === "hipages" && l.status === "New" && String(l.createdAt || "").slice(0, 10) >= oldest && !hasQuote(l, quotes || []));
  let nudged = 0;
  for (const l of waiting) {
    const s = (state[l.id] = state[l.id] || { first: now, last: 0, n: 0 });
    const mins = Math.round((now - s.first) / 60000);
    if (now - s.first > 12 * 3600000 || s.n >= 4) continue;
    if (mins < 10 || (s.last && now - s.last < 30 * 60000)) continue;
    await sendPush(db, { title: `Reply to ${l.name || "the new lead"} (hipages)`, body: `Waiting ${mins} min. The first text wins the job.`, tag: `lead-${l.id}`, url: "/" });
    s.last = now;
    s.n += 1;
    nudged++;
  }
  for (const id of Object.keys(state)) if (!waiting.some((l) => l.id === id) && now - state[id].first > 24 * 3600000) delete state[id];
  await db.from("expenses").upsert({ id: NUDGE_ID, category: "System", description: JSON.stringify(state), amount: "0", date: new Date().toISOString().slice(0, 10) });
  return { nudged };
}
