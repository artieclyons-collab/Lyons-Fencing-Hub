// Sends a first reply to an email enquiry, only after you press Send on the Board (lib/replyQueue.js).
// Narrow on purpose: it only sends where a waiting draft exists, only to the email saved on that lead (never one from the request), only from
// the app's own pages, and the draft is removed once it has gone, so it can't be sent twice.
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { getMailer, sendEmail, isEmail } from "@/lib/email";
import { replyId, parseReply } from "@/lib/replyQueue";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const sameOrigin = (req) => {
  const origin = req.headers.get("origin");
  if (origin) { try { return new URL(origin).host === req.headers.get("host"); } catch { return false; } }
  return req.headers.get("sec-fetch-site") === "same-origin";
};

export async function POST(req) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  if (!supabaseAdmin) return NextResponse.json({ error: "Database not configured" }, { status: 501 });
  const { leadId, subject, body } = await req.json().catch(() => ({}));
  const id = String(leadId || "");
  const { data: row } = await supabaseAdmin.from("expenses").select("*").eq("id", replyId(id)).maybeSingle();
  const draft = parseReply(row);
  if (!draft || draft.leadId !== id) return NextResponse.json({ error: "That reply isn't waiting any more." }, { status: 404 });
  const { data: lead } = await supabaseAdmin.from("leads").select("id,name,email,status").eq("id", id).maybeSingle();
  if (!lead || !isEmail(lead.email)) return NextResponse.json({ error: "There's no email address on that lead." }, { status: 422 });
  const mailer = getMailer();
  if (!mailer) return NextResponse.json({ error: "Email isn't set up on the hub." }, { status: 501 });

  const s = String(subject ?? draft.subject).replace(/[\r\n]+/g, " ").trim().slice(0, 200) || draft.subject;
  const text = String(body ?? draft.body).trim().slice(0, 4000);
  if (!text) return NextResponse.json({ error: "The message is empty." }, { status: 400 });
  try {
    await sendEmail({ mailer, to: lead.email.trim(), subject: s, text, inReplyTo: draft.inReplyTo });
  } catch (e) {
    console.error("reply send failed", e.message);
    return NextResponse.json({ error: `Couldn't send: ${e.message}` }, { status: 502 });
  }
  await supabaseAdmin.from("expenses").delete().eq("id", replyId(id));
  if (lead.status === "New") await supabaseAdmin.from("leads").update({ status: "Contacted" }).eq("id", id);
  return NextResponse.json({ ok: true, to: lead.email, test: !!mailer.test });
}
