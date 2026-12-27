// Brings leads in from the business Gmail inbox.
//   - hipages: when you accept a hipages lead, hipages emails the client's details here -> a new lead (source "hipages")
//   - direct enquiries: a person emailing you about a fence -> a new lead (source "email"); their replies later (address, "free from
//     3:30", a cancellation) update that lead the same way forwarded texts do
// Everything else in the inbox is ignored.
//   GET  -> is it set up?
//   POST -> look for new emails and act on them. Safe to call as often as you like.
// Read-only: the mailbox is opened read-only, so nothing is ever marked read, moved, labelled or deleted. Uses the same
// GMAIL_USER / GMAIL_APP_PASSWORD as the quote emails. Called by the hub while it's open, or by an outside timer with x-api-key.
import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { isJobDetails, parseJobDetails } from "@/lib/hipages";
import { headerMap, classifyWhy, isReply, isPlainForward, leadFromEmail, leadFromEmailAi, applyClientMessage, matchLead, cleanBody, findPhone, nameKeys } from "@/lib/inboxLeads";
import { detectDecision, decideQuote, saveDecision } from "@/lib/quoteDecision";
import { removeIfWentElsewhere } from "@/lib/lostLead";
import { renameClient } from "@/lib/leadName";
import { loadTemplateWording } from "@/lib/templateWording";
import { judgeEnquiry, decideEnquiry, fillFromAi } from "@/lib/enquiryAi";
import { rememberUnsure, WORKISH } from "@/lib/unsure";
import { saveReplyDraft } from "@/lib/replyQueue";
import { leadFromWebsiteForm } from "@/lib/websiteForm";
import { relevantParts } from "@/lib/relevant";
import { clientFromQuotes } from "@/lib/leadQuotes";
import { sendPush, decisionAlert, nudgeUnanswered, nudgeNeedsReply, referralDueAlert, dailyTextsDigest, sundayLabourReminder } from "@/lib/push";
import { calendarRound } from "@/lib/calendarRound";
import { depositUpdates } from "@/lib/depositDates";
import { foldUpdate, jobFacts } from "@/lib/noteSummary";
import { draftAlternativeQuote } from "@/lib/variantDraft";
import { worthDrafting, draftFiles, queueDraft, runDraftQueue, draftFor } from "@/lib/autoDraft";
import { triageMessage } from "@/lib/triage";
import { parseWorkOrder } from "@/lib/workOrder";
import { applyWorkOrder } from "@/lib/workOrderApply";
import { mondayBrief } from "@/lib/brief";
import { attachmentsOf, looksLikeSupplierMail, isSupplierSender, importSupplierMails } from "@/lib/supplierMail";
import { EMAIL_IN_ID, INBOX_CURSOR_ID } from "@/lib/systemRows";
import { handleChangeRequest, dryRun } from "@/lib/autoEdits";
import { getMailer, sendEmail } from "@/lib/email";
import { renderPdf } from "@/lib/pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120; // drafting a quote from a big set of plans can take the best part of a minute

const NO_STORE = { headers: { "Cache-Control": "no-store" } };
const FIRST_LOOK_DAYS = 3; // how far back to look the first time (or if the "last checked" note can't be saved)
const OVERLAP_MS = 10 * 60 * 1000; // re-read the last few minutes each time, so nothing slips between two checks
const MIN_GAP_MS = 30 * 1000;
const MAX_LISTED = 80; // newest emails looked at per check
const MAX_DOWNLOADED = 20; // of those, the ones worth reading in full
const MAX_SUPPLIER_MAILS = 6; // supplier invoice emails read per check
const tail = (s) => String(s || "").replace(/\D/g, "").slice(-9);

const sameOrigin = (req) => {
  const origin = req.headers.get("origin");
  const host = req.headers.get("host");
  if (origin) {
    try { return new URL(origin).host === host; } catch { return false; }
  }
  return req.headers.get("sec-fetch-site") === "same-origin";
};
const hasKey = (req) => {
  const expected = process.env.PHONE_AGENT_API_KEY;
  if (!expected) return false;
  const a = Buffer.from(req.headers.get("x-api-key") || "");
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const configured = () => !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);

let running = false;
let lastRun = 0;

