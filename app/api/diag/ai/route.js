import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabaseAdmin";
import { classifyAlternative } from "@/lib/variantDraft";
import { classifyTriage } from "@/lib/triage";
import { briefFacts, phrase } from "@/lib/brief";
import { cleanNotes } from "@/lib/cleanNotes";
import { judgeEnquiry, decideEnquiry } from "@/lib/enquiryAi";
import { detectEnquiry } from "@/lib/enquiry";

// A check of the AI helpers on sample messages (and the Monday brief wording on your real data), without saving, sending or alerting anything.
// Behind the hub password / x-api-key like everything else. Used to confirm the AI behaves after a change.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const cand = [
  { docNumber: "LFS499", items: [{ unit: "m", qty: 26, desc: "Supply and installation of butted paling timber fence at 1.8 metres high", tpl: "Butted paling timber fence installation 1.8m" }, { unit: "m", qty: 26, desc: "Removal and disposal of existing timber fence.", tpl: "Timber fence removal" }], status: "Sent", date: "2026-10-24", jobType: "Timber fencing" },
  { docNumber: "LFS500", items: [{ unit: "m", qty: 36, desc: "Supply and installation of butted paling timber fence at 1.8 metres high", tpl: "Butted paling timber fence installation 1.8m" }], status: "Sent", date: "2026-10-24", jobType: "Timber fencing" },
];

export async function POST(req) {
  if (!process.env.ANTHROPIC_API_KEY) return NextResponse.json({ error: "no key" }, { status: 501 });
  // { text, channel? }: judge just that message (nothing is saved)
  const asked = await req.json().catch(() => null);
  if (asked?.text) {
    const rules = !!detectEnquiry(asked.text).isEnquiry;
    const ai = await judgeEnquiry({ channel: asked.channel === "email" ? "email" : "text", from: "0400000000", text: asked.text });
    return NextResponse.json({ rules, ai, decision: decideEnquiry(rules, ai) });
  }
  const out = {};
  const triage = [
    "Hi Artie, I've just transferred the deposit now, should be there shortly",
    "Hey, any chance you could start a week earlier than planned?",
    "The panel next to the gate is already leaning after the storm, can you come and look",
    "Thanks heaps, the quote looks great, we'll go ahead",
    "What colour are the palings?",
    "In the timber quote there are two gate options - timber pedestrian gate ($975) or capped paling timber gate ($475), is this correct? We mentioned cash, what would be the cost for a capped paling timber gate?",
    "Whatever is easiest for you. I can't do tomorrow but can I do any other day this week, I just need a bit of notice.",
    "Wonderful, thank you.",
  ];
  out.triage = await Promise.all(triage.map(async (t) => ({ text: t.slice(0, 60), result: await classifyTriage({ text: t, context: "Lead status: Quoted\nQuote LFS499: Accepted, starts 2026-11-23\nUnpaid invoice LFS494: $437" }) })));
  const alt = [
    "my neighbour would actually prefer Colorbond instead of timber for the 26m side, could you quote that?",
    "Thanks for the quote, can you do Thursday for the start?",
    "Could you also give us a price for aluminium slat on the front?",
  ];
  out.alternative = await Promise.all(alt.map(async (t) => ({ text: t.slice(0, 60), result: await classifyAlternative({ text: t, candidates: cand }) })));
  // is it a lead? (the rules, then Claude's second opinion): real requests in different words, and promotions that mention fencing
  const samples = [
    ["text", "Hi mate, can you give me a price on putting a new fence along my back boundary? Reedy Creek"],
    ["text", "hey do you guys do gates? ours is falling apart"],
    ["text", "Hi, my neighbour recommended you. We need someone to come and look at our side fence, its leaning over after the storm"],
    ["text", "Hi Artie, we help fencing businesses like yours get 20+ qualified leads a month with Google Ads. Do you have 10 mins this week?"],
    ["text", "Hi there I noticed your website could rank higher for fencing Gold Coast, we offer SEO packages from $199"],
    ["text", "Reacted 🙏 to “Hey mate, sorry I fell sick on the weekend”"],
    ["text", "Thanks mate see you Saturday for the footy"],
    ["email", "Good morning, could you please quote to repair the leaning timber fence at 20 Paddington Drive, Nerang (about 20m)? Kind regards, Jordan Beale | Property Manager, TOL Property Services | M 0412 345 678 | O 1300 136 036"],
    ["text", "Hey mate 4 posts on our fence have gone at 37 Grasslands Crescent Reedy Creek, can you fix them? thanks geoff stott"],
    ["text", "can someone come and price up my back yard? the dogs keep getting out"],
    ["text", "Hi are you able to come take a look at our boundary next week? Need it sorted before the pool guys come"],
    ["text", "Hi, I am a labourer with 3 years experience, looking for work with a fencing crew"],
    ["email", "Quote request - back fence Mudgeeraba: Hello, we are looking to replace about 18m of old paling fence with Colorbond. Could you please send through a quote? Regards, Sam"],
    ["email", "Grow your fencing business: Our agency generates fencing leads for contractors. Reply to book a free audit."],
  ];
  out.enquiry = await Promise.all(samples.map(async ([channel, text]) => {
    const rules = !!detectEnquiry(text).isEnquiry;
    const ai = await judgeEnquiry({ channel, from: channel === "email" ? "someone@example.com" : "0400000000", subject: "", text });
    return { text: text.slice(0, 70), rules, ai, decision: decideEnquiry(rules, ai) };
  }));
  out.cleanNotes = await cleanNotes("twenty six metres of colorbond two metres high take out the old fence one gate and theres a tree at the end that needs to go, back boundary, monument colour");
  if (supabaseAdmin) {
    const [{ data: leads }, { data: quotes }, { data: invoices }] = await Promise.all([supabaseAdmin.from("leads").select("*"), supabaseAdmin.from("quotes").select("*"), supabaseAdmin.from("invoices").select("*")]);
    const lines = briefFacts({ leads: leads || [], quotes: quotes || [], invoices: invoices || [], todayIso: new Date().toISOString().slice(0, 10) });
    out.briefFacts = lines;
    out.briefText = await phrase(lines);
  }
  return NextResponse.json(out);
}
