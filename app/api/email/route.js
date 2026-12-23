// Email a quote or invoice (or a follow-up / start-date / payment reminder) to the client, from the business Gmail account.
//   GET  -> is sending set up?
//   POST { kind, id, ids?, preview?, subject?, body? }
//        ids:           other quotes/invoices for the SAME client to send in the same email (the wording goes plural)
//        preview: true  -> returns who it would go to, the wording, and the client's other documents (nothing is sent)
//        otherwise      -> sends it, attaches the PDFs where it makes sense, and records that it was sent.
// The hub has no login, so this is deliberately narrow: the recipient is ALWAYS the email saved on the quote/invoice (or on
// the matching lead) and never comes from the request, only the app's own pages may call it, the same document can't be sent
// twice within two minutes, and there is a daily limit.
import { NextResponse } from "next/server";
import { sameClientName } from "@/lib/leadQuotes";
import { sameClient, differentPeople } from "@/lib/samePerson";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { renderPdf } from "@/lib/pdf";
import { buildFilename, money, itemsTotal, gstBreakdown } from "@/lib/logic";
import { CASH_PREFIX, cashPriceOf, quoteTotalInc, sensibleCashPrice } from "@/lib/cashPrice";
import { KINDS, DAILY_CAP, COOLDOWN_SECONDS, MAX_DOCS, getMailer, composeEmail, docLabels, sendEmail, isEmail, suggestEmail } from "@/lib/email";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

const NO_STORE = { headers: { "Cache-Control": "no-store" } };
const tail = (s) => String(s || "").replace(/\D/g, "").slice(-9);
const norm = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const startOfTodayBrisbane = () => {
  const d = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(new Date());
  return new Date(`${d}T00:00:00+10:00`).toISOString();
};
const todayBrisbane = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(new Date());

const sameOrigin = (req) => {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (origin) {
    try { return new URL(origin).host === host; } catch { return false; }
  }
  return req.headers.get("sec-fetch-site") === "same-origin";
};

// Updates a row, leaving out any column the database doesn't have yet.
async function safeUpdate(table, id, patch) {
  let cur = { ...patch };
  for (let i = 0; i < 6; i++) {
    const { error } = await supabaseAdmin.from(table).update(cur).eq("id", id);
    if (!error) return;
    const missing = /Could not find the '([^']+)' column/.exec(error.message || "")?.[1];
    if (!missing || !(missing in cur)) throw new Error(error.message);
    delete cur[missing];
  }
}

export async function GET() {
  const m = getMailer();
  return NextResponse.json({ configured: !!m, from: m?.user || null, test: !!m?.test }, NO_STORE);
}

export async function POST(req) {
  // Whatever goes wrong, answer with a readable reason (and log it) rather than a bare server error.
  try {
    return await handle(req);
  } catch (e) {
    console.error("email route failed:", e?.stack || e);
    return NextResponse.json({ error: `Something went wrong: ${e?.message || e}` }, { status: 500 });
  }
}

