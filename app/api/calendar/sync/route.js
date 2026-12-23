// Two-way sync between the hub and a Google Calendar (which the iPhone Calendar app syncs with, both ways).
//   GET  -> is it set up? (add ?check=1 to also test the connection)
//   POST -> run one sync round: push hub changes to Google, bring phone changes back into the hub.
// Safe to call as often as you like (it only does what's different), so the hub calls it while open.
// Needs GOOGLE_SERVICE_ACCOUNT_JSON and GOOGLE_CALENDAR_ID (see the README).
import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { calendarClient, calendarRound } from "@/lib/calendarRound";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { headers: { "Cache-Control": "no-store" } };

// Says which piece is missing, without ever showing a value.
function whyNot() {
  const raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) return "GOOGLE_SERVICE_ACCOUNT_JSON isn't set on this deployment";
  if (!process.env.GOOGLE_CALENDAR_ID) return "GOOGLE_CALENDAR_ID isn't set on this deployment";
  try {
    const j = JSON.parse(raw);
    if (!j.client_email) return "the key has no client_email";
    if (!j.private_key) return "the key has no private_key";
  } catch {
    return `GOOGLE_SERVICE_ACCOUNT_JSON isn't valid JSON (starts with ${JSON.stringify(String(raw).slice(0, 1))}, ${String(raw).length} characters)`;
  }
  return "unknown";
}

export async function GET(req) {
  const c = calendarClient();
  if (!c) return NextResponse.json({ configured: false, why: whyNot() }, NO_STORE);
  const out = { configured: true, serviceAccount: c.credentials.client_email };
  if (new URL(req.url).searchParams.get("check")) {
    try {
      Object.assign(out, { connected: true, ...(await c.google.check()) });
    } catch (e) {
      Object.assign(out, { connected: false, error: e.message });
    }
  }
  return NextResponse.json(out, NO_STORE);
}

export async function POST() {
  if (!calendarClient()) return NextResponse.json({ configured: false }, NO_STORE);
  if (!supabaseAdmin) return NextResponse.json({ error: "Database not configured" }, { status: 501 });
  try {
    return NextResponse.json({ configured: true, ...(await calendarRound(supabaseAdmin)) }, NO_STORE);
  } catch (e) {
    return NextResponse.json({ configured: true, error: e.message }, { status: 500 });
  }
}
