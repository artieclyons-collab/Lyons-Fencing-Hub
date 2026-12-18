import { NextResponse } from "next/server";
import { findBoundaries } from "@/lib/boundaries";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req) {
  try {
    const { address } = await req.json();
    const a = String(address || "").trim().slice(0, 200);
    if (!a) return NextResponse.json({ ok: false, error: "Add the address first." });
    return NextResponse.json(await findBoundaries(a));
  } catch (e) {
    console.log("boundaries failed —", String(e?.message || e).slice(0, 160));
    return NextResponse.json({ ok: false, error: "The government map service didn't answer just now. Try again in a minute." });
  }
}
