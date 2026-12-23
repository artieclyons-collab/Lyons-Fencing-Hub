import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { TABLE_COLUMNS, sanitizeRow } from "@/lib/tableSchema";
import { freeNumbers } from "@/lib/docNumbers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_TABLES = new Set(Object.keys(TABLE_COLUMNS));
// Data changes constantly (and from several devices), so an old copy is never reused: the browser must ask first, and the answer is a
// tiny "304 not modified" when nothing has changed (the ETag is a fingerprint of the rows). That keeps the once-a-few-minutes refresh from
// downloading the whole hub every time, which is what used up Vercel's free data allowance.
const NO_STORE = { headers: { "Cache-Control": "no-store" } };
function revalidated(req, rows) {
  const body = JSON.stringify({ rows });
  const etag = `"${crypto.createHash("sha1").update(body).digest("hex").slice(0, 20)}"`;
  const headers = { "Cache-Control": "private, no-cache", ETag: etag };
  if (req.headers.get("if-none-match") === etag) return new Response(null, { status: 304, headers });
  return new Response(body, { status: 200, headers: { ...headers, "Content-Type": "application/json" } });
}

export async function GET(req, { params }) {
  const { table } = await params;
  if (!ALLOWED_TABLES.has(table)) return NextResponse.json({ error: "Unknown table" }, { status: 404 });
  if (!supabaseAdmin) return NextResponse.json({ error: "Database not configured" }, { status: 501 });

  if (table === "settings") {
    const { data, error } = await supabaseAdmin.from("settings").select("*").limit(1);
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return revalidated(req, data || []);
  }

  const { data, error } = await supabaseAdmin.from(table).select("*").order("inserted_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return revalidated(req, data || []);
}

export async function PUT(req, { params }) {
  const { table } = await params;
  if (!ALLOWED_TABLES.has(table)) return NextResponse.json({ error: "Unknown table" }, { status: 404 });
  if (!supabaseAdmin) return NextResponse.json({ error: "Database not configured" }, { status: 501 });

  const body = await req.json().catch(() => ({}));
  const rawRows = Array.isArray(body.rows) ? body.rows : body.rows ? [body.rows] : [];
  const clean = rawRows.filter(Boolean).map((r) => sanitizeRow(table, r));
  if (clean.length === 0) return NextResponse.json({ error: "No rows to upsert" }, { status: 400 });

  // If the app knows about a column the database doesn't have yet (code deployed before its SQL migration was
  // run), save everything else rather than failing the whole save, and tell the app which columns were skipped.
  let rows = clean;
  let renumbered = {};
  // two documents must never share a number (a screen left open can offer one that has since been used)
  if (table === "quotes" || table === "invoices") {
    const [q, i] = await Promise.all([supabaseAdmin.from("quotes").select("id,docNumber"), supabaseAdmin.from("invoices").select("id,docNumber")]);
    if (!q.error && !i.error) {
      const existing = new Set((table === "quotes" ? q.data : i.data).map((r) => r.id));
      const free = freeNumbers(clean, existing, [...q.data, ...i.data]);
      rows = free.rows;
      renumbered = free.renumbered;
      if (free.next) await supabaseAdmin.from("settings").update({ nextDocNumber: String(free.next) }).eq("id", "1");
    }
  }
  const skipped = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    const { error } = await supabaseAdmin.from(table).upsert(rows);
    if (!error) break;
    const missing = /Could not find the '([^']+)' column/.exec(error.message || "")?.[1];
    if (!missing || !TABLE_COLUMNS[table].includes(missing) || skipped.includes(missing)) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    skipped.push(missing);
    rows = rows.map((r) => { const { [missing]: _drop, ...rest } = r; return rest; });
  }
  return NextResponse.json({ ok: true, ...(skipped.length ? { skippedColumns: skipped } : {}), ...(Object.keys(renumbered).length ? { renumbered } : {}) });
}

export async function DELETE(req, { params }) {
  const { table } = await params;
  if (!ALLOWED_TABLES.has(table)) return NextResponse.json({ error: "Unknown table" }, { status: 404 });
  if (!supabaseAdmin) return NextResponse.json({ error: "Database not configured" }, { status: 501 });

  const body = await req.json().catch(() => ({}));
  const ids = Array.isArray(body.ids) ? body.ids : [];
  if (ids.length === 0) return NextResponse.json({ error: "No ids to delete" }, { status: 400 });

  const { error } = await supabaseAdmin.from(table).delete().in("id", ids);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