async function handle(req) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  if (!supabaseAdmin) return NextResponse.json({ error: "Database not configured" }, { status: 501 });

  const body = await req.json().catch(() => ({}));
  const spec = KINDS[body.kind];
  if (!spec || !body.id) return NextResponse.json({ error: "Unknown kind or missing id" }, { status: 400 });

  const ids = [...new Set([body.id, ...(Array.isArray(body.ids) ? body.ids : [])].map(String))].slice(0, MAX_DOCS);
  const { data: found, error } = await supabaseAdmin.from(spec.table).select("*").in("id", ids);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const recs = ids.map((i) => (found || []).find((r) => r.id === i)).filter(Boolean);
  if (recs.length !== ids.length) return NextResponse.json({ error: "Couldn't find that document" }, { status: 404 });
  if (!("lastEmailed" in recs[0])) {
    return NextResponse.json({ error: "Emailing needs one small database update first (migration 8 in the supabase folder).", needsMigration: true }, { status: 501 });
  }
  const client = norm(recs[0].clientName);
  if (recs.some((r) => norm(r.clientName) !== client || differentPeople(recs[0], r))) return NextResponse.json({ error: "Those belong to different clients, so they can't go in one email." }, { status: 400 });

  // Who it goes to: the email saved on the document, else on its quote, else the matching lead's.
  const { data: leads } = await supabaseAdmin.from("leads").select("id,name,phone,email,address,status");
  const emailFor = async (rec) => {
    if (isEmail(rec.clientEmail)) return rec.clientEmail.trim();
    const quote = spec.table === "invoices" && rec.quoteId ? (await supabaseAdmin.from("quotes").select("clientName,clientPhone,clientEmail").eq("id", rec.quoteId).maybeSingle()).data : null;
    // (the linked quote only counts when it's for the same person: a neighbour's invoice shares the quote with the client)
    if (quote && sameClientName(quote.clientName, rec.clientName) && isEmail(quote.clientEmail)) return quote.clientEmail.trim();
    const phone = tail(rec.clientPhone || (quote && sameClientName(quote.clientName, rec.clientName) ? quote.clientPhone : ""));
    const lead = (leads || []).find((l) => isEmail(l.email) && ((phone.length >= 8 && tail(l.phone) === phone) || sameClient(l, rec)));
    return lead?.email?.trim() || "";
  };
  const addresses = [...new Set((await Promise.all(recs.map(emailFor))).filter(Boolean))];
  if (addresses.length > 1) return NextResponse.json({ error: "Those have different email addresses saved, so they can't go in one email." }, { status: 400 });
  const to = addresses[0] || "";

  const composed = composeEmail(body.kind, recs);
  const subject = String(body.subject ?? composed.subject).slice(0, 200).replace(/[\r\n]+/g, " ").trim() || composed.subject;
  const text = String(body.body ?? composed.text).slice(0, 4000);
  const mailer = getMailer();
  // With several in one email, each file name says which it is (e.g. "Quote Brendan Robina Colorbond fence 1.8m Colorbond (26m).pdf").
  const labels = recs.length > 1 ? docLabels(body.kind, recs) : [];
  const fileName = (r, i) => `${buildFilename(spec.pdf, r)}${labels[i] ? ` ${labels[i]}` : ""}.pdf`.replace(/[\/:*?"<>|]/g, "");
  const attachmentNames = spec.pdf ? recs.map((r, i) => fileName(r, i)) : [];

  if (body.preview) {
    // The same client's other documents that could go in the same email.
    const { data: all } = await supabaseAdmin.from(spec.table).select("*");
    const eligible = (r) => (spec.table === "quotes" ? ["Draft", "Sent"].includes(r.status) : r.status !== "Paid");
    const others = spec.pdf
      ? (all || [])
          .filter((r) => !ids.includes(r.id) && norm(r.clientName) === client && recs.every((x) => !differentPeople(x, r)) && eligible(r))
          .map((r) => ({ id: r.id, label: [r.docNumber, r.jobType, money(gstBreakdown(itemsTotal(r.items)).total)].filter(Boolean).join(" · ") }))
      : [];
    // The cash price that could be offered for each quote (the quote email and its follow-up only)
    const cash = ["quote", "followup"].includes(body.kind)
      ? recs.map((r) => { const total = Math.round(quoteTotalInc(r) * 100) / 100; return { id: r.id, label: [r.docNumber, r.jobType].filter(Boolean).join(" · ") || "Quote", total, price: cashPriceOf(total) }; }).filter((c) => c.price > 0)
      : [];
    return NextResponse.json({ ok: true, cash, configured: !!mailer, from: mailer?.user || null, to: isEmail(to) ? to : "", subject, body: text, attachments: attachmentNames, others, ids, suggest: suggestEmail(to), name: recs[0].clientName || "" }, NO_STORE);
  }

  if (!mailer) return NextResponse.json({ error: "Email isn't set up yet — add GMAIL_USER and GMAIL_APP_PASSWORD." }, { status: 501 });
  const typo = suggestEmail(to);
  if (typo) return NextResponse.json({ error: `The address saved for this client (${to}) looks misspelled. Did you mean ${typo}? Fix it on the quote (or lead) and try again — nothing was sent.`, suggest: typo }, { status: 422 });
  if (!isEmail(to)) return NextResponse.json({ error: "There's no email address saved for this client. Add one and try again.", needsEmail: true }, { status: 422 });
  if (recs.some((r) => r.lastEmailed && Date.now() - Date.parse(r.lastEmailed) < COOLDOWN_SECONDS * 1000)) {
    return NextResponse.json({ error: "That was only just sent — wait a couple of minutes before sending it again." }, { status: 429 });
  }
  const since = startOfTodayBrisbane();
  const counts = await Promise.all(["quotes", "invoices"].map((t) => supabaseAdmin.from(t).select("id", { count: "exact", head: true }).gte("lastEmailed", since)));
  if (counts.reduce((n, c) => n + (c.count || 0), 0) >= DAILY_CAP) {
    return NextResponse.json({ error: `That's the daily limit of ${DAILY_CAP} emails. It resets tomorrow.` }, { status: 429 });
  }

  const attachments = [];
  try {
    if (spec.pdf) {
      for (const [i, r] of recs.entries()) {
        const { pdf } = await renderPdf(spec.pdf, r);
        attachments.push({ filename: fileName(r, i), content: pdf, contentType: "application/pdf" });
      }
    }
    await sendEmail({ mailer, to, subject, text, attachments });
  } catch (e) {
    console.error("email send failed", e.message);
    return NextResponse.json({ error: `Couldn't send: ${e.message}` }, { status: 502 });
  }

  // A cash price that went out in the email is remembered, so "Apply cash price" on the quote uses exactly that figure.
  if (["quote", "followup"].includes(body.kind) && Array.isArray(body.cash)) {
    for (const c of body.cash.slice(0, MAX_DOCS)) {
      const rec = recs.find((r) => r.id === String(c?.id));
      if (!rec || !sensibleCashPrice(quoteTotalInc(rec), c.price)) continue;
      const { error: ce } = await supabaseAdmin.from("expenses").upsert({ id: `${CASH_PREFIX}${rec.id}`, category: "System", description: String(Math.round(Number(c.price))), amount: "0", date: todayBrisbane() });
      if (ce) console.error("cash price not recorded", ce.message);
    }
  }

  // Record it, so it isn't offered again and the quote moves on.
  const marked = [];
  for (const rec of recs) {
    const patch = { lastEmailed: new Date().toISOString() };
    if (!isEmail(rec.clientEmail)) patch.clientEmail = to; // remember the address that worked
    if (body.kind === "quote" && rec.status === "Draft") { patch.status = "Sent"; marked.push(`${rec.docNumber || "Quote"} marked as Sent.`); }
    if (body.kind === "followup") patch.lastFollowUp = todayBrisbane();
    if (body.kind === "start") patch.lastFollowUp = `start:${rec.startDate}`;
    if (body.kind === "chase") patch.lastChase = todayBrisbane();
    if (body.kind === "review") patch.lastChase = `review:${todayBrisbane()}`;
    try {
      await safeUpdate(spec.table, rec.id, patch);
    } catch (e) {
      console.error("email sent but couldn't record it", e.message);
    }
    // A quote that has gone out moves its lead on from New/Contacted to Quoted (a quote made outside "Start quote" never did).
    if (body.kind === "quote") {
      const p = tail(rec.clientPhone);
      const lead = (leads || []).find((l) => ["New", "Contacted"].includes(l.status) && ((p.length === 9 && tail(l.phone) === p) || sameClient(l, rec)));
      if (lead) {
        const { error: le } = await supabaseAdmin.from("leads").update({ status: "Quoted" }).eq("id", lead.id).in("status", ["New", "Contacted"]);
        if (le) console.error("quote sent but the lead wasn't moved to Quoted", le.message);
      }
    }
  }
  return NextResponse.json({ ok: true, to, marked, docNumbers: recs.map((r) => r.docNumber).filter(Boolean), attached: attachments.map((a) => a.filename), test: !!mailer.test }, NO_STORE);
}
