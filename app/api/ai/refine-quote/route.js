import { NextResponse } from "next/server";
import { refineQuote } from "@/lib/refineQuote";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req) {
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: "Not set up: the Anthropic key is missing." }, { status: 501 });
  try {
    const { notes, title, jobType, items } = await req.json();
    if (!String(notes || "").trim() || !Array.isArray(items) || items.length === 0) return NextResponse.json({ edits: [], adds: [], flags: [] });
    return NextResponse.json(await refineQuote({ notes, title, jobType, items: items.slice(0, 20) }));
  } catch (e) {
    console.log("refine-quote failed —", String(e?.message || e).slice(0, 160));
    return NextResponse.json({ error: "Couldn't check the wording just now." }, { status: 500 });
  }
}