// New emails worth acting on -> [{ kind: "hipages"|"client", messageId, receivedAt, subject, text, display, address, headers }]
// `keep(summary)` decides, from the envelope and headers alone, which ones are downloaded in full.
async function fetchEmails(since, keep, seenSupplier = new Set(), isKnown = () => true, isClient = () => false) {
  const client = new ImapFlow({
    host: process.env.IMAP_HOST || "imap.gmail.com",
    port: Number(process.env.IMAP_PORT) || 993,
    secure: true,
    auth: { user: process.env.GMAIL_USER, pass: String(process.env.GMAIL_APP_PASSWORD).replace(/\s+/g, "") },
    logger: false,
    socketTimeout: 40000,
  });
  const found = [];
  const supplierMails = [];
  const trail = []; // what happened to the emails that were never downloaded (only ones that matter: see below)
  const idOf = (s) => s.headers["message-id"] || `uid${s.uid}`;
  const note = (s, o) => trail.push({ id: idOf(s), r: s.receivedAt.toISOString(), from: s.address, subj: String(s.subject || "").slice(0, 80), o });
  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX", { readOnly: true });
    try {
      const uids = (await client.search({ since: new Date(since.getTime() - 24 * 3600 * 1000) }, { uid: true })) || [];
      // First pass: just who it's from, the subject and a few headers (cheap).
      const listed = [];
      const wanted = ["list-unsubscribe", "list-id", "precedence", "auto-submitted", "in-reply-to", "references", "message-id"];
      if (uids.length) {
        for await (const m of client.fetch(uids.slice(-MAX_LISTED).join(","), { uid: true, envelope: true, internalDate: true, headers: wanted, bodyStructure: true }, { uid: true })) {
          const from = m.envelope?.from?.[0] || {};
          listed.push({
            uid: m.uid,
            receivedAt: new Date(m.internalDate),
            subject: m.envelope?.subject || "",
            display: from.name || "",
            address: from.address || "",
            headers: headerMap(m.headers ? m.headers.toString("utf8") : ""),
            attachments: attachmentsOf(m.bodyStructure),
          });
        }
      }
      // Second pass: download in full only the ones that could matter.
      // (An email that was dropped is written down with the reason when it could be work: a fence-sounding subject, or a person's reply.)
      const candidates = listed
        .filter((s) => s.receivedAt > since)
        .map((s) => { const c = classifyWhy({ address: s.address, subject: s.subject, headers: s.headers, self: process.env.GMAIL_USER }); return { ...s, kind: c.kind, why: c.why }; })
        .filter((s) => {
          if ((looksLikeSupplierMail(s) && !isClient(s)) || isSupplierSender(s)) { if (WORKISH.test(s.subject)) note(s, "ignored: it looks like a supplier's invoice or receipt"); return false; } // a supplier's email is never a lead
          if (!s.kind) { if (WORKISH.test(s.subject)) note(s, `ignored: ${s.why}`); return false; }
          if (s.kind === "hipages" && !isJobDetails({ from: s.address, subject: s.subject })) return false;
          if (s.kind !== "hipages" && !keep(s)) { note(s, "ignored: a reply from someone who isn't a lead or client"); return false; }
          return true;
        });
      if (candidates.length > MAX_DOWNLOADED) for (const s of candidates.slice(0, candidates.length - MAX_DOWNLOADED)) note(s, "not read: too many emails came in at once");
      candidates.splice(0, Math.max(0, candidates.length - MAX_DOWNLOADED));
      // Supplier invoices and receipts (a PDF or photo from Our Town, Bunnings...): downloaded separately, once each.
      const supKey = (s) => s.headers["message-id"] || `uid${s.uid}`;
      const supplierCandidates = listed.filter((s) => s.receivedAt > since && looksLikeSupplierMail(s) && !isClient(s) && !seenSupplier.has(supKey(s))).slice(-MAX_SUPPLIER_MAILS);
      for (const s of supplierCandidates) {
       try {
        const msg = await client.fetchOne(String(s.uid), { source: true }, { uid: true });
        if (!msg?.source) continue;
        const mail = await simpleParser(msg.source);
        if (/\bdmarc=fail\b/i.test(String(mail.headers?.get("authentication-results") || ""))) continue;
        const attachments = (mail.attachments || [])
          .filter((a) => /^(?:application\/pdf|image\/(?:jpeg|jpg|png|heic|heif|webp))$/i.test(a.contentType || "") && a.size <= 6 * 1024 * 1024 && (/pdf/i.test(a.contentType) || a.size > 30000))
          .slice(0, 4)
          .map((a) => ({ filename: a.filename || "", mediaType: a.contentType, base64: a.content.toString("base64") }));
        if (attachments.length) supplierMails.push({ key: supKey(s), messageId: mail.messageId || `uid${s.uid}`, subject: s.subject, display: s.display, address: s.address, receivedAt: s.receivedAt, attachments });
       } catch (e) {
        console.log("inbox: a supplier email couldn't be downloaded —", String(e?.message || e).slice(0, 100)); // never lets this hold up the leads
       }
      }
      for (const s of candidates) {
        const msg = await client.fetchOne(String(s.uid), { source: true }, { uid: true });
        if (!msg?.source) continue;
        const mail = await simpleParser(msg.source);
        // A forged email that merely claims to be from someone fails these checks in Gmail's own headers.
        const auth = String(mail.headers?.get("authentication-results") || "");
        const failed = auth.match(/\b(dmarc|dkim|spf)=fail\b/i);
        // A forged email could change a lead or accept a quote, so a failed check drops anything from (or about) someone the hub knows.
        // A stranger's first enquiry is only ever a new lead for you to look at, so it's kept and flagged rather than lost.
        if (failed && (isReply(s) || isKnown(s))) { note(s, `not read: Gmail's ${failed[1].toUpperCase()} check on the sender failed, so it could be forged`); continue; }
        found.push({ ...s, messageId: mail.messageId || `uid${s.uid}`, text: mail.text || "", files: draftFiles(mail.attachments), unverified: failed ? failed[1].toUpperCase() : "" });
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
  found.supplier = supplierMails;
  found.trail = trail;
  return found;
}

async function fetchFilesFor(messageId) {
  const client = new ImapFlow({ host: process.env.IMAP_HOST || "imap.gmail.com", port: Number(process.env.IMAP_PORT) || 993, secure: true, auth: { user: process.env.GMAIL_USER, pass: String(process.env.GMAIL_APP_PASSWORD).replace(/\s+/g, "") }, logger: false, socketTimeout: 20000 });
  await client.connect();
  try {
    const lock = await client.getMailboxLock("INBOX", { readOnly: true });
    try {
      const uids = (await client.search({ header: { "message-id": messageId } }, { uid: true })) || [];
      if (!uids.length) return [];
      const msg = await client.fetchOne(String(uids[uids.length - 1]), { source: true }, { uid: true });
      return msg?.source ? draftFiles((await simpleParser(msg.source)).attachments) : [];
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
}

export async function GET(req) {
  const base = { configured: configured() && !!supabaseAdmin, aiKeySet: !!process.env.ANTHROPIC_API_KEY };
  // ?ai=check (only with the x-api-key header): a tiny test call to each Claude model the hub uses, so a wrong model name or a bad key shows up
  if (new URL(req.url).searchParams.get("ai") === "check" && hasKey(req)) {
    const { default: Anthropic } = await import("@anthropic-ai/sdk");
    const results = {};
    if (process.env.ANTHROPIC_API_KEY) {
      const client = new Anthropic({ timeout: 20000, maxRetries: 0 });
      for (const model of ["claude-haiku-5-5", "claude-sonnet-4-6"]) {
        try {
          await client.messages.create({ model, max_tokens: 5, messages: [{ role: "user", content: "Reply with ok" }] });
          results[model] = "ok";
        } catch (e) {
          results[model] = `${e?.status || ""} ${String(e?.message || e).slice(0, 140)}`.trim();
        }
      }
    }
    return NextResponse.json({ ...base, results }, NO_STORE);
  }
  return NextResponse.json(base, NO_STORE);
}

export async function POST(req) {
  if (!sameOrigin(req) && !hasKey(req)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  if (!configured()) return NextResponse.json({ configured: false });
  if (!supabaseAdmin) return NextResponse.json({ error: "Database not configured" }, { status: 501 });
  await loadTemplateWording(supabaseAdmin); // drafts use the wording you saved on job templates
  if (new URL(req.url).searchParams.get("autofix") === "dry" && hasKey(req)) {
    const b = await req.json().catch(() => ({}));
    return NextResponse.json(await dryRun({ db: supabaseAdmin, address: b.address, text: b.text }), NO_STORE);
  }
  if (new URL(req.url).searchParams.get("draft") === "dry" && hasKey(req)) {
    const b = await req.json().catch(() => ({}));
    const { data: lead } = await supabaseAdmin.from("leads").select("id,name,phone,email,address,jobType,notes,status").eq("id", String(b.leadId || "")).maybeSingle();
    if (!lead) return NextResponse.json({ error: "No such lead" }, { status: 404 });
    const started = Date.now();
    try {
      const files = b.files?.length ? b.files : b.messageId ? await fetchFilesFor(String(b.messageId)) : []; // the same way a queued email gets its attachments
      const r = await draftFor({ db: supabaseAdmin, lead: { ...lead, notes: b.notes ?? lead.notes }, text: b.text, subject: b.subject, files, attempt: b.attempt || 1, timeout: Math.max(20000, 110000 - (Date.now() - started)) });
      return NextResponse.json({ ...r, limit: maxDuration, attached: files.map((f) => `${f.mediaType} ${Math.round(f.base64.length * 0.75 / 1024)}KB`), seconds: Math.round((Date.now() - started) / 1000) }, NO_STORE);
    } catch (e) {
      return NextResponse.json({ error: String(e?.message || e).slice(0, 300), seconds: Math.round((Date.now() - started) / 1000) }, NO_STORE);
    }
  }
  // remember that the outside timer (cron-job.org) is calling, so the Board can say whether it's set up
  if (hasKey(req)) await supabaseAdmin.from("expenses").upsert({ id: "sys-timer", category: "System", description: JSON.stringify({ last: new Date().toISOString() }), amount: "0", date: new Date().toISOString().slice(0, 10) });
  if (running || Date.now() - lastRun < MIN_GAP_MS) return NextResponse.json({ configured: true, skipped: true });
  running = true;
  const startedAt = new Date();
  try {
    // When it last looked is kept on the settings row (column added by migration 9). Without it, the last few days are checked each time.
    const { data: srows } = await supabaseAdmin.from("settings").select("*").limit(1);
    const settings = (srows || [])[0] || null;
    const canRemember = !!settings && "inboxCursor" in settings;
    const { data: cursorRow } = await supabaseAdmin.from("expenses").select("description").eq("id", INBOX_CURSOR_ID).maybeSingle();
    const cursor = canRemember && settings.inboxCursor ? new Date(settings.inboxCursor) : cursorRow?.description ? new Date(cursorRow.description) : null;
    const since = cursor && !Number.isNaN(cursor.getTime()) ? new Date(cursor.getTime() - OVERLAP_MS) : new Date(Date.now() - FIRST_LOOK_DAYS * 24 * 3600 * 1000);

    const { data: leadRows, error: leadErr } = await supabaseAdmin.from("leads").select("id,name,phone,email,address,notes");
    if (leadErr) throw new Error(leadErr.message);
    const leads = [...(leadRows || [])];
    const boxOf = (x) => String(x || "").trim().toLowerCase().replace(/^mailto:/, "").replace(/\+[^@]*@/, "@").replace(/^([^@]+)@/, (_, l) => `${l.replace(/\./g, "")}@`); // ms.burnett@ and msburnett@ are the same mailbox
    const knownEmails = new Set(leads.map((l) => boxOf(l.email)).filter(Boolean));

    // A reply is only worth downloading if it's from someone who is already a lead; a first email from a stranger always is.
    // a client's reply counts too when they have a quote but no lead
    const knownNames = new Set(leads.flatMap((l) => nameKeys(l.name)));
    for (const q of (await supabaseAdmin.from("quotes").select("clientEmail,clientName")).data || []) {
      const x = String(q.clientEmail || "").trim().toLowerCase();
      if (x) knownEmails.add(boxOf(x));
      for (const k of nameKeys(q.clientName)) knownNames.add(k);
    }
    // everyone a quote or invoice has gone to is a client
    const clientBoxes = new Set();
    for (const t of ["quotes", "invoices"]) for (const r of (await supabaseAdmin.from(t).select("clientEmail")).data || []) if (r.clientEmail) clientBoxes.add(boxOf(r.clientEmail));
    for (const x of clientBoxes) knownEmails.add(x);
    // A reply is worth reading when it's from a known address, from someone whose name is a lead or a client (they may be writing from
    // an address the hub never saw, like a quote that was emailed before the hub did it), or it's a reply to one of your own quote emails.
    // supplier-invoice emails already looked at (kept in one small row, newest 300), so a re-read never pays Claude twice for the same email
    const SUP_SEEN_ID = "sys-seen-sup";
    const { data: supSeenRow } = await supabaseAdmin.from("expenses").select("description").eq("id", SUP_SEEN_ID).maybeSingle();
    let supSeenList = [];
    try { supSeenList = JSON.parse(supSeenRow?.description || "[]") || []; } catch { supSeenList = []; }
    const isKnown = (s) => knownEmails.has(boxOf(s.address)) || nameKeys(s.display).some((k) => knownNames.has(k));
    const emails = await fetchEmails(since, (s) => !isReply(s) || isPlainForward(s) || isKnown(s) || /lyons fencing/i.test(s.subject), new Set(supSeenList), isKnown, (s) => clientBoxes.has(boxOf(s.address)));
    let quotesCache = null; // loaded only if an email sounds like an acceptance or a decline
    const loadQuotes = async () => {
      if (!quotesCache) quotesCache = (await supabaseAdmin.from("quotes").select("id,docNumber,clientName,clientPhone,clientEmail,address,suburb,jobType,status,date")).data || [];
      return quotesCache;
    };
    // emails already folded into a lead's notes (kept in one small row, newest 300), so a re-read never folds the same email twice
    const SEEN_ID = "sys-folded";
    const { data: seenRow } = await supabaseAdmin.from("expenses").select("description").eq("id", SEEN_ID).maybeSingle();
    let seenList = [];
    try { seenList = JSON.parse(seenRow?.description || "[]") || []; } catch { seenList = []; }
    const seenSet = new Set(seenList);
    let seenChanged = false;
    const created = [];
    const updated = [];
    const alerts = []; // phone alerts to send once the inbox has been read
    let alreadyHave = 0;
    let unreadable = 0;
    const traced = new Map(); // the outcome for each email that was downloaded (the sender and subject are kept, never the message)
    const trace = (e, o) => traced.set(e.headers?.["message-id"] || `uid${e.uid}`, { id: e.headers?.["message-id"] || `uid${e.uid}`, r: e.receivedAt.toISOString(), from: e.address, subj: String(e.subject || "").slice(0, 80), o });

    for (const e of emails.sort((a, b) => a.receivedAt - b.receivedAt)) {
      // A quote request from the website's form: a lead with a first text waiting on the Board (you send it yourself)
      if (e.kind === "website") {
        const row = leadFromWebsiteForm({ text: e.text, receivedAt: e.receivedAt });
        if (!row) { unreadable++; trace(e, "a website quote request I couldn't read (layout not recognised)"); continue; }
        if (row.pitch) { trace(e, "a sales pitch sent through your website form"); continue; }
        if (leads.some((l) => l.id === row.id || (tail(row.phone).length === 9 && tail(l.phone) === tail(row.phone)) || (row.email && String(l.email || "").toLowerCase() === row.email))) { alreadyHave++; trace(e, "a website enquiry from someone already in the hub"); continue; }
        const { error } = await supabaseAdmin.from("leads").upsert(row, { onConflict: "id", ignoreDuplicates: true });
        if (error) throw new Error(error.message);
        leads.push(row);
        created.push(row.name);
        trace(e, "made a new lead from your website form");
        if (worthDrafting(row.notes)) await queueDraft(supabaseAdmin, { key: `new-${row.id}`, leadId: row.id, text: row.notes });
        alerts.push({ title: `New website enquiry: ${row.name}`, body: `${[row.address, row.jobType].filter(Boolean).join(" · ") || "Quote request"}. A text is written and ready to send.`, tag: `lead-${row.id}`, url: "/" });
        continue;
      }

      if (e.kind === "hipages") {
        const row = parseJobDetails({ subject: e.subject, text: e.text, receivedAt: e.receivedAt, key: e.messageId });
        if (!row) { unreadable++; trace(e, "a hipages email I couldn't read (layout not recognised)"); console.log("inbox: a hipages job-details email couldn't be read (layout not recognised)"); continue; }
        const dupe = leads.some((l) => l.id === row.id || (tail(row.phone).length === 9 && tail(l.phone) === tail(row.phone)) || (row.email && String(l.email || "").toLowerCase() === row.email));
        if (dupe) { alreadyHave++; trace(e, "a hipages lead already in the hub"); continue; }
        const { error } = await supabaseAdmin.from("leads").upsert(row, { onConflict: "id", ignoreDuplicates: true });
        if (error) throw new Error(error.message);
        leads.push(row);
        created.push(row.name);
        trace(e, "made a new hipages lead");
        if (worthDrafting(row.notes)) await queueDraft(supabaseAdmin, { key: `new-${row.id}`, leadId: row.id, text: row.notes });
        alerts.push({ title: `New hipages lead: ${row.name || "someone"}`, body: `${[row.address, row.jobType].filter(Boolean).join(" · ") || "Job details are in"}. Reply now, the first text wins.`, tag: `lead-${row.id}`, url: "/?tab=leads" });
        console.log("inbox: new lead added from a hipages job-details email");
        continue;
      }

      // A property manager's work order: the quote it names is approved (once per email), and the access details are kept.
      if (e.kind === "workorder") {
        const wo = parseWorkOrder({ subject: e.subject, text: e.text });
        const woId = String(e.messageId || `wo-${e.receivedAt?.getTime?.() || ""}`);
        if (!wo || seenSet.has(woId)) continue;
        seenSet.add(woId); seenList.push(woId); seenChanged = true;
        try {
          const r = await applyWorkOrder(supabaseAdmin, wo, { display: e.display });
          updated.push(`${r.client} (work order ${r.docNumber})`);
          console.log("inbox: work order applied");
        } catch (err) { console.log("inbox: work order couldn't be applied —", String(err?.message || err).slice(0, 100)); }
        continue;
      }

      // A client asking for a wording change or another copy of their quote / invoice gets it back by itself (lib/autoEdits.js)
      if (!e.unverified && clientBoxes.has(boxOf(e.address))) {
        let auto = null;
        try {
          const mailer = getMailer();
          if (mailer) auto = await handleChangeRequest({ db: supabaseAdmin, email: e, render: renderPdf, send: (m) => sendEmail({ mailer, ...m }) });
        } catch (err) { console.log("inbox: change request failed —", String(err?.message || err).slice(0, 120)); }
        if (auto?.done) continue;
        if (auto?.sent) {
          updated.push(`${auto.name} (sent updated ${auto.numbers.join(", ")})`);
          trace(e, `replied with ${auto.numbers.join(", ")}`);
          alerts.push({ title: `Replied to ${auto.name} for you`, body: `Sent the updated ${auto.numbers.join(", ")}. It's in your Sent folder.`, tag: `auto-${auto.numbers[0]}`, url: "/?tab=invoices" });
          continue;
        }
        if (auto) alerts.push({ title: `${auto.name} needs a reply from you`, body: `Not sent automatically: ${auto.why}.`, tag: `auto-${e.address}`, url: "/" });
      }

      // A person's email.
      const lead = e.unverified ? null : matchLead(leads, { address: e.address, text: e.text, display: isReply(e) ? e.display : "" });
      if (lead) {
        trace(e, `matched ${lead.name || "a lead"} (existing lead), nothing new to add`);
        // Each email is acted on ONCE. (The reader looks back a few days on every run, so without this an email that changes the address would
        // be re-applied each time, and two emails with different addresses would swap the address back and forth.)
        const msgId = String(e.messageId || `${lead.id}-${e.receivedAt?.getTime?.() || ""}-${String(e.text || "").slice(0, 30)}`);
        if (seenSet.has(msgId)) continue;
        // "Yep go ahead" / "we've gone with someone else": moves their one sent quote to Accepted / Declined.
        let dec = null;
        const fresh = cleanBody(e.text);
        if (detectDecision(fresh) === "decline" && (await removeIfWentElsewhere(supabaseAdmin, lead, fresh))) {
          seenSet.add(msgId); seenList.push(msgId); seenChanged = true;
          const ix = leads.findIndex((l) => l.id === lead.id);
          if (ix >= 0) leads.splice(ix, 1);
          trace(e, `removed ${lead.name || "the lead"}: they've gone elsewhere`);
          continue;
        }
        if (detectDecision(fresh)) {
          dec = decideQuote({ lead, quotes: await loadQuotes(), text: fresh, via: "email", now: e.receivedAt });
          if (dec && (dec.ambiguous || !(await saveDecision(supabaseAdmin, dec)))) dec = null;
          else if (dec) await decisionAlert(supabaseAdmin, dec);
        }
        if (!dec && !e.unverified && worthDrafting(`${e.subject}\n${fresh}`, e.files?.length > 0) && (await queueDraft(supabaseAdmin, { key: msgId, leadId: lead.id, text: fresh, subject: e.subject, messageId: e.messageId, hasFiles: e.files?.length > 0 }))) trace(e, `matched ${lead.name || "a lead"}: checking whether it needs a quote drafted`);
        const change = applyClientMessage(lead, e.text, e.receivedAt, { skipCancel: !!dec, display: e.display, address: e.address });
        if (!change && !dec) continue;
        const patch = { ...(change?.patch || {}) };
        const applied = [...(change?.applied || [])];
        if (change?.fold) {
          {
            const mid = msgId;
            seenSet.add(mid);
            seenList.push(mid);
            seenChanged = true;
            const base = patch.notes ?? String(lead.notes || "");
            const folded = await foldUpdate(base, { ...change.fold, fullText: cleanBody(e.text) });
            if (folded !== base) { patch.notes = folded.slice(-4000); applied.push("details"); }
            // "My neighbour wants Colorbond instead": the other-material quote is drafted from the one already sent (never sent by itself)
            const alt = await draftAlternativeQuote({ db: supabaseAdmin, lead: { ...lead, notes: patch.notes ?? base }, text: cleanBody(e.text) });
            if (alt?.noteLine) { patch.notes = [String(patch.notes ?? base).trim(), alt.noteLine].filter(Boolean).join("\n").slice(-4000); applied.push("other-material quote drafted"); }
            // "I've paid", "can you start earlier", "there's a problem": noted on the lead and buzzed to the phone so it doesn't get missed
            if (!alt?.noteLine && !applied.includes("site visit wanted")) {
              const tri = await triageMessage({ db: supabaseAdmin, lead: { ...lead, notes: patch.notes ?? base }, text: cleanBody(e.text) });
              if (tri?.noteLine) { patch.notes = [String(patch.notes ?? base).trim(), tri.noteLine].filter(Boolean).join("\n").slice(-4000); applied.push(`flagged: ${tri.intent.replace("_", " ")}`); }
            }
          }
        }
        if (!applied.length && !dec) continue;
        if (dec) {
          patch.status = dec.leadPatch.status;
          patch.notes = [patch.notes ?? String(lead.notes || ""), dec.noteLine].filter((x) => String(x).trim()).join("\n").slice(-4000);
          applied.push(`quote ${dec.decision === "accept" ? "accepted" : "declined"}`);
        }
        if (!lead.email && e.address) patch.email = String(e.address).toLowerCase(); // learn their email while we're here
        const { error } = await supabaseAdmin.from("leads").update(patch).eq("id", lead.id);
        if (error) throw new Error(error.message);
        if (patch.name) await renameClient(supabaseAdmin, lead, patch.name);
        Object.assign(lead, patch);
        if (!seenSet.has(msgId)) { seenSet.add(msgId); seenList.push(msgId); seenChanged = true; } // acted on: not again
        updated.push(`${lead.name} (${applied.join(", ")})`);
        trace(e, `added to ${lead.name || "their"} lead (${applied.join(", ")})`);
        if (applied.includes("site visit wanted")) alerts.push({ title: `Wants a visit: ${lead.name}`, body: "Asked you to come and look. It's on the Visit planner.", tag: `visit-${lead.id}`, url: "/?tab=visits" });
        console.log(`inbox: lead updated from an email (${applied.join(", ")})`);
        continue;
      }
      // An email from a client who has a quote but no lead is that client: keep what matters, on a lead under their own name.
      const client = e.unverified ? null : clientFromQuotes(await loadQuotes(), { phone: findPhone(cleanBody(e.text)), email: e.address });
      if (client) {
        const rel = relevantParts(cleanBody(e.text), { max: 320 });
        const id = `eml${String(client.phone || e.address).replace(/\D/g, "").slice(-9) || String(e.address).replace(/[^a-z0-9]/gi, "").slice(0, 24).toLowerCase()}`;
        if (!rel || leads.some((l) => l.id === id)) { trace(e, "from a client with a quote, nothing new to keep"); continue; }
        const row = { id, name: client.name || e.display || "Client", phone: client.phone || "", email: client.email || String(e.address).toLowerCase(), address: client.address || "", jobType: client.jobType || "Other", status: client.status, notes: `Text ${new Intl.DateTimeFormat("en-AU", { timeZone: "Australia/Brisbane", day: "numeric", month: "short" }).format(e.receivedAt)} (email): ${rel.replace(/\s*\n\s*/g, " ")}`, createdAt: new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(e.receivedAt), source: "email" };
        const { error } = await supabaseAdmin.from("leads").upsert(row, { onConflict: "id", ignoreDuplicates: true });
        if (error) throw new Error(error.message);
        leads.push(row);
        updated.push(`${row.name} (client's email kept)`);
        continue;
      }
      if (isReply(e)) {
        if (isPlainForward(e)) {
          // someone passing an enquiry on: it can't be turned into a lead reliably (the forwarded part is cut off), so it goes where you'll see it
          await rememberUnsure(supabaseAdmin, { channel: "email", from: e.address, name: e.display, email: String(e.address || "").toLowerCase(), text: `${e.subject ? e.subject + ": " : ""}${String(e.text || "")}`, reason: "a forwarded email" });
          trace(e, "a forwarded email: it's on the Board to check");
        } else trace(e, "a reply in an earlier conversation, not a new enquiry");
        continue;
      }
      let row = leadFromEmail({ display: e.display, address: e.address, subject: e.subject, text: e.text, receivedAt: e.receivedAt });
      // A second opinion (lib/enquiryAi.js): a promotion that mentions fencing isn't a lead, and a real request the rules missed is.
      // Only a stranger's first email that is about work in some way is sent for it.
      const bodyText = cleanBody(e.text);
      if (row || (bodyText && bodyText.length <= 3000 && WORKISH.test(`${e.subject || ""} ${bodyText}`))) {
        const ai = await judgeEnquiry({ channel: "email", from: `${e.display || ""} <${e.address}>`, subject: e.subject, text: bodyText });
        const d = decideEnquiry(!!row, ai);
        if (d === "skip") { trace(e, `skipped: read as ${ai?.verdict}${ai?.reason ? ` (${ai.reason})` : ""}`); console.log(`inbox: not a lead (${ai?.verdict}: ${ai?.reason || ""})`); continue; }
        if (d === "unsure") { trace(e, "not sure: it's on the Board to check"); await rememberUnsure(supabaseAdmin, { channel: "email", from: e.address, name: e.display, email: String(e.address || "").toLowerCase(), text: `${e.subject ? e.subject + ": " : ""}${bodyText}`, reason: ai?.reason }); continue; }
        if (d === "make" && !row) row = leadFromEmailAi({ display: e.display, address: e.address, subject: e.subject, text: e.text, receivedAt: e.receivedAt, ai });
        row = fillFromAi(row, ai); // the name / phone / address from the signature that the rules missed
      }
      if (!row) { trace(e, "not read as an enquiry"); continue; }
      if (leads.some((l) => l.id === row.id)) { alreadyHave++; trace(e, "already a lead in the hub"); continue; }
      const { error } = await supabaseAdmin.from("leads").upsert(row, { onConflict: "id", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
      leads.push(row);
      created.push(row.name);
      trace(e, e.unverified ? `made a new lead, but Gmail's ${e.unverified} check on the sender failed, so check it's genuine` : "made a new lead");
      if (!e.unverified && worthDrafting(`${e.subject}\n${bodyText}`, e.files?.length > 0)) await queueDraft(supabaseAdmin, { key: String(e.messageId), leadId: row.id, text: bodyText, subject: e.subject, messageId: e.messageId, hasFiles: e.files?.length > 0 });
      // a first reply is written and waits on the Board: nothing is sent until you press Send
      const drafted = await saveReplyDraft(supabaseAdmin, row, { subject: e.subject, messageId: e.messageId, hasPhotos: (e.attachments || []).some((a) => /^image\//i.test(a.type)) });
      alerts.push({ title: `New enquiry: ${row.name || "someone"}`, body: `${[row.address, row.jobType].filter(Boolean).join(" · ") || "From an email"}${drafted ? ". A reply is ready to check and send." : ""}${e.unverified ? " Gmail couldn't verify who sent it, so check it's genuine." : ""}`, tag: `lead-${row.id}`, url: drafted ? "/" : "/?tab=leads" });
      console.log("inbox: new lead added from an enquiry email");
    }

    // supplier invoices from email: read, and queued on the Finances tab for you to check
    let supplierQueued = 0;
    const supplierMails = emails.supplier || [];
    if (supplierMails.length) {
      try {
        const r = await importSupplierMails(supabaseAdmin, supplierMails);
        if (r.handled.length) {
          supSeenList.push(...r.handled);
          await supabaseAdmin.from("expenses").upsert({ id: SUP_SEEN_ID, category: "System", description: JSON.stringify(supSeenList.slice(-300)), amount: "0", date: new Date().toISOString().slice(0, 10) });
        }
        supplierQueued = r.queued.length;
        for (const q of r.queued) alerts.push({ title: `Supplier invoice to check: ${q.supplier}`, body: `$${Number(q.total).toFixed(2)}. Open Finances and pick the job it was for.`, tag: `sup-${Math.round(q.total * 100)}`, url: "/?tab=finances" });
      } catch (e) {
        console.log("inbox: supplier invoices couldn't be imported —", String(e?.message || e).slice(0, 100));
      }
    }
    if (seenChanged) await supabaseAdmin.from("expenses").upsert({ id: SEEN_ID, category: "System", description: JSON.stringify(seenList.slice(-300)), amount: "0", date: new Date().toISOString().slice(0, 10) });
    if (canRemember) {
      await supabaseAdmin.from("settings").update({ inboxCursor: startedAt.toISOString() }).eq("id", settings.id);
    } else {
      await supabaseAdmin.from("expenses").upsert({ id: INBOX_CURSOR_ID, category: "System", description: startedAt.toISOString(), amount: "0", date: startedAt.toISOString().slice(0, 10) });
    }
    // the email log: newest 60 emails, each kept once (a later outcome for the same email replaces the earlier one)
    try {
      const { data: logRow } = await supabaseAdmin.from("expenses").select("description").eq("id", EMAIL_IN_ID).maybeSingle();
      let old = [];
      try { old = JSON.parse(logRow?.description || "[]") || []; } catch { old = []; }
      const byId = new Map(old.map((x) => [x.id, x]));
      for (const x of [...(emails.trail || []), ...traced.values()]) byId.set(x.id, x);
      const merged = [...byId.values()].sort((a, b) => String(b.r).localeCompare(String(a.r))).slice(0, 60);
      await supabaseAdmin.from("expenses").upsert({ id: EMAIL_IN_ID, category: "System", description: JSON.stringify(merged), amount: "0", date: startedAt.toISOString().slice(0, 10) });
    } catch (e) {
      console.log("inbox: couldn't write the email log —", String(e?.message || e).slice(0, 100));
    }
    // phone alerts (no-ops until the VAPID keys are set): the new ones straight away, then reminders for hipages leads nobody has replied to
    let alerted = 0;
    try {
      for (const a of alerts) alerted += (await sendPush(supabaseAdmin, a)).sent;
      await nudgeUnanswered(supabaseAdmin);
      await dailyTextsDigest(supabaseAdmin);
      await sundayLabourReminder(supabaseAdmin);
      await mondayBrief(supabaseAdmin);
      await nudgeNeedsReply(supabaseAdmin);
      await referralDueAlert(supabaseAdmin);
    } catch (e) {
      console.log("inbox: phone alerts failed —", String(e?.message || e).slice(0, 120));
    }
    // a moved job takes its unpaid deposit invoice with it
    try {
      const [q, i] = await Promise.all(["quotes", "invoices"].map((t) => supabaseAdmin.from(t).select("*")));
      for (const { id, items, dueDate } of q.error || i.error ? [] : depositUpdates(q.data, i.data)) await supabaseAdmin.from("invoices").update({ items, dueDate }).eq("id", id);
    } catch (e) { console.log("inbox: deposit dates not updated —", String(e?.message || e).slice(0, 100)); }
    // keep the calendar in step even when the hub isn't open (on the outside timer only; the open hub does its own)
    if (hasKey(req)) {
      try { await calendarRound(supabaseAdmin); } catch (e) { console.log("inbox: calendar sync failed —", String(e?.message || e).slice(0, 120)); }
    }
    const drafted = await runDraftQueue(supabaseAdmin, { files: new Map(emails.filter((e) => e.files?.length).map((e) => [e.messageId, e.files])), fetchFiles: fetchFilesFor, timeLeft: 112000 - (Date.now() - startedAt.getTime()) });
    lastRun = Date.now();
    return NextResponse.json({ configured: true, drafted: drafted?.created || [], alerted, supplierQueued, checked: emails.length, created: created.length, updated: updated.length, names: created, changes: updated, alreadyHave, unreadable, remembers: canRemember });
  } catch (e) {
    lastRun = Date.now();
    const msg = String(e?.message || e);
    console.log(`inbox: check failed — ${msg.slice(0, 200)}`);
    const auth = /auth|invalid credentials|login/i.test(msg);
    return NextResponse.json({ configured: true, error: auth ? "Gmail wouldn't let the hub read the inbox (check the app password, and that IMAP is on in Gmail settings)." : `Couldn't check the inbox: ${msg.slice(0, 160)}` });
  } finally {
    running = false;
  }
}
