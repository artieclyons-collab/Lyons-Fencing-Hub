// The wording check on a drafted quote: the rules in siteNotes.js build the lines from the templates, then this reads the SAME notes and the draft
// lines together, and (a) works the details the template didn't cover into each line's description, (b) fixes a line that doesn't match what the notes
// describe, (c) adds a line for work the notes clearly ask for that no line covers (with a guessed price, marked), and (d) flags anything unsure.
// It never changes a length or count, never removes a line, and keeps the template's rate on lines that already have one. Server only.
import Anthropic from "@anthropic-ai/sdk";
import { parseJson } from "./replyDrafts";

export const REFINE_SYSTEM = `You check a drafted fencing quote against the contractor's site notes. He is Artie, Lyons Fencing & Services (Gold Coast / Tweed). A rules engine already built draft lines from his templates; you make the wording say what the notes say.
Quote wording style (copy it exactly): formal, third person, Australian spelling, future tense ("will be"), no prices, no "I". Examples:
- "Supply and installation of Colorbond fence at 1.8 metres high with 1800mm Colorbond sheets and 600mm deep concrete footings."
- "Supply and installation of butted paling timber fence at 1.8 metres high with 600mm deep concrete footings. Hardwood fence posts spaced approximately 2.4 metres apart with treated pine fence rails and 75mm batten screws screwed into the post."
- "Digging back and removal of soil along the base of the existing Colorbond fence to allow the treated pine timber sleepers to be replaced."
What to do:
1. For each draft line, check the notes for anything that changes WHAT is built or HOW (sizes, heights, sleeper sizes, materials, cut-down sheets, extra digging or clearing, concrete or footing details, attaching to a house or wall, colours, which side, an extra step the notes describe). If the line's wording leaves it out or contradicts it, give the line's full new description: keep the template's sentences that are still true, change what is wrong, add a sentence for what was missed. Do not rewrite lines that already say everything.
2. If the notes describe definite work that no draft line covers, add a line ("adds"): desc in the same style, qty, unit ("m", "post", "job"), and a best-guess rate in dollars ex GST, using the draft lines' rates as a guide for similar work (a flat labour-and-materials guess is fine; he will change it). Give a short "rateWhy".
3. Anything uncertain, conditional or optional in the notes ("potentially", "maybe", "might", "option", "if needed", "see how it goes") is NOT work to quote: put it in "flags" as a short plain sentence for him, e.g. "You said you may have to dig back dirt: not quoted."
4. Internal notes for him (dogs, gate codes, phone, access, the client's story, prices he wrote) never go in a description. A price he wrote beside a line is already applied: do not change it.
Heights and sleeper sizes come from the line's description and the notes, never from a template name: never turn a 2.1 metre job into 2 metres, and keep how a sleeper is made up (e.g. a 200mm sleeper plus half a sleeper).
Hard rules: never change a quantity, length, count or unit of an existing line. Never remove a line. Never invent a measurement or a detail that is not in the notes. Never put a price or "$" in a description. Only edit a line's rate if it is 0 (then give your best guess in "rate" and say why in "why"); lines that already have a rate keep it. If nothing needs changing, return empty arrays: that is a good answer.
Return ONLY raw JSON, no markdown:
{"edits":[{"id":"line id","desc":"the full new description","rate":null or a number (only for rate-0 lines),"why":"short plain reason, e.g. 'added the 300mm sleeper'"}],"adds":[{"desc":"","qty":1,"unit":"job","rate":0,"why":"","rateWhy":""}],"flags":["short sentences"]}`;

const UNITS = new Set(["m", "post", "job", "each", "hr"]);
const clean = (s, max) => String(s || "").replace(/\s+/g, " ").replace(/\$/g, "").trim().slice(0, max);

// items: [{ id, desc, qty, unit, rate, tpl }]; notes: the lead's job notes; title: which quote of several this is.
export async function refineQuote({ notes, title, jobType, items }) {
  const client = new Anthropic();
  const lines = (items || []).map((it) => ({ id: it.id, tpl: String(it.tpl || "").replace(/(w\/ sleeper) 2m$/, "$1"), qty: it.qty, unit: it.unit, rate: it.rate, desc: it.desc }));
  const user = `Site notes (all of the job's notes, which may cover several quotes):\n${String(notes || "").slice(0, 3000)}\n\nThis quote${title ? ` is "${title}"` : ""} (job type: ${jobType || "?"}). Its draft lines:\n${JSON.stringify(lines)}`;
  const resp = await client.messages.create({ model: "claude-sonnet-4-6", max_tokens: 1800, system: REFINE_SYSTEM, messages: [{ role: "user", content: user }] });
  const out = parseJson((resp.content || []).filter((x) => x.type === "text").map((x) => x.text).join(" "));
  const byId = new Map(lines.map((l) => [l.id, l]));
  const edits = [];
  for (const e of Array.isArray(out.edits) ? out.edits : []) {
    const was = byId.get(e?.id);
    const desc = clean(e?.desc, 1200);
    if (!was || !desc || desc === clean(was.desc, 1200)) continue;
    const rate = Number(e.rate);
    edits.push({ id: was.id, desc, rate: !Number(was.rate) && rate > 0 && rate < 5000 ? Math.round(rate * 100) / 100 : null, why: clean(e.why, 140) });
  }
  const adds = [];
  for (const a of (Array.isArray(out.adds) ? out.adds : []).slice(0, 4)) {
    const desc = clean(a?.desc, 1200);
    const qty = Number(a?.qty);
    const rate = Number(a?.rate);
    if (!desc || !(qty > 0) || !(rate >= 0) || rate > 5000) continue;
    adds.push({ desc, qty, unit: UNITS.has(a.unit) ? a.unit : "job", rate: Math.round(rate * 100) / 100, why: clean(a.why, 140), rateWhy: clean(a.rateWhy, 140) });
  }
  const flags = (Array.isArray(out.flags) ? out.flags : []).map((f) => clean(f, 200)).filter(Boolean).slice(0, 6);
  return { edits, adds, flags };
}
