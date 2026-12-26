// Turns the quick notes taken on site ("26m 1.8 colorbond raked", "remove old fence", "1 gate") into draft quote lines,
// using the same job templates and rates as the quote form. Pure text in, lines out — nothing is saved or sent.
//
// Write one job per line (or separate with + or ;). Several quotes for the same client go in the same notes, each in its own paragraph
// (a blank line between them, optionally with a heading line like "Left side"): see parseSiteJobs.
// Write one job per line (or separate with + or ;). Anything it doesn't recognise is simply ignored, so ordinary notes
// ("dog in yard, call before arriving") can sit alongside. It lists what it assumed so you can check before saving.
import { JOB_TEMPLATES } from "./constants";
import { upgradeLatch } from "./latch";
import { detectFacing } from "./palingSide";
import { postWording } from "./logic";
import { describeRemovals } from "./removalWording";

const NUMBER_WORDS = { a: 1, one: 1, single: 1, two: 2, double: 2, three: 3, four: 4, five: 5 };

const template = (label) => JOB_TEMPLATES.find((t) => t.label === label);
const line = (uid, t, qty) => ({ id: uid(), desc: t.desc, qty, rate: t.rate, unit: t.unit, tpl: t.label });

// Which fence template fits? -> { label, note } (note when we had to settle for the closest one)
export function pickFence({ style, height, raked, stepped, sleeper, lapped, slat90, future, goodNeighbour }) {
  if (style === "aluminium" && future) {
    const label = "Future Fence aluminium batten fence installation 1.8m";
    return Number(height) > 1.85 ? { label, note: "Future Fence panels come in 900, 1200, 1500 and 1800mm: I used the 1.8m template, so check the height." } : { label };
  }
  if (style === "aluminium") {
    const label = `Aluminium slat fence installation 1.8m (${slat90 ? 90 : 65}mm slats)`;
    return Number(height) > 1.85 ? { label, note: "Aluminium slat fencing only has a 1.8m template, so I used that — check the height, slat count and rate." } : { label };
  }
  let h = Number(height) || 1.8;
  let slp = !!sleeper;
  if (h >= 1.95 && h <= 2.05) slp = true; // a "2m" fence is 1.8m sheets/palings on a 200mm sleeper
  if (h < 1.95) h = 1.8;
  else if (h > 2.05) h = 2.1;
  const size = slp ? "w/ sleeper 2m" : h === 2.1 ? "2.1m" : "1.8m";
  if (style === "colorbond") {
    if (raked) {
      if (h === 2.1 && !slp) return { label: "Raked Colorbond fence installation 1.8m", note: "There's no 2.1m raked Colorbond template, so I used the 1.8m raked one — check the height and rate." };
      return { label: slp ? "Raked Colorbond fence installation w/ sleeper 2m" : "Raked Colorbond fence installation 1.8m" };
    }
    if (stepped) {
      if (h === 2.1 && !slp) return { label: "Stepped Colorbond fence installation 1.8m", note: "There's no 2.1m stepped Colorbond template, so I used the 1.8m stepped one — check the height and rate." };
      return { label: slp ? "Stepped Colorbond fence installation w/ sleeper 2m" : "Stepped Colorbond fence installation 1.8m" };
    }
    return { label: `Colorbond fence installation ${size}` };
  }
  if (goodNeighbour) return { label: `Good neighbour timber fence installation ${size}` };
  return { label: lapped ? `Lapped & capped timber fence installation ${size}` : `Butted paling timber fence installation ${size}` };
}

// A sleeper that isn't the standard 200mm under a 2m fence ("1.8 Colorbond inc 300mm timber sleeper underneath, 1.8m sheets cut down to 1.5m"):
// the templates only know 200mm + 1800mm = 2m, so the wording is rewritten from what the notes say: the sleeper size, the total height and the
// sheet (or paling) height that's left. -> { desc, sheet, sleeperMm, cutFrom } or null when it's the standard job.
export const SLEEPER_300 = " (one 200mm sleeper and a second 200mm sleeper cut in half lengthways, screwed together)";
export function sleeperFit(t, s, height, explicit = false) {
  if (!t || !/w\/ sleeper 2m$/.test(t.label)) return null;
  const sm = /(\d{3})\s*mm\s*(?:treated\s*)?(?:pine\s*)?(?:timber\s*)?sleepers?/.exec(s) || /sleepers?\s*(?:of\s*|is\s*|are\s*|@\s*)?(\d{3})\s*mm/.exec(s);
  const sleeperMm = sm ? Number(sm[1]) : 200;
  const total = Number(height) || 1.8;
  if (sleeperMm === 200 && total >= 1.95) return null; // the standard 2m job
  // "@1.8 with sleeper": the height written is the total, so the sheets are cut down to suit (no sleeper size needed)
  const totalSaid = explicit && total >= 1.75 && total <= 1.85 && /@\s*1\.8/.test(s) && !/1\.8\s*m?\s*(?:colou?rbond\s*)?(?:sheets?|palings?)/.test(s);
  if (!sm && !totalSaid) return null; // no sleeper size in the notes: the standard sleeper job
  const sheet = Math.round(total * 1000 - sleeperMm);
  if (sheet < 600 || sheet > 2400) return null;
  const cut = /(\d(?:\.\d+)?)\s*m?\s*(?:colou?rbond\s*)?(?:sheets?|palings?)\s*(?:are\s*|being\s*)?cut\s*(?:down\s*)?(?:to|by)\s*(\d(?:\.\d+)?)\s*m\b/.exec(s);
  const cutFrom = cut && Math.round(Number(cut[2]) * 1000) === sheet ? Math.round(Number(cut[1]) * 1000) : totalSaid && !sm ? 1800 : 0;
  const H = String(Math.round(total * 100) / 100);
  let d = t.desc
    .replace(/at 2 metres high/, `at ${H} metres high`)
    .replace(/bringing the total height to 2 metres high/, `bringing the total height to ${H} metres high`)
    .replace(/\d+mm treated pine timber sleepers/, `${sleeperMm}mm treated pine timber sleepers${sleeperMm === 300 ? SLEEPER_300 : ""}`)
    .replace(/with 1\.8 metre fence palings/, `with ${(sheet / 1000).toFixed(1)} metre fence palings`);
  if (/Colorbond sheets/.test(d)) d = d.replace(/with 1800mm Colorbond sheets/, `with ${sheet}mm Colorbond sheets${cutFrom ? ` (cut down from ${cutFrom}mm sheets)` : ""}`);
  if (d === t.desc) return null;
  return { desc: d, sheet, sleeperMm, cutFrom };
}

const LAPPED_REMOVAL_RATE = 35; // a metre, for pulling down a double lapped and capped paling fence
const NUM = /(\d+(?:\.\d+)?)\s*(mm|m|mtrs?|metres?|meters?|lm)?(?!\d|\.\d)/gi;

// "$250 each", "$250 per post", "$185/m" -> { amount: 250, total: false }; "$1500 total" / "$1500 for the lot" -> { amount: 1500, total: true }. ex GST, like every rate on a quote.
const PRICE = /\$\s?(\d[\d,]*(?:\.\d+)?)\s*(total|all\s*up|in\s*total|for\s+the\s+(?:lot|job|two|three|both))?/i;
export function priceIn(text) {
  const m = PRICE.exec(String(text || ""));
  const amount = m ? Number(m[1].replace(/,/g, "")) : NaN;
  return Number.isFinite(amount) && amount > 0 ? { amount, total: !!m[2] } : null;
}
// the rate for a line of `qty` when the notes gave a price (a total is spread over the quantity)
const pricedLine = (it, p) => (p ? { ...it, rate: priced(p, it.qty, it.rate) } : it);
// the price and the words that go with it ("$250 each", "$185/m", "$500 total"), which are taken out before lengths and counts are read
const PRICE_WORDS = /\$\s?\d[\d,]*(?:\.\d+)?(?:\s*(?:total|all\s*up|in\s*total|for\s+the\s+(?:lot|job|two|three|both)|each|ea\b|\/\s*[a-z]+|per\s+[a-z]+|a\s+(?:metre|meter|post|gate|panel)))?/gi;
// -> { which: "last", unit: "panel", size: 2100 | null } when only one panel / bay / section is raked, else null
const RAKE_PART = [
  /\b(?:except|but|apart\s+from|besides|excluding)\b[^.]*?\brak(?:e|ed|ing)\b[^.]*?\b(last|first|end|final|corner)\s+(panel|bay|section)\b/i,
  /\b(last|first|end|final|corner)\s+(panel|bay|section)\b[^.]*?\brak(?:e|ed|ing)\b/i,
  /\brak(?:e|ed|ing)\s+(?:the\s+)?(last|first|end|final|corner)\s+(panel|bay|section)\b/i,
];
export function rakedPartOf(text) {
  const t = String(text || "");
  for (const re of RAKE_PART) {
    const m = re.exec(t);
    if (!m) continue;
    const size = /(\d{4})\s*mm\s*(?:colou?rbond\s+)?(?:sheet|panel)/i.exec(t);
    return { which: m[1].toLowerCase(), unit: m[2].toLowerCase(), size: size ? Number(size[1]) : null };
  }
  return null;
}
// which fence the metal posts are holding up: the line's own words first, then the rest of the paragraph, then the lead
function metalPostLabel(s, text, hintStyle) {
  const says = (t) => (/colou?rbond/i.test(t) ? "colorbond" : /\b(?:timber|paling|pine|hardwood)\b/i.test(t) ? "timber" : "");
  const style = says(s) || says(String(text || "")) || hintStyle;
  return style === "timber" ? "Metal fence post (timber fence repair)" : "Metal fence post (repair)";
}
const priced = (p, qty, fallback) => (!p ? fallback : p.total ? Math.round((p.amount / Math.max(1, Number(qty) || 1)) * 100) / 100 : p.amount);

// Pulls the lengths, heights and counts out of one chunk of text.
function readNumbers(s) {
  const lengths = [];
  const heights = [];
  const atHeight = []; // parallel to heights: written "@1.8" (a height for sure)
  const heightUnit = []; // parallel to heights: written with "m" after it
  let withUnit = false;
  let m;
  NUM.lastIndex = 0;
  while ((m = NUM.exec(s))) {
    let v = Number(m[1]);
    const unit = (m[2] || "").toLowerCase();
    const after = s.slice(m.index + m[0].length, m.index + m[0].length + 32);
    const before = s.slice(Math.max(0, m.index - 6), m.index);
    // "2 gates", "3 posts", "x2": a count, not a measurement. A time ("3:30", "4pm") isn't one either.
    // ("20m palings facing the neighbour" is a length followed by a note about the palings, so a length with a unit before "palings" stays)
    if (/^\s*(?:x\s*)?(?:pedestrian |timber |colou?rbond |single )?(?:gates?|posts?|sheets?|rails?|palings?|panels?)\b/i.test(after) && !(unit && /^\s*(?:timber\s+)?palings?\b/i.test(after)) && !(unit && /^\s*gate\s+returns?\b(?!\s+post)/i.test(after))) continue;
    // "4 new post repair", "2 leaning posts", "3 rotten hardwood posts": still a count, with a word or two between it and the post
    if (!unit && /^\s*(?:x\s*)?(?:(?:new|replacement|extra|more|additional|another|damaged|leaning|broken|rotten|rotted|rusted|rusty|old|existing|hardwood|timber|steel|metal|colou?rbond)\s+){1,2}(?:gates?|posts?|poles?|sheets?|rails?|palings?|panels?)\b/i.test(after)) continue;
    if (/[:.]$/.test(before) && !unit) continue;
    if (!unit && /\b(?:units?|lots?|villas?|townhouses?|number|no\.?|#)\s*(?:\d+\s*(?:&|and|-|\/|,)\s*)*$/i.test(s.slice(0, m.index))) continue;
    if (/^\s*(?:am|pm)\b/i.test(after)) continue;
    // times ("3:30"), dates ("22 Oct", "23rd") and phone numbers are not measurements
    if (!unit && /^(?::\d|\s*(?:st|nd|rd|th)\b|\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/i.test(after)) continue;
    if (v >= 100000) continue;
    if (unit === "mm") { if (v >= 1200 && v <= 2400 && !/^\s*(?:colou?rbond\s+)?(?:sheets?|panels?)\b/i.test(after)) heights.push(v / 1000); continue; }
    if (unit && !/@\s*$/.test(before) && v <= 500 && /^\s*(?:(?:gate|fence)\s+)?returns?\b(?!\s+post)/i.test(after)) { lengths.push(v); withUnit = true; }
    else if (v >= 1.2 && v <= 2.4) { heights.push(v); atHeight.push(/@\s*$/.test(before)); heightUnit.push(!!unit); }
    else if ((v >= 3 || (unit && v > 2.4 && !/^\s*(?:high|height|tall)\b/i.test(after))) && v <= 500) { lengths.push(v); if (unit) withUnit = true; }
  }
  // "1.8m Colorbond 1.5m": two numbers that both look like heights are a height and a short length (a return, a infill).
  // ("1.6m return Inc gate @1.8": the number after @ is the height, so the other one is the length)
  if (!lengths.length && heights.length >= 2) {
    const other = atHeight.some(Boolean) ? atHeight.findIndex((x) => !x) : -1;
    if (other >= 0) { if (heightUnit[other]) withUnit = true; lengths.push(heights[other]); heights.splice(other, 1); } else { if (heightUnit[heights.length - 1]) withUnit = true; lengths.push(heights.pop()); }
  }
  return { lengths, heights, withUnit };
}

// How many of something ("2 gates", "two posts"). Measurements are blanked out first, so the 8 in "1.8" or the 26 in "26m" is never taken as a count.
const countBefore = (text, re) => {
  const s = text.replace(/\d+(?:\.\d+)?\s*(?:mm|m|mtrs?|metres?|meters?|lm)\b/gi, " ").replace(/\d+\.\d+/g, " ");
  const m = new RegExp(`(?:(\\d+)|\\b(${Object.keys(NUMBER_WORDS).join("|")})\\b)\\s*(?:x\\s*)?(?:[a-z]+\\s+){0,2}?${re.source}`, "i").exec(s);
  if (m) return m[1] ? Number(m[1]) : NUMBER_WORDS[m[2].toLowerCase()];
  return re.test(s) ? 1 : 0;
};

const explicitCount = (text, re) => {
  const s = text.replace(/\d+(?:\.\d+)?\s*(?:mm|m|mtrs?|metres?|meters?|lm)\b/gi, " ").replace(/\d+\.\d+/g, " ");
  const m = new RegExp(`(?:(\\d+)|\\b(${Object.keys(NUMBER_WORDS).join("|")})\\b)\\s*(?:x\\s*)?(?:[a-z]+\\s+){0,2}?${re.source}`, "i").exec(s);
  return m ? (m[1] ? Number(m[1]) : NUMBER_WORDS[m[2].toLowerCase()]) : 0;
};

// A line that gives only a length ("23.5m raked") followed by a line that gives only the fence ("Colorbond w sleeper 2m") is one job.
const STYLE_WORD = /colou?rbond|steel|timber|alumin|slat|paling|butted|lapped/;
function mergeSplitJobs(chunks) {
  const out = [];
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    const n = chunks[i + 1];
    if (n) {
      const a = c.toLowerCase();
      const b = n.toLowerCase();
      const lengthOnly = readNumbers(a).lengths.length > 0 && !STYLE_WORD.test(a) && !/gate|remov|\bposts?\b/.test(a);
      const fenceOnly = STYLE_WORD.test(b) && readNumbers(b).lengths.length === 0;
      if (lengthOnly && fenceOnly) { out.push(`${c} ${n}`); i++; continue; }
    }
    out.push(c);
  }
  return out;
}

// text: the notes. hint: { jobType } from the lead, used when the notes don't say what the fence is made of.
// uid: makes ids for the lines. -> { items, jobLength, fenceHeight, jobType, summary[], assumptions[], needsPrice[] }
// A client's own sentences ("replace the current 1.2-meter-high wire fence with a 2-meter-high timber fence ... approximately 25 meters") aren't site
// notes: write the hyphenated heights the way notes do, and treat "replace the current <old fence> with" as "remove the old fence, then the new one".
export function normaliseProse(text) {
  let t = String(text || "")
    // a sentence wrapped onto the next line ("to the right-hand\nside boundary") is one line again
    .replace(/^(.{55,}[a-z,\-])[ \t]*\n(?=[a-z])/gm, "$1 ")
    // "about five meter fence"
    .replace(/\b(three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)(?=[\s-]*(?:meters?|metres?)\b)/gi, (w) => String({ three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20 }[w.toLowerCase()]))
    // "both pine and or colourbond"
    .replace(/\b(?:treated\s+)?(?:pine|timber)\s+(?:and\s*\/\s*or|and\s+or|or)\s+(?=colou?rbond)/gi, "timber or ");
  // hipages' "Approximate length of fence: Less than 15 m" is only an estimate: a length the client actually wrote wins
  const noEstimate = t.replace(/^[ \t]*approximate length[^\n]*$/gim, "");
  if (noEstimate !== t && /\d\s*(?:m|mtrs?|metres?|meters?)\b/i.test(noEstimate)) t = noEstimate;
  // a client's sentences are one job even when the line breaks fall between them ("...complex.\nThe total length is 25 meters."): one chunk
  if (/\b(?:we are|we're|i am|i'm|looking to|would like to|could someone|we would|i would|can you|please)\b/i.test(t) && !/^\s*[\d@]/m.test(t)) t = t.replace(/\s*\n+\s*/g, " "); // (notes with a line that starts with a measurement are structured site notes: left alone)
  return t
    .replace(/(\d(?:\.\d+)?)\s*-\s*(?:meter|metre)s?\s*-\s*(high|tall)\b/gi, "$1 metre $2")
    .replace(/\breplac\w*\s+the\s+(?:current|existing|old)\s+([^\n]*?)\s+with\s+(?:a|an|the)?\s*/gi, (m, old) => (/\bwire\b/i.test(old) && !/chain/i.test(old) ? "remove old wire fence. " : "remove old fence. "))
    .replace(/\b(?:total\s+)?length\s+is\s+(?:approximately|approx\.?|about|around)\s+(\d)/gi, "$1");
}

// A heading like "Richard Benowa Colorbond boundary colour" says what every fence under it is made of, so it isn't repeated on each line.
// Only a short first line with a material and no numbers counts, with more lines under it. -> { material, rest }
export function headingMaterial(text) {
  const lines = String(text || "").split("\n");
  const i = lines.findIndex((l) => l.trim());
  const head = i < 0 ? "" : lines[i].trim();
  const rest = lines.slice(i + 1).join("\n");
  if (!head || head.length > 70 || /\d/.test(head) || !rest.trim() || /\b(?:remov\w*|replac\w*|old|existing|repair\w*|or)\b/i.test(head)) return { material: "", rest: text };
  const said = [/colou?rbond/i.test(head) && "colorbond", /alumin|\bslats?\b/i.test(head) && "aluminium", /timber|paling/i.test(head) && "timber"].filter(Boolean);
  return said.length === 1 ? { material: said[0], lapped: said[0] === "timber" && /lapp|capp/i.test(head), rest } : { material: "", rest: text };
}

// "2.2m gate and gate return" is one 2.2m section: a gate plus the short bit of fence beside it
const GATE_AND_RETURN = /(\d+(?:\.\d+)?\s*(?:m|mtrs?|metres?|meters?))\s+(?:(?:right|left|front|rear|back|side)(?:\s+hand)?\s+){0,2}(?:(?:inc\w*|with)\s+(?:the\s+|a\s+)?)?(?:pedestrian\s+)?gate(?:\s+replacement)?\s*(?:and|&|\+|with|plus|w\/|w(?=\s))\s*(?:a\s+)?(?:gate\s+)?returns?\b/gi;
// the same written with the length last: "left front gate and gate return 5m"
const GATE_RETURN_THEN_LENGTH = /\b(?:pedestrian\s+)?gate\s*(?:and|&|\+)\s*(?:a\s+)?(?:gate\s+)?returns?\s+(\d+(?:\.\d+)?\s*(?:m|mtrs?|metres?|meters?))(?![\w.])/gi;
const GATE_WIDTH = /(?<![\d.])(0\.[789]\d*|1(?:\.\d+)?)\s*m\s+(?:wide\s+)?(?:pedestrian\s+)?gate\b(?!\s*(?:and|&|\+)?\s*(?:gate\s+)?return)/;

const EXTRA_RETURN = /\s*(?:&|\band\b|\+|\bplus\b)\s*(?:(\d)\s*x\s*)?(\d(?:\.\d+)?)\s*m\s*(?:fence\s+)?returns?\b/gi;
const RAIL_POST = "Colorbond post with rail cut down";
const CUT_RAIL = /\bcut(?:ting)?\s+(?:down\s+)?(?:the\s+)?rails?\b|\brails?\s+(?:to\s+be\s+)?cut\s+down\b/i;

// Under a Colorbond (or aluminium) heading, these words describe the OLD fence coming out, not the new one
const oldFenceWords = (s) => s
  .replace(/\([^)]*\)/g, " ")
  .replace(/\bdouble[\s-]*lapp\w*(?:\s*(?:&|and)\s*capp\w*)?|\bcapping\s+palings?/g, " ")
  .replace(/\b(?:remov\w*(?:\s+of)?|old|existing)\s+(?:(?:the|old|existing)\s+)*(?:(?:timber|paling|lapped|capped|butted)\s*(?:&|and)?\s*)+(?:fence)?/g, " removal ");

// ("down to the front fence" in brackets doesn't say which boundary this fence is on)
const sideOf = (chunk) => boundaryOf(String(chunk).replace(/\([^)]*\b(?:to|rak\w*)\b[^)]*\)/gi, " "));

// Extra things written beside a fence that belong in its wording
function siteDetails(s, style) {
  const out = [];
  const gap = /(\d{2,3})\s*mm\s+(?:above|off)\s+(?:the\s+)?ground/.exec(s);
  if (gap && style === "timber" && /paling/.test(s)) out.push(`The bottom of the palings will be cut off ${gap[1]}mm above ground level${/wildlife|animal/.test(s) ? " to allow wildlife through" : ""}.`);
  if (/bolt\w*\s+(?:on\s*to|onto|to|into|down\s+to)\s+(?:the\s+)?(?:existing\s+)?concrete/.test(s) && !/\bgate\b/.test(s)) out.push("The posts will be base plated and bolted onto the existing concrete.");
  return out;
}

// "Fencing replacement", "we need to replace about 5 meter fence": the whole fence, not some posts, sheets or a gate
function replacesFence(text) {
  const t = String(text || "").toLowerCase();
  if (/\b(?:no|without)\s+(?:\w+\s+){0,2}?removal\b|\bremoval\s+not\b/.test(t)) return false;
  const part = "(?:(?!post|sheet|panel|paling|rail|gate|sleeper|section|part|slat|picket)[\\w'-]+\\s+){0,5}?";
  return new RegExp(`\\breplac(?:e|ing)\\s+${part}fenc(?:e|ing)\\b(?!\\s+(?:post|sheet|panel|paling|rail|gate))|\\bfenc(?:e|ing)\\s+replacement\\b`).test(t);
}

// a driveway / double gate, as opposed to "double lapped" palings or a "1.1m wide" pedestrian gate
const WIDE_GATE = /\b(?:driveway|double)\s+(?:(?:colou?rbond|timber|slat|alumin\w*|sliding|swing)\s+){0,2}gates?\b|\bdouble\s+driveway\b|\bgates?\b[^.]{0,25}\b(?:double(?![\s-]*(?:lapp|capp))|driveway\b)|\b1720\b/;

// "a double gate" is ONE gate, so "double" doesn't count as two of them
const oneDouble = (t) => t.replace(/\bdouble\s+(?=(?:(?:driveway|colou?rbond|timber|slat|alumin\w*|sliding|swing)\s+){0,3}(?:gate\b|driveway\b))/g, "");

export function parseSiteNotes(text, hint = {}, uid = () => Math.random().toString(36).slice(2, 10)) {
  text = String(text || "").replace(/^[ \t]*gate\s*:\s*no\b.*$/gim, "").replace(/^[ \t]*gate\s*:\s*yes\b.*$/gim, (line, at, all) => (/\bgates?\b/i.test(all.slice(0, at) + all.slice(at + line.length)) ? "" : "1 gate"));
  const returns = []; // metres of "& 2x0.3m returns" written beside a section
  const railPosts = []; // "cut down rail and put in new c posts (…)": a new post job of its own, with what's in the brackets
  const chunks = mergeSplitJobs(
    normaliseProse(text)
      .replace(/^(.*\d\s*m\b.*\bgate\b[^\n\d]*?)[ \t]+\d{2,3}[ \t]*$/gim, "$1") // ("1.1m gate replacement 22": a street number, not metres)
      .replace(GATE_AND_RETURN, "$1 return inc gate and-return") // ("and-return" marks the section as a gate return)
      .replace(GATE_RETURN_THEN_LENGTH, "$1 return inc gate and-return")
      .replace(EXTRA_RETURN, (m, n, len) => ` ~ret${"abcdefghij"[returns.push(Math.round((Number(n) || 1) * Number(len) * 100) / 100) - 1] || "a"}~`)
      // (also a new sentence that is about a post: "Replace 9.6m butted timber. Install another new post further back" is the fence, then a post)
      .split(/\n|;|\+(?=\s*\d)|\s+and\s+(?=\d)|\.\s+(?=\d+(?:\.\d+)?\s*m\s+(?!sheets?\b|deep\b|high\b|tall\b|wide\b|palings?\b))|\.\s+(?=(?:also\s+)?(?:install|replace|supply|put\s+in|add)\b[^.]*\b(?:posts?|poles?)\b)/i)
      .map((c) => c.trim())
      .filter(Boolean)
  );
  const remarks = []; // what's in brackets ("up to the second shed") — site detail worth seeing when the quote is drafted

  const items = [];
  const summary = [];
  const assumptions = [];
  const needsPrice = [];
  const fences = [];
  let last = null; // style/height of the previous fence line, which a following "6m" carries on from
  const material = hint.material || ""; // from the heading
  const hintStyle = material ? material : /alumin/i.test(hint.jobType || "") ? "aluminium" : /colou?rbond/i.test(hint.jobType || "") ? "colorbond" : /timber/i.test(hint.jobType || "") ? "timber" : null;
  let removal = null; // { qty, chain }
  let gates = null; // [{ count, style, future, wide, slat90, attached: "" | "house" | "fence" }], one per kind of gate
  const extras = [];
  const specials = []; // gates with no template (sliding, solar, automatic)

  for (const chunk of chunks) {
    for (const mm of chunk.matchAll(/\(([^)]+)\)/g)) if (!/^was\b/i.test(mm[1].trim())) remarks.push(mm[1].trim());
    const s0 = chunk.toLowerCase();
    const price = priceIn(s0);
    const priceAt = s0.search(/\$/);
    const s = s0.replace(PRICE_WORDS, " ");
    if (/^(?:available from|needs to be done before|checked:|cancelled:|text\b)/.test(s)) continue; // lines the hub writes itself
    if (CUT_RAIL.test(s) && !readNumbers(s).lengths.length) {
      const detail = (/\(([^)]+)\)/.exec(chunk)?.[1] || "").replace(/(\d)\s*x\s*(?=\d)/g, "$1x ").trim();
      railPosts.push(detail);
      continue;
    }
    const { lengths, heights, withUnit: lengthHasUnit } = readNumbers(s);
    // (only wording that clearly means the fence coming out: "removal Colorbond @1.8" is removal, then a NEW Colorbond fence)
    const oldCb = /(?:\binc\w*|\bold|\bexisting|\+)\s+colou?rbond\s+(?:fence\s+)?removal|remov\w*\s+(?:of\s+(?:the\s+)?(?:old\s+|existing\s+)?|(?:the\s+)?(?:old|existing)\s+)colou?rbond|\b(?:old|existing)\s+colou?rbond/.test(s);
    const noOldCb = s.replace(/colou?rbond(?=\s+(?:fence\s+)?removal)|(?<=\b(?:old|existing)\s)colou?rbond/g, " ");
    const st0 = oldCb && /timber|paling|alumin|slat|colou?rbond/.test(noOldCb) ? noOldCb : s;
    const st = material && material !== "timber" ? oldFenceWords(st0) : st0; // what the NEW fence is made of
    // a return shorter than a metre or so ("0.6m gate return") is still a length
    const short = /(?<![\d.])(0?\.\d+|1(?:\.[01]\d*)?)\s*m\s+(?:gate|fence)\s+returns?\b/.exec(s);
    if (short && !lengths.length) lengths.push(Number(short[1]));
    const colorbond = /colou?rbond|steel|corrugated/.test(st);
    const timber = /timber|pine|paling|hardwood|lapped|capped|butted|l\s*&\s*c\b|good\s*-?\s*neighbou?r|neighbou?r\s*-?\s*friendly/.test(st);
    const future = /future\s*-?\s*fence|\bbattens?\b/.test(s); // Future Fence prefabricated aluminium batten panels
    const aluminium = /alumin|\bslats?\b/.test(st) || future;
    const slat90 = /\b90\s*mm/.test(s);
    const style = aluminium ? "aluminium" : colorbond ? "colorbond" : timber ? "timber" : null;
    const partSaid = rakedPartOf(s);
    // "23.5m raked … rake the last bay down to the front fence": the fence is raked as well, not just that bay
    const restRaked = /\brak(?:e|ed|ing)\b|on a slope|sloping/.test(partSaid ? RAKE_PART.reduce((t, re) => t.replace(re, " "), s) : s);
    const rakedPart = restRaked ? null : partSaid; // only one panel is raked: the fence itself is flat
    const raked = restRaked;
    const stepped = !raked && /\bstepp?(?:ed|ing)\b/.test(s); // stepped down a slope in level panels: its own rate, not a rake
    const sleeper = /sleepers?/.test(s) && !/retaining/.test(s);
    const lapped = /lapp|capp|\bl\s*&\s*c\b|\bl\s*and\s*c\b/.test(st) || (!!hint.lapped && !/butted|good\s*-?\s*neighbou?r|neighbou?r\s*-?\s*friendly/.test(s));
    // "good neighbour" is the lapped & capped fence without the capping, unless the notes say it's capped too
    const goodNeighbour = /good\s*-?\s*neighbou?r|neighbou?r\s*-?\s*friendly/.test(s) && !/\bcapp(?:ed|ing)\b|\bcap\b|\bl\s*&\s*c\b|\bl\s*and\s*c\b/.test(s);
    // "no removal", "without removal", "removal not needed", "don't need the old fence removed" mean there is NO removal line
    const noRemoval = /\b(?:no|without|not|skip|excluding|exclude[sd]?)\s+(?:\w+\s+){0,3}?(?:remov\w*|take\s*down|tear\s*down|pull(?:ing)?\s+down|demo\w*|tip(?:ping)?|old\s+fence)\b|\b(?:remov\w*|demo\w*)\s+(?:is\s+|are\s+)?(?:not|isn't)\s+(?:needed|required|wanted|necessary)|\b(?:don't|doesn't|do not)\s+need\s+(?:\w+\s+){0,3}?(?:remov\w*|take down|demo\w*)|\b(?:don't|dont|doesn't|do not|does not)\s+(?:\w+\s+){0,3}?(?:remove|take\s*down|pull\s+down|tear\s*down|knock\s+down)/.test(s);
    // "tree removal" / "trim the bushes" is vegetation work, not taking the old fence down (unless the same chunk mentions a fence)
    const vegetationOnly = /\b(?:trees?|stumps?|vegetation|bush(?:es)?|hedges?|shrubs?|branches|plants?|roots?|bamboo)\b/.test(s) && !/\b(?:fenc\w*|palings?|colou?rbond|timber|butted|lapped|capped|slats?|alumin\w*|chain\s*wire)\b/.test(s);
    // ("pull down the existing fence", "knock down", "rip out", "get rid of the old fence" all mean the old fence comes out too)
    const isRemoval = !noRemoval && !vegetationOnly && /remov|take down|tear down|old fence|demo|\btip\b|pull(?:ing)?\s+down|(?:pull|rip)(?:ping)?\s+out\s+(?:the\s+)?(?:old|existing|current|fence|timber|paling)|knock(?:ing)?\s+down|dismantl|get\s+rid\s+of\s+(?:the\s+)?(?:old|existing|current)/.test(s);
    const isRetaining = /retaining\s*wall|^\s*(?:new\s+)?retaining\b/.test(s) && !/\bmatch\w*\b[^.]*retaining/.test(s) && !/\b(?:with|by|near|next\s+to|against|along|beside|behind|on)\s+(?:the\s+|a\s+|an\s+)?(?:\w+\s+)?retaining\b/.test(s); // ("a step with the retaining wall" says where the fence is)

    if (/\bpost\s*(?:and|&|n)\s*rail\s+fenc/.test(s)) {
      const len = lengths[0];
      needsPrice.push(`Post and rail fence${len ? ` (${len}m)` : ""} — there's no template for this, so add its price.`);
      items.push({ id: uid(), desc: `Supply and installation of a new timber post and rail fence${/replac/.test(s) ? " to replace the existing one" : ""}.`, qty: len || 1, rate: price ? price.amount : 0, unit: len ? "m" : "job" });
      summary.push("Post and rail fence");
      continue;
    }

    if (isRetaining) {
      const len = lengths[0];
      needsPrice.push(`Retaining wall${len ? ` (${len}m)` : ""} — there's no retaining wall template, so add its price.`);
      items.push({ id: uid(), desc: `Retaining wall${len ? ` — ${len}m` : ""}`, qty: len || 1, rate: 0, unit: len ? "m" : "job" });
      continue;
    }

    // A sliding / solar / automatic gate has no template: its own line, to be priced by hand
    if (/\b(?:sliding|solar|automatic|automated|motori[sz]ed|electric)\b[^.\n]{0,30}\bgate\b|\bgate\b[^.\n]{0,15}\b(?:motor|opener)\b/.test(s)) {
      const len = lengths[0];
      const power = /solar/.test(s) ? "solar powered " : /automat|motor|electric|opener/.test(s) ? "automatic " : "";
      const kind = /slid/.test(s) ? "sliding " : /swing/.test(s) ? "swing " : "";
      const made = aluminium || hintStyle === "aluminium" ? "aluminium slat " : colorbond ? "Colorbond " : timber ? "timber " : "";
      specials.push({ id: uid(), desc: `Supply and installation of a ${len ? `${len}m ` : ""}${power}${kind}${made}gate.`, qty: 1, rate: price ? price.amount : 0, unit: "job" });
      if (!price) needsPrice.push(`${power}${kind}gate`.replace(/^./, (c) => c.toUpperCase()) + " — there's no template for this, so add its price.");
      summary.push(`${power}${kind}gate`);
      continue;
    }

    // Metal posts put in beside an existing fence ("3x 3m 65mm metal powder coated posts … to bring the fence back level")
    const metal = /(?<![\w.])(\d{1,2}|one|two|three|four|five|six)\s*x?\s+(?:[\w.]+\s+){0,6}?posts?\b/.exec(s);
    const metalNoCount = !metal && /\b(?:metal|steel)\s+(?:fence\s+)?posts?\b/.test(s) && /repair|level|lean/.test(s);
    if ((metalNoCount || (metal && /\b(?:metal|steel|powder\s*coat\w*)\b|65\s*x\s*6/.test(s) && /repair|level|match|existing|lean|support/.test(s))) && !/\bgates?\b|rail\w*\s+cut|cut\w*\s+[^.]*rail/.test(s)) {
      const n = !metal ? 1 : /^\d/.test(metal[1]) ? Number(metal[1]) : NUMBER_WORDS[metal[1]] || 1;
      if (metalNoCount) assumptions.push("No number of posts given, so I put 1: change it to what's needed.");
      extras.push({ label: metalPostLabel(s, text, hintStyle), qty: n, price, detail: "" });
      if (/vegetation|prun(?:e|ing)|\btrees?\b|bushes|hedge|shrubs?|bamboo/.test(s)) extras.push({ label: "Vegetation pruning/removal", qty: 1 });
      continue;
    }

    // A line with a counted post that only mentions a gate ("1 post install for fence gate repair") is a post for the gate, not a gate to supply.
    const postN = /\bposts?\b/.test(s) ? countBefore(s, /posts?\b/) : 0;
    const sNb = s.replace(/\([^)]*\)/g, " ").replace(/\bgate\s+returns?\b(?!\s+post)/g, "return"); // (what's in brackets is detail about the job — "near the gate" — not a gate to supply; nor is "gate return")
    const gateReturnPost = postN > 0 && /\bgates?\b/.test(sNb) && explicitCount(s, /gates?\b/) === 0 && !lengths.length;
    const wantsGate = /\bgates?\b/.test(sNb) && !gateReturnPost;
    // a return beside a gate ("gate and gate return", "1.6m return inc gate", "0.6m gate return") is worded as a gate return, not a fence
    // (it has to be THIS length that's the return: "28m lapped … 3.7m fence return inc gate" on one line leaves the 28m as fence)
    const thisIsReturn = lengths.length > 0 && new RegExp(`(?<![\\d.])${String(lengths[0]).replace(".", "\\.")}\\s*(?:m|mtrs?|metres?|meters?)?\\s+(?:(?:lapped|capped|butted|timber|colou?rbond|paling|fence|&|and)\\s+){0,4}(?:gate\\s+)?returns?\\b`).test(s);
    const gateReturn = !gateReturnPost && thisIsReturn && (wantsGate || /\bgate\s+returns?\b/.test(s));
    if (wantsGate) {
      const gStyle = style || material || (last && last.style) || hintStyle;
      const gFuture = gStyle === "aluminium" && (future || (!style && !!last?.future));
      gates = gates || [];
      // (a "gate and return" that doesn't give the gate's size takes the usual 1m)
      const saidWidth = Number(GATE_WIDTH.exec(s)?.[1] || 0) || (/and-return/.test(s) && lengths[0] <= 3.5 ? 1 : 0);
      let g = gates.find((x) => x.style === gStyle && !!x.future === gFuture && (!saidWidth || !x.width || x.width === saidWidth));
      if (!g) { g = { count: 0, style: gStyle, future: gFuture, wide: false, slat90: false, attached: "", flange: false, width: 0 }; gates.push(g); }
      g.flange = g.flange || /flange|dyna\s*bolt|dino\s*bolt/.test(s);
      g.width = g.width || saidWidth;
      g.count += countBefore(oneDouble(s), /gates?\b/);
      if (heights[0] > (g.height || 0)) g.height = heights[0];
      if (price && (!lengths.length || (priceAt > 0 && s0.lastIndexOf("gate", priceAt) > Math.max(-1, ...[...s0.slice(0, priceAt).matchAll(/\d(?:\.\d+)?\s*m\b/g)].map((m) => m.index))))) g.price = price;
      g.wide = g.wide || WIDE_GATE.test(s) || saidWidth > 1.4;
      g.slat90 = g.slat90 || slat90;
      g.attached = g.attached || (/\b(?:attached|against|off)\b[^.]*\b(?:house|wall)\b/.test(s) ? "house" : /\b(?:attached|against|off)\b[^.]*\bfence\b/.test(s) ? "fence" : "");
    }
    const posts = /\bposts?\b/.test(s) && !wantsGate && !lengths.length ? postN : 0;
    const onlyDescribed = posts > 0 && explicitCount(s, /posts?\b/) === 0 && !/\b(?:replac\w*|repair\w*|new|install\w*|add\w*|extra|need\w*|put|re-?concret\w*|concrete|fix\w*|straighten\w*)\b/.test(s) && String(text || "").split("\n").some(isNewRun);
    if (posts > 0 && !onlyDescribed) {
      // a post on a Colorbond fence ("replace 2 posts on the colorbond fence") is a Colorbond post, not a timber one
      const wholeCb = /colou?rbond/i.test(String(text || "")) && !/timber|pine|paling|hardwood/i.test(String(text || "")); // "Colorbond fence repair" on one line, "2 posts out of level" on the next
      const cbPost = !gateReturnPost && ((style || last?.style || hintStyle) === "colorbond" || /colou?rbond/.test(s) || wholeCb);
      const lbl = gateReturnPost ? "Timber gate return post installation" : cbPost ? "Colorbond fence post repair" : "Timber fence post replacement";
      // what the notes say about these posts in brackets ("2 posts to replace on the colorbond fence (rusted at the base, left side)") goes in the line's wording
      const soilDug = /\bdig(?:ging)?\s+(?:out|up)\s+(?:all\s+)?(?:of\s+)?(?:the\s+)?(?:soil|dirt|earth)\b/.test(s); // "need to dig out all the soil": goes on the end of the line's wording
      const detail = [...chunk.matchAll(/\(([^)]+)\)/g)].map((m) => m[1].trim()).filter((x) => x && !/^was\b/i.test(x)).concat(soilDug ? [`all of the soil around the ${posts === 1 ? "post" : "posts"} will be dug out`] : []).join(", ");
      const have = extras.find((x) => x.label === lbl);
      if (have) { have.qty += posts; have.price = have.price || price; have.detail = [have.detail, detail].filter(Boolean).join(", "); } else extras.push({ label: lbl, qty: posts, price, detail });
      if (gateReturnPost) assumptions.push("A post for the gate (so it isn't attached to the fence) is priced like a post replacement: change the price if it's different.");
    }
    // Damaged Colorbond sheets / rails swapped on an existing fence ("replace 7 sheets and 4 rails"): one line each, costed from the Materials list
    if (!lengths.length && !wantsGate && (colorbond || material === "colorbond" || (/colou?rbond/i.test(String(text || "")) && !/timber|pine|paling|hardwood/i.test(String(text || ""))))) {
      const nSheets = /\bsheets?\b/.test(s) ? explicitCount(s, /sheets?\b/) : 0;
      const nRails = /\brails?\b/.test(s) ? explicitCount(s, /rails?\b/) : 0;
      for (const [lbl, n] of [["Colorbond sheet replacement", nSheets], ["Colorbond rail replacement", nRails]]) {
        if (!n) continue;
        const have = extras.find((x) => x.label === lbl);
        if (have) have.qty += n; else extras.push({ label: lbl, qty: n, price: null, detail: "" });
      }
    }
    if (/vegetation|prun(?:e|ing)|\btrees?\b|bushes|hedge|shrubs?|\bplants?\b|\broots?\b|bamboo/.test(s)) extras.push({ label: "Vegetation pruning/removal", qty: 1 });
    if (/excavator|bobcat|truck hire/.test(s)) extras.push({ label: "Mini excavator/truck hire", qty: 1 });
    if (/deliver/.test(s)) extras.push({ label: "Material delivery", qty: 1 });

    if (isRemoval) {
      // ("inc 36.1 removal" / "Inc 3m removal" says how much comes out; otherwise it is the length of the section)
      const saidAll = [...s.matchAll(/(\d+(?:\.\d+)?)\s*m?\s*(?:of\s+)?(?:(?:old|existing)\s+)?(?:fence\s+)?removal/g)].map((m) => Number(m[1]));
      const here = saidAll.length ? saidAll.reduce((a, b) => a + b, 0) : lengths[0];
      const oldLapped = /double[\s-]*lapp|capping\s+palings?/.test(s) || (!!material && material !== "timber" && /lapp|capp/.test(s));
      removal = { colorbond: removal?.colorbond || oldCb, lapped: removal?.lapped || oldLapped, gate: removal?.gate || gateReturn, qty: here ? (removal?.qty || 0) + here : removal?.qty || 0, // (each section that says "inc removal" adds its own length)
        chain: removal?.chain || /chain\s*wire|cyclone|mesh/.test(s), boundary: !removal ? sideOf(chunk) : removal.boundary === sideOf(chunk) ? removal.boundary : "", // (several sides = no side named)
        sleepers: removal?.sleepers || /remov\w*[^.]{0,30}(?:&|\band\b)\s*(?:the\s+)?sleepers?\b/.test(s), wire: removal?.wire || /\bwire fence\b/.test(s), pool: removal?.pool || /pool\s+fence/.test(s), total: removal?.total || 0 };
    }
    const totalSaidRemoval = /total\s+removal\s*(?:of|is|:)?\s*(\d+(?:\.\d+)?)\s*m\b|(\d+(?:\.\d+)?)\s*m\s+total\s+removal/.exec(s);
    if (removal && totalSaidRemoval) removal.total = Number(totalSaidRemoval[1] || totalSaidRemoval[2]);

    // A fence line needs a length. A removal-only chunk ("remove old fence 26m") isn't a new fence.
    // Needs a length, and either a material word or a length written with "m" (so "3 4 5" or a time never makes a fence).
    const newWork = /\b(?:extra|additional|extension|extend|new\s+(?:section|part|fence)|step)\b/.test(s); // ("5.9m extra part … inc removal" is new fence as well as removal)
    // (under a material heading, "12m rear boundary inc removal" is a new fence as well: the material just isn't repeated on the line)
    const andRemoval = !!material && /(?:\binc(?:l|luding|ludes)?\b\.?|\bplus\b|\+)\s*(?:[\d.]+\s*m?\s+)?(?:(?:of\s+)?(?:the\s+)?(?:old|existing)\s+)?(?:fence\s+)?removal/.test(s);
    const makesFence = lengths.length > 0 && (style || lengthHasUnit || gateReturn) && !(isRemoval && !style && !heights.length && !raked && !sleeper && !newWork && !andRemoval);
    if (makesFence) {
      const fStyle = style || material || last?.style || hintStyle;
      const height = heights[0] ?? last?.height ?? 1.8;
      if (!fStyle) {
        assumptions.push(`${lengths[0]}m — I couldn't tell if it's Colorbond or timber, so I assumed Colorbond. Check the line.`);
      }
      const finalStyle = fStyle || "colorbond";
      const isFuture = finalStyle === "aluminium" && (future || (!aluminium && last?.future));
      // (a section with no material of its own — "5.9m extra part" after "7.5m lapped & capped" — carries on the one before it)
      const lappedNow = lapped || (!style && !!last?.lapped);
      const gnNow = finalStyle === "timber" && (goodNeighbour || (!style && !!last?.goodNeighbour));
      const pick = pickFence({ style: finalStyle, height, raked, stepped, sleeper, lapped: lappedNow, slat90, future: isFuture, goodNeighbour: gnNow });
      const t = template(pick.label);
      if (t) {
        // "inc gate": the measurement includes the gate, so the fence line is that length less the gate opening
        // (about 1m for a pedestrian gate, 1.8m for a driveway or double one). The removal line keeps the full length.
        let fenceQty = lengths[0];
        let beside = false; // a short section with its gate in it: what's left is a gate return
        const gateWidth = GATE_WIDTH.exec(s);
        if (/\binc(?:l|luding|ludes)?\b[^.]*\bgates?\b/.test(s) || (gateWidth && /\b(?:inc\w*|with|w\/|has)\b[^.]*$/.test(s.slice(0, gateWidth.index)))) {
          const gateCount = Math.max(1, countBefore(oneDouble(s), /gates?\b/));
          const span = (gateWidth ? Number(gateWidth[1]) : WIDE_GATE.test(s) ? 1.8 : 1) * gateCount;
          if (lengths[0] > span + (gateReturn ? 0.2 : 0.5)) {
            fenceQty = Math.round((lengths[0] - span) * 100) / 100;
            beside = lengths[0] <= 3.5;
            assumptions.push(`${lengths[0]}m includes the gate, so the ${gateReturn || beside ? "gate return" : "fence"} is ${fenceQty}m (${lengths[0]}m less about ${span}m for the gate opening${gateCount > 1 ? "s" : ""}). Change the length if the gate is a different width.`);
          }
        }
        const gatePrice = !!price && wantsGate && priceAt > 0 && s0.lastIndexOf("gate", priceAt) > Math.max(-1, ...[...s0.slice(0, priceAt).matchAll(/\d(?:\.\d+)?\s*m\b/g)].map((m) => m.index));
        const fencePrice = gatePrice ? null : price;
        // the sentence that carries your note into the line's description
        const remark = rakedPart
          ? finalStyle === "colorbond"
            ? `The ${rakedPart.which} ${rakedPart.unit} will be raked, using a ${rakedPart.size || 2100}mm Colorbond sheet cut on a rake to suit the gradient of the land.`
            : `The ${rakedPart.which} ${rakedPart.unit} will be raked to suit the gradient of the land.`
          : "";
        if (rakedPart) assumptions.push(`Only the ${rakedPart.which} ${rakedPart.unit} is raked, so this is the flat fence with that panel in its description: check the price for the raked panel.`);
        const fit = sleeper ? sleeperFit(t, s, height, heights.length > 0) : null;
        if (fit) assumptions.push(`The notes say ${fit.sleeperMm}mm sleeper under a ${height}m fence, so the wording is written for that (${fit.sheet}mm ${finalStyle === "colorbond" ? "sheets" : "palings"} on the ${fit.sleeperMm}mm sleeper). It's priced like the standard sleeper fence at $${t.rate} a metre: change the price if it should be different.`);
        if (finalStyle === "colorbond" && /dig(?:ging)?\s+back/.test(s)) assumptions.push("You mentioned digging back the dirt: it isn't a line on this quote (it says 'potentially'). The 'Colorbond fence soil dig back (sleeper repair)' template is $50 a metre if you want to add it.");
        // ("800-900mm deep concrete footings") and posts bolted to a slab have no footing to dig
        const deep = /(\d{3,4})(?:\s*(?:-|to)\s*(\d{3,4}))?\s*mm\s+deep/.exec(s);
        const bolted = /bolt\w*\s+(?:on\s*to|onto|to|into|down\s+to)\s+(?:the\s+)?(?:existing\s+)?concrete/.test(s) && !wantsGate;
        let wording = fit ? fit.desc : t.desc;
        if (deep) wording = wording.replace(/600mm deep/, `${deep[1]}${deep[2] ? `-${deep[2]}` : ""}mm deep`);
        if (bolted) wording = wording.replace(/(?:,)?\s*(?:and|set in)\s+600mm deep concrete footings?/, "");
        fences.push({ t: { ...t, desc: gateReturn || beside ? wording.replace(/ fence at /, " gate return at ").replace(/(underneath the (?:Colorbond|timber)) fence\b/, "$1 gate return") : wording }, qty: fenceQty, style: finalStyle, height, slat90, future: isFuture, boundary: sideOf(chunk), price: fencePrice, remark: [remark, ...siteDetails(s, finalStyle)].filter(Boolean).join(" ") });
        const back = [...chunk.matchAll(/~ret([a-j])~/g)].reduce((sum, m) => sum + (returns["abcdefghij".indexOf(m[1])] || 0), 0);
        if (back) {
          fences.push({ t: { ...t, desc: (fit ? fit.desc : t.desc).replace(/ fence at /, " fence return at ") }, qty: back, style: finalStyle, height, slat90, future: isFuture, boundary: "", price: fencePrice, remark: "", isReturn: true });
          if (removal && isRemoval) removal.qty += back;
        }
        if (fencePrice) assumptions.push(`Used your price of $${fencePrice.total ? Math.round((fencePrice.amount / Math.max(1, fenceQty)) * 100) / 100 : fencePrice.amount} a metre for the ${fenceQty}m of fence (the template price is $${t.rate}).`);
        if (pick.note) assumptions.push(pick.note);
        if (raked && finalStyle === "timber") assumptions.push("There's no raked timber template, so I used the standard timber one — check the wording and rate for the rake.");
        if (finalStyle === "timber" && goodNeighbour) assumptions.push("Good neighbour is priced $5 a metre under lapped and capped, without the capping: write 'capped' in the notes if it needs the capping.");
        if (finalStyle === "timber" && !lappedNow && !gnNow && !/butted/.test(s) && !(last && !style)) assumptions.push(`${lengths[0]}m timber — I assumed butted paling (say "lapped and capped" if it isn't).`);
        if (heights.length === 0 && !last) assumptions.push(`${lengths[0]}m — no height given, so I assumed 1.8m.`);
        last = { style: finalStyle, height, raked, future: isFuture, goodNeighbour: gnNow, lapped: lappedNow };
      }
    }
  }

  // Build the lines in the order a quote reads: removal, fencing, gates, extras.
  const totalLength = fences.reduce((n, f) => n + f.qty, 0);
  if (!removal && totalLength > 0 && replacesFence(text)) {
    removal = { qty: 0, total: 0, chain: false, boundary: "" };
    assumptions.push("The notes say the fence is being replaced, so taking the old one away is included: delete that line if not.");
  }
  if (removal) {
    const qty = removal.total || removal.qty || totalLength;
    const t = template(removal.chain ? "Timber + chain wire fence removal" : "Timber fence removal");
    if (qty > 0) {
      const rl = line(uid, t, qty);
      if (removal.lapped && !removal.chain) {
        rl.desc = "Removal and disposal of existing double lapped and capped paling timber fence.";
        rl.rate = Math.max(Number(t.rate) || 0, LAPPED_REMOVAL_RATE);
        assumptions.push(`Double lapped and capped palings are more work to pull down, so removal is $${rl.rate} a metre (normally $${t.rate}): change it if you want.`);
      }
      if (removal.colorbond && !removal.chain) rl.desc = "Removal and disposal of existing Colorbond fence.";
      if (removal.wire && !removal.chain) rl.desc = "Removal and disposal of existing wire fence.";
      if (removal.pool && !removal.chain) rl.desc = "Removal and disposal of existing pool fence.";
      if (removal.gate && !removal.boundary) rl.desc = rl.desc.replace(/fence\.$/, "fence and gate.");
      if (removal.sleepers) rl.desc = rl.desc.replace(/\.$/, " and sleepers.");
      items.unshift(removal.boundary ? withBoundary(rl, removal.boundary) : rl);
      summary.push(`Remove ${qty}m of old fence`);
    } else if (gates || extras.length) {
      assumptions.push("It says to remove the old fence but not how many metres — add the length to the removal line.");
      items.unshift(line(uid, t, 1));
    }
  }
  for (const f of fences) {
    const fl = line(uid, f.t, f.qty);
    fl.rate = priced(f.price, f.qty, fl.rate);
    const withB = f.boundary ? withBoundary(fl, f.boundary) : fl;
    items.push(f.remark ? { ...withB, desc: `${withB.desc} ${f.remark}` } : withB);
    summary.push(`${f.qty}m ${f.t.label.replace(/ installation| fence/gi, "").replace(/\s+/g, " ").trim()}`);
  }
  const gateGroups = gates || [];
  for (const gates of gateGroups) {
    const gStyle = gates.style || (fences[0]?.style) || "colorbond";
    if (gStyle === "aluminium" && gates.future) {
      const ff = gates.wide ? "Future Fence aluminium batten double gate 1.8m" : gates.attached ? `Future Fence aluminium batten pedestrian gate w/ post attached to ${gates.attached}` : "Future Fence aluminium batten pedestrian gate 1.8m (up to 1180mm wide)";
      items.push(pricedLine(line(uid, template(ff), gates.count), gates.price));
      summary.push(`${gates.count} Future Fence gate${gates.count === 1 ? "" : "s"}`);
      assumptions.push("Future Fence gate: pedestrian (up to 1180mm), attached to the house or fence, or the double gate, picked from your notes. Change the line if it's different.");
    } else if (gStyle === "aluminium") {
      const w = gates.slat90 || fences.some((f) => f.slat90) ? 90 : 65;
      const t = template(gates.wide ? `Aluminium slat driveway gate 1720 x 1800mm (${w}mm slats)` : `Aluminium slat pedestrian gate 930 x 1800mm (${w}mm slats)`);
      items.push(pricedLine(line(uid, t, gates.count), gates.price));
      summary.push(`${gates.count} aluminium gate${gates.count === 1 ? "" : "s"}`);
      assumptions.push("Aluminium gates are priced as the pre-fabricated 930mm pedestrian gate (1720mm if you said driveway or double), with its hinges and latch — change the line if they're different.");
    } else {
      // a normal gate (two posts) unless the notes say a post attaches to the house or the fence
      const mat = gStyle === "timber" ? "Timber" : "Colorbond";
      const t = template(gates.attached ? `${mat} pedestrian gate w/ post attached to ${gates.attached}` : `${mat} pedestrian gate`);
      const gl = line(uid, t, gates.count);
      if (gates.height > 2.05) {
        gl.desc = gl.desc.replace(/at 1\.8 metres high/, "at 2.1 metres high");
        assumptions.push("The gate is worded as 2.1m high but priced as the normal 1.8m gate: put the price up if a 2.1m gate costs more.");
      }
      if (gates.flange) {
        gl.desc = gl.desc
          .replace(/two gate posts set in concrete/, "two flange posts Dynabolted into concrete")
          .replace(/with one of the posts attached to the (house|fence)/, "with one flange post Dynabolted into concrete and the other post attached to the $1")
          .replace(/and one of the posts attached to the (house|fence)/, "with one flange post Dynabolted into concrete and the other post attached to the $1");
      }
      if (gates.wide && !gates.price) {
        gl.desc = gl.desc.replace(/\b(timber|Colorbond) pedestrian gate\b/, "$1 double driveway gate");
        gl.rate = 0;
        needsPrice.push(`${mat} double driveway gate — there's no template for this, so add its price.`);
      }
      if (gates.width && gates.width !== 1 && gates.width <= 1.4) gl.desc = gl.desc.replace(/\b(timber|Colorbond) pedestrian gate\b/, `${gates.width}m wide $1 pedestrian gate`);
      items.push(pricedLine(gl, gates.price));
      summary.push(`${gates.count} gate${gates.count === 1 ? "" : "s"}`);
      assumptions.push(gates.attached ? `Gates are priced as pedestrian gates with one post attached to the ${gates.attached} — change the line if they're different.` : "Gates are priced as normal pedestrian gates with two posts set in concrete — if a post attaches to the fence or house, swap the line for the \"post attached\" gate.");
    }
  }
  items.push(...specials);
  for (const detail of railPosts) {
    const t = template(RAIL_POST);
    const el = line(uid, t, 1);
    if (detail) el.desc = `${el.desc} ${detail.charAt(0).toUpperCase()}${detail.slice(1).replace(/[.\s]+$/, "")} will be installed to replace where the existing Colorbond post was located.`;
    items.push(el);
    summary.push("New Colorbond post, rail cut down");
    assumptions.push(`The new post with the rail cut down is priced at $${t.rate}, as you charged for Jemma: change it if this one is different.`);
  }
  // damaged sheets and rails are ONE line ("7 new sheets and 4 new rails"), priced per sheet and per rail, with the materials listed for the cost
  {
    const sh = extras.find((x) => x.label === "Colorbond sheet replacement");
    const rl = extras.find((x) => x.label === "Colorbond rail replacement");
    if (sh || rl) {
      for (const x of [sh, rl]) if (x) extras.splice(extras.indexOf(x), 1);
      const nS = sh?.qty || 0, nR = rl?.qty || 0, t = template("Colorbond sheet and rail replacement");
      const what = [nS && `${nS} new Colorbond ${nS === 1 ? "sheet" : "sheets"}`, nR && `${nR} new Colorbond ${nR === 1 ? "rail" : "rails"}`].filter(Boolean).join(" and ");
      const both = nS && nR;
      const el = line(uid, t, 1);
      el.desc = `Supply and installation of ${what} to replace the damaged ${both ? "sections" : "section"} of fence, matching the existing fence. The damaged ${both ? "sheets and rails" : nS ? (nS === 1 ? "sheet" : "sheets") : (nR === 1 ? "rail" : "rails")} will be removed and disposed of.`;
      el.rate = nS * t.sheetRate + nR * t.railRate;
      el.mat = [nS && { qty: nS, terms: [["sheet", "1.8h"], ["sheet", "1.8"]] }, nR && { qty: nR, terms: [["rail", "2365w"], ["rail", "2365"]] }].filter(Boolean);
      items.push(el);
      summary.push(what.replace(/new Colorbond /g, ""));
      assumptions.push(`Sheets and rails are priced at $${t.sheetRate} a sheet and $${t.railRate} a rail: change the price if it's different.`);
    }
  }
  for (const e of extras) {
    if (items.some((it) => it.tpl === e.label)) continue;
    const el = line(uid, template(e.label), e.qty);
    el.desc = postWording(el.desc, el.qty);
    if (e.detail) el.desc = `${el.desc.replace(/\s+$/, "")} ${e.detail.charAt(0).toUpperCase()}${e.detail.slice(1).replace(/[.\s]+$/, "")}.`;
    if (e.price) { el.rate = priced(e.price, e.qty, el.rate); assumptions.push(`Used your price of $${el.rate} each for ${e.label.toLowerCase()} (the template price is $${template(e.label).rate}).`); }
    if (!Number(el.rate)) needsPrice.push(`${e.label} — the template has no price yet, so add yours.`);
    items.push(el);
    summary.push(e.label + (e.qty > 1 ? ` × ${e.qty}` : ""));
  }

  // (Bitumen paint on the hardwood posts is NOT a line: it's an optional extra, offered in the quote's notes like Colorbond post caps.)
  // "with a lokklatch" in the notes: the gate gets the LokkLatch Deluxe upgrade instead of the D-latch
  if (/lokk?\s*-?\s*latch/i.test(String(text || ""))) {
    const upgraded = upgradeLatch(items, null, uid);
    if (upgraded !== items) { items.splice(0, items.length, ...upgraded); summary.push("LokkLatch Deluxe"); }
  }
  const main = fences[0];
  const jobType = main ? (main.style === "colorbond" ? "Colorbond" : main.style === "aluminium" ? "Aluminium fencing" : "Timber fencing") : gates ? "Gates" : railPosts.length || extras.some((e) => /post|sheet|rail/i.test(e.label)) ? "Repairs" : null;
  return {
    items,
    jobLength: totalLength ? Math.round(totalLength * 100) / 100 : "",
    fenceHeight: main ? String(main.height >= 1.95 && main.height <= 2.05 ? "2" : main.height > 2.05 ? "2.1" : "1.8") : "",
    jobType,
    summary,
    assumptions: [...new Set(assumptions)],
    needsPrice,
    remarks: [...new Set(remarks)],
    boundaries: fences.map((f) => f.boundary || ""),
  };
}

// ---------- several quotes in one set of notes ----------
// Separate quotes for the same client are written as separate paragraphs (a blank line between them), each optionally starting with a
// heading line that says which is which:
//
//   Right side
//   1.8m Colorbond flat 11.4m Inc timber fence removal
//
//   Left side
//   1.8m Colorbond flat 15.8m Inc timber fence removal
//
// - A paragraph that has a fence in it (a length and a material) starts a new quote. A paragraph with no fence in it ("remove the old
//   fence", "1 gate", "dog in yard") belongs to the quote above it. Notes with only one fence stay one quote.
// - "Colorbond or timber butted w sleeper 2m" is two options, so it makes two quotes (everything else on the line applies to both).
// - A paragraph that says it's its own quote ("Another quote to take off the hinges and rehang the gate…") becomes a quote with that
//   job as a custom line, to be priced by hand — there's no template for it.
const JOB_WORDS = /colou?rbond|steel|timber|alumin|slat|paling|gate|remov|retaining|rak(?:e|ed)|sleeper|vegetation|excavator|deliver|\bpost/i;
const STYLE_PHRASE = "(?:(?:colou?rbond|steel|timber|alumin(?:ium)?(?:\\s+slats?)?|butted|lapped(?:\\s*(?:&|and)\\s*capped)?|capped|paling)\\b\\s*)+";
const OPTION = new RegExp(`(${STYLE_PHRASE})\\bor\\s+(${STYLE_PHRASE})`, "i");
const OWN_QUOTE = /^(?:another|separate|new|extra|also|second|third|one more)\s+(?:quote|job)\b\s*(?:to|for|is|:|-)?\s*/i;
const TASK_VERB = /\b(?:take off|rehang|re-hang|hang|repair|replace|fix|rebuild|relocate|move|extend|install|supply|build|paint|clean|modify|adjust|raise|lower|trim)\b/i;

// "Right side\n1.8m Colorbond …" -> { title: "Right side", body: "1.8m Colorbond …" }
function splitTitle(block) {
  const lines = block.split("\n").map((l) => l.trim()).filter(Boolean);
  if (lines.length > 1 && lines[0].length <= 50 && !/\d/.test(lines[0]) && !JOB_WORDS.test(lines[0])) {
    return { title: lines[0].replace(/[:\-–]+$/, "").trim(), body: lines.slice(1).join("\n") };
  }
  return { title: "", body: lines.join("\n") };
}

// "Colorbond or timber butted w sleeper 2m Inc removal" -> one body per option, the rest of the line shared:
//   ["Colorbond w sleeper 2m Inc removal", "timber butted w sleeper 2m Inc removal"]
const STYLE_LIST = new RegExp(`(${STYLE_PHRASE})(?:\\s*,(?:\\s*or)?\\s*(${STYLE_PHRASE}))+`, "i");
function expandOptions(body, depth = 0) {
  // a comma list of materials ("7.5m butted, lapped & capped, Colorbond @1.8") means the same as "or" between them
  body = body.split("\n").map((l) => { const m = STYLE_LIST.exec(l); return m ? l.replace(m[0], m[0].replace(/\s*,(?:\s*or)?\s*/gi, " or ")) : l; }).join("\n");
  const lines = body.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = depth < 3 ? OPTION.exec(lines[i]) : null;
    if (!m) continue;
    const all = [m[1], m[2]].flatMap((g) => expandOptions([...lines.slice(0, i), lines[i].replace(m[0], `${g.trim()} `).replace(/\s+/g, " ").trim(), ...lines.slice(i + 1)].join("\n"), depth + 1));
    return [...new Set(all)]; // "A or B or C" reaches C by two routes
  }
  return [body];
}

// "@1.8/2" or "@1.8 or 2m" asks for both heights: -> one body per height (2m is the fence on a sleeper). Otherwise the body as it is.
const HEIGHT_CHOICE = /(?:@\s*)?(?<![\d./])(1\.[2-8]|2(?:\.[01])?)\s*(m\b)?\s*(?:\/|\bor\b)\s*(?:@\s*)?(1\.[2-8]|2(?:\.[01])?)(\s*m\b)?(?![\d./])(?!\s*(?:x\s*)?(?:pedestrian\s+|timber\s+|colou?rbond\s+)?(?:gates?|posts?|sheets?|rails?|panels?)\b)/gi;
export function expandHeights(body) {
  const found = [...String(body).matchAll(HEIGHT_CHOICE)].find((m) => m[1] !== m[3] && (m[1].includes(".") || m[3].includes(".") || m[2] || m[4]));
  if (!found) return [{ body, height: "" }];
  return [1, 3].map((g) => ({ body: String(body).replace(HEIGHT_CHOICE, (...m) => `@${m[g]}m`), height: found[g] }));
}

const styleWord = (jobType) => (jobType === "Colorbond" ? "Colorbond" : jobType === "Aluminium fencing" ? "aluminium" : jobType === "Timber fencing" ? "timber" : "");
const capital = (t) => t.charAt(0).toUpperCase() + t.slice(1);

// Which boundary a paragraph of notes is about ("Back boundary 23.9m", "47.1m right boundary", "left and right boundaries") ->
// "back boundary" / "left and right boundaries", or "". It goes into the fence line's wording and the quote's title.
const SIDE = "(?:back|rear|left|right|front|side|north|south|east|west)";
const BOUNDARY = new RegExp(`\\b(?:the\\s+)?(${SIDE}(?:(?:\\s*,\\s*|\\s+and\\s+|\\s*&\\s*)${SIDE})*)(?:[\\s-]+hand)?(?:\\s+side)?\\s+(boundary|boundaries)\\b`, "i");
export function boundaryOf(text) {
  const t = String(text || "");
  let m = t.match(BOUNDARY);
  if (!m) {
    // "11m front aluminium future fence", "left colorbond fence", "fence along the rear": the side is named without the word boundary
    const loose = t.match(new RegExp(`\\b(${SIDE})\\s+(?:(?:colou?rbond|aluminium|alu|timber|chain\\s*wire|future|batten|slat|lapped|capped|butted|paling|steel|flat|raked|new|existing|old)\\s+){0,4}fence\\b`, "i")) || t.match(/\bfence\s+(?:on|along|at)\s+the\s+(front|rear|back|left|right)\b/i);
    if (!loose) return "";
    m = [loose[0], loose[1], "boundary"];
  }
  // "back" is written as "rear" on the quote, which reads more professionally
  const sides = m[1].toLowerCase().replace(/\bback\b/g, "rear").replace(/\s*,\s*/g, ", ").replace(/\s*&\s*/g, " and ").replace(/\s+/g, " ");
  return `${sides} ${/ and |,/.test(sides) || /boundaries/i.test(m[2]) ? "boundaries" : "boundary"}`;
}

// "…timber fence at 1.8 metres high…" -> "…timber fence along the back boundary at 1.8 metres high…"; a removal line gets it on the end.
function withBoundary(item, boundary) {
  const d = String(item.desc || "");
  if (/^Supply and installation of .* (?:fence(?: panels)?|gate return) at /.test(d)) return { ...item, desc: d.replace(/ (fence(?: panels)?|gate return) at /, ` $1 along the ${boundary} at `) };
  if (/^Removal and disposal of existing .*fence\.?$/.test(d)) return { ...item, desc: d.replace(/fence\.?$/, `fence along the ${boundary}.`) };
  return item;
}

// A paragraph that is a job of its own with no template: -> the job as a sentence, or null.
function ownQuoteText(body, hint, parse) {
  const flat = body.replace(/\s+/g, " ").trim();
  if (OWN_QUOTE.test(flat)) return flat.replace(OWN_QUOTE, "");
  if (flat.split(" ").length >= 6 && TASK_VERB.test(flat) && parse(body, hint, () => "x").items.length === 0) return flat;
  return null;
}

// -> [{ title, items, jobLength, fenceHeight, jobType, summary, assumptions, needsPrice, remarks, service? }] — one per quote (always at least one).
function parseSiteJobsCore(text, hint = {}, uid = () => Math.random().toString(36).slice(2, 10), forced = []) {
  const normalised = String(text || "").replace(/^\s*(?:-{3,}|={3,})\s*$/gm, "");
  // A first line like "3 quotes" or "three quotes:" says how many quotes the notes hold. If the paragraphs don't add up to that but the
  // lines do (one quote per line), each line is a quote.
  let declared = 0;
  let body0 = normalised;
  {
    const lines0 = normalised.split("\n");
    const first = lines0.findIndex((l) => l.trim());
    const m = first >= 0 ? new RegExp(`^\\s*(\\d+|${Object.keys(NUMBER_WORDS).join("|")})\\s+(?:separate\\s+)?quotes?\\b\\s*[:\\-–]?\\s*$`, "i").exec(lines0[first]) : null;
    if (m) {
      declared = /^\d+$/.test(m[1]) ? Number(m[1]) : NUMBER_WORDS[m[1].toLowerCase()];
      body0 = lines0.slice(first + 1).join("\n");
    }
  }
  let blocks = body0.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean).map(splitTitle);
  if (declared && blocks.length !== declared) {
    const eachLine = body0.split("\n").map((l) => l.trim()).filter((l) => l && !/^(?:available from|needs to be done before|checked:|cancelled:|text\b|updates \(|bill(?:ed)? to\s*:)/i.test(l));
    // the lines add up to the number said, or (when some are missing) there are at least more lines than paragraphs and no more than said
    if (eachLine.length === declared || (blocks.length < declared && eachLine.length > blocks.length && eachLine.length < declared)) blocks = eachLine.map(splitTitle);
  }
  // A paragraph starts a new quote when it has a fence in it, or posts to repair or put in (`also 2 posts` / `plus 2 posts` stay with the quote above).
  const hasFence = (body) => {
    const p = parseSiteNotes(body, hint, () => "x");
    if (p.jobLength > 0) return true;
    return !/^\s*(?:also|plus|and|as well|including|include)\b/i.test(body) && p.items.some((it) => /^(?:Timber fence post replacement|Colorbond fence post repair|Timber gate return post installation|Metal fence post \(repair\)|Metal fence post \(timber fence repair\))$/.test(it.tpl || ""));
  };
  const groups = [];
  let optionSet = null; // the quotes made from one line of options ("butted, lapped & capped, Colorbond"): later sections with no material of their own go in every one
  const before = []; // paragraphs ahead of the first fence
  for (const b of blocks) {
    const own = ownQuoteText(b.body, hint, parseSiteNotes);
    if (own) { groups.push({ title: b.title, service: own }); continue; }
    if (forced.some((f) => f.includes(b.body))) {
      const p = parseSiteNotes(b.body, hint, () => "x");
      const task = TASK_VERB.test(b.body) && !REPAIR_SAID.test(b.body) && !(p.jobLength > 0);
      if (p.items.length && !task) { groups.push({ title: b.title, bodies: [b.body] }); continue; }
      if (task || REPAIR_SAID.test(b.body)) { groups.push({ title: b.title, service: b.body }); continue; }
    }
    if (CUT_RAIL.test(b.body) && !LENGTH_ANYWHERE.test(b.body.replace(/\([^)]*\)/g, " "))) { groups.push({ title: b.title, bodies: [b.body] }); continue; }
    const variants = expandOptions(b.body).flatMap(expandHeights);
    if (optionSet && !STYLE_WORD.test(b.body.toLowerCase()) && expandHeights(b.body).length === 1) { for (const g of optionSet) g.bodies.push(b.body); continue; }
    const host0 = [...groups].reverse().find((g) => g.bodies);
    if (host0 && !hint.material && !STYLE_WORD.test(b.body.toLowerCase()) && /\bgate\b.*\breturn\b|\breturn\b.*\bgate\b/i.test(b.body)) { host0.bodies.push(b.body); continue; }
    const gateChoice = variants.length > 1 && !groups.length && /\bgates?\b/i.test(b.body) && !LENGTH_ANYWHERE.test(b.body);
    if (gateChoice || variants.some((v) => hasFence(v.body))) {
      const made = variants.map((v, i) => ({ title: b.title, bodies: [v.body], option: variants.length > 1, height: v.height, again: i > 0 }));
      groups.push(...made);
      optionSet = variants.length > 1 ? made : null;
      continue;
    }
    const host = [...groups].reverse().find((g) => g.bodies);
    if (host) host.bodies.push(b.body);
    else before.push(b.body);
  }
  if (groups.length === 0) return [{ title: "", ...parseSiteNotes(text, hint, uid) }];
  const firstWithBodies = groups.find((g) => g.bodies);
  if (firstWithBodies) firstWithBodies.bodies.unshift(...before);

  const many = groups.length > 1;
  let quotes = groups.map((g) => {
    if (g.service) {
      let sentence = capital(g.service.replace(/\s+/g, " ").trim());
      if (!/[.!?]$/.test(sentence)) sentence += ".";
      const short = /re-?hang/i.test(sentence) ? "Gate rehang" : sentence.split(" ").slice(0, 4).join(" ").replace(/[.,]$/, "");
      return {
        title: g.title || short,
        items: [{ id: uid(), desc: sentence, qty: 1, rate: 0, unit: "job" }],
        jobLength: "",
        fenceHeight: "",
        jobType: /gate/i.test(sentence) ? "Gates" : "Other",
        summary: [sentence.replace(/\.$/, "")],
        assumptions: [],
        needsPrice: [`${short} — there's no template for this job, so add its price.`],
        remarks: [],
        service: true,
      };
    }
    const parsed = parseSiteNotes(g.bodies.join("\n"), hint, uid);
    const word = capital(styleWord(parsed.jobType));
    const postTitle = parsed.items
      .filter((it) => /^(?:Timber fence post replacement|Colorbond fence post repair|Timber gate return post installation|Metal fence post \(repair\)|Metal fence post \(timber fence repair\))$/.test(it.tpl || ""))
      .map((it) => (it.tpl === "Timber gate return post installation" ? `Gate return ${Number(it.qty) === 1 ? "post" : "posts"}` : `${it.qty} ${Number(it.qty) === 1 ? "post" : "posts"} repair`))
      .join(" + ");
    const newPost = parsed.items.some((it) => it.tpl === RAIL_POST) ? "New Colorbond post" : "";
    const auto = newPost && !parsed.jobLength ? newPost : parsed.jobLength ? `${parsed.jobLength}m${word ? ` ${word}` : ""}` : postTitle;
    // (the boundary is on each line already; the quote is named after it when every fence line in it is for the same one)
    const bs = parsed.boundaries || [];
    const boundary = bs.length && bs.every((b) => b && b === bs[0]) ? bs[0] : "";
    const autoTitle = boundary ? `${capital(boundary)}${auto ? ` — ${auto}` : ""}` : auto;
    const tall = g.height ? `${g.height}m high` : "";
    const title = g.title ? [g.title, g.option && word, tall].filter(Boolean).join(" — ") : many || boundary ? [autoTitle, tall].filter(Boolean).join(" ") : "";
    return { title, again: !!g.again, ...parsed, palingSide: detectFacing(g.bodies.join("\n")), source: g.bodies.join("\n") };
  });

  // A big job (this lead's notes add up to BIG_JOB_METRES or more of fence) gets $5 a metre off the fence price, so a 114m lapped and capped
  // job is $190/m instead of $195/m. Only the new fence lines (not removal, gates or extras).
  const totalMetres = quotes.reduce((s, q) => s + (q.service || q.again ? 0 : Number(q.jobLength) || 0), 0); // (price options for the same fence count once)
  if (totalMetres >= BIG_JOB_METRES) {
    for (const q of quotes) {
      if (q.service) continue;
      let cut = false;
      q.items = q.items.map((it) => {
        if (String(it.unit) !== "m" || !/^Supply and installation of .* (?:fence|gate return)/.test(it.desc || "") || !(Number(it.rate) > BIG_JOB_OFF)) return it;
        const tpl = JOB_TEMPLATES.find((x) => x.label === it.tpl);
        if (tpl && Number(it.rate) !== Number(tpl.rate)) return it; // a price you wrote in the notes stays as written
        cut = true;
        return { ...it, rate: Number(it.rate) - BIG_JOB_OFF };
      });
      if (cut) q.assumptions = [...(q.assumptions || []), `Big job (${Math.round(totalMetres * 10) / 10}m of fence in total): $${BIG_JOB_OFF} a metre off the fence price.`];
    }
  }
  if (declared && quotes.length !== declared && quotes[0]) {
    quotes[0].assumptions = [...(quotes[0].assumptions || []), `Your notes say ${declared} quote${declared === 1 ? "" : "s"} but I made ${quotes.length}: check the notes (one quote per paragraph, or one per line under the "${declared} quotes" line).`];
  }
  const signature = (q) => `${q.title}|${q.items.map((i) => `${i.qty} ${i.desc}`).join("|")}`;
  const offered = new Set();
  quotes = quotes.filter((q, i) => {
    const key = signature(q);
    if (groups[i].option) { if (offered.has(key) || quotes.some((o, j) => j !== i && !groups[j].option && signature(o) === key)) return false; offered.add(key); }
    return true;
  });
  return quotes;
}

export const BIG_JOB_METRES = 50; // total fence length from where the discount applies
export const BIG_JOB_OFF = 5; // dollars off per metre (ex GST)

// ---------- repairs from a hipages enquiry ----------
// A hipages repair enquiry ("2 panels are leaning back… Approximate length of fence: Less than 15 m. Type of fencing job: Repair existing fence") gives an
// ESTIMATED range of metres for the fence, not a length to quote: it must never become a new fence line (15m of fence for 2 leaning panels). So for a
// repair with no other length in the notes, the estimate and the "Type of fencing job" answer are left out, "a new pole/post" becomes one post to replace
// (with what they said printed on the line), and anything else is a line to price by hand.
const LENGTH_ANYWHERE = /\d+(?:\.\d+)?\s*(?:m|mtrs?|metres?|meters?|lm)\b/i;
export function prepareRepair(text, hint = {}) {
  const raw = String(text || "");
  const asksRepair = /\brepair(?:s|ing)?\b|\bleaning\b|\bstraighten\b|\bsagging\b/i.test(raw) && !/\b(?:replace\s+(?:the\s+)?(?:fence|whole)|replacing|new\s+fence|install|supply|pull\s+down|knock\s+down)\b/i.test(raw);
  const repair = asksRepair || /^repairs?$/i.test(hint.jobType || "");
  if (!repair) return { text: raw, repair: false };
  const rest = raw.replace(/^[ \t]*approximate length[^\n]*$/gim, "");
  if (LENGTH_ANYWHERE.test(rest)) return { text: raw.replace(/^[ \t]*type of fencing job\s*:[^\n]*$/gim, ""), repair: true, noLength: false }; // a real length was written: keep it
  let work = rest.replace(/^[ \t]*type of fencing job\s*:[^\n]*$/gim, "").replace(/\n{3,}/g, "\n\n").trim();
  // what they said, in the quote's voice ("my backyard fence" -> "the backyard fence"), first paragraph only
  const first = (work.split(/\n\s*\n|\n/).find((l) => l.trim()) || "").replace(/\b(?:my|our)\b/gi, "the").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");
  let pole = false;
  // "most likely put in new pole" / "will need a new post": one post to replace (the count is checked on site)
  if (/\b(?:new|replace|replacing|replacement)\s+(?:a\s+|the\s+)?(?:pole|post)s?\b|\b(?:pole|post)s?\s+(?:needs?|to be)\s+(?:replac|chang)/i.test(work) && !/\b\d+\s*(?:new\s+)?(?:poles?|posts?)\b/i.test(work)) {
    pole = true;
    work = `${work}\n1 post to replace`; // (what they said stays in the draft panel, not on the quote: it's their wording, with their typos)
  }
  return { text: work, repair: true, noLength: true, pole, first, straighten: /straighten|dig|rocks?|lean/i.test(raw) };
}

// "timber/colorbond" asks for a price in each, the same as "timber or colorbond". Not when it's the old fence being taken out
// ("removal of timber/colorbond fence"), and "lapped/capped" or "timber/paling" is one kind of fence written two ways.
const SLASH_CHOICE = new RegExp(`(${STYLE_PHRASE})\\/\\s*(${STYLE_PHRASE})`, "gi");
const family = (s) => (/colou?rbond|steel/i.test(s) ? "colorbond" : /alumin|slat/i.test(s) ? "aluminium" : "timber");
function slashChoices(text) {
  return String(text || "").split("\n").map((line) => line.replace(SLASH_CHOICE, (all, a, b, at, whole) => {
    const different = family(a) !== family(b) || (/butted/i.test(a) && /lapp/i.test(b)) || (/lapp/i.test(a) && /butted/i.test(b));
    const before = whole.slice(0, at);
    const rest = whole.slice(at + all.length);
    const oldFence = /\b(?:removal\s+of|remov(?:e|ing)|old|existing|current)\s+(?:the\s+)?(?:old\s+|existing\s+)?$/i.test(before) || (/\bremoval\s+$/i.test(before) && /^\s*fence\b/i.test(rest)) || /^\s*(?:fence\s+)?remov/i.test(rest);
    return different && !oldFence ? `${a.trim()} or ${b}` : all;
  })).join("\n");
}

const emptyJob = () => ({ title: "", items: [], jobLength: "", fenceHeight: "", jobType: null, summary: [], assumptions: [], needsPrice: [], remarks: [] });
const PART_REBUILD = /\bneeds?\s+(?:some\s+)?new\s+posts?\b[^.\n]*\bsection|\bsection\s+(?:needs?\s+)?(?:to\s+be\s+)?(?:re-?built|rebuild)/i;

export function parseSiteJobs(text, hintIn = {}, uid = () => Math.random().toString(36).slice(2, 10)) {
  // every quote's removal line says what's actually coming out: fence, gate, gate return (lib/removalWording.js)
  return draftJobs(text, hintIn, uid).map((q) => ({ ...q, items: describeRemovals(q.items, { oldGate: OLD_GATE.test(q.source || "") }) }));
}
// "remove old fence and gate", "old gate": there's a gate coming out even if no new one is quoted
const OLD_GATE = /\b(?:remov\w*(?:\s+of)?|old|existing)\s+(?:(?:the|old|existing)\s+){0,2}(?:(?:timber|colou?rbond|steel)\s+)?(?:fence\s*(?:and|&|\+)\s*)?gates?\b(?!\s+(?:return|post))/i;

function draftJobs(text, hintIn, uid) {
  const raw = String(text || "");
  // "thanks for fixing the fence today": nothing to quote
  if (/\bthanks?\s+(?:you\s+)?(?:so much\s+|again\s+)?for\s+(?:fixing|doing|building|installing|finishing)\b/i.test(raw) && !LENGTH_ANYWHERE.test(raw)) return [emptyJob()];
  // a client's long specification ("please send an itemised quote for a hybrid perimeter fence package…") can't be guessed line by line
  if (/\bitemi[sz]ed quote\b/i.test(raw) && raw.length > 500) return [emptyJob()];
  // "a 52 metre fence that needs new posts and a section rebuilt": a repair to look at, not 52m of new fence
  if (PART_REBUILD.test(raw)) {
    const said = (raw.split(/\n/).find((l) => PART_REBUILD.test(l)) || "").replace(/\b(?:we|i)\s+h(?:a)?ve\b/i, "").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "");
    return [{ ...emptyJob(), jobType: "Repairs", items: [{ id: uid(), desc: "Repair of the existing fence: new posts and a section of the fence rebuilt.", qty: 1, rate: 0, unit: "job" }], summary: ["Fence repair"], needsPrice: ["Fence repair — check how many posts and how long the section is, then add your price."], remarks: said ? [`They said: ${said.slice(0, 220)}`] : [], service: true }];
  }
  text = slashChoices(text);
  // a heading that offers both ("Timber/colorbond" above the measurements) prices everything under it once in each
  const lines = text.split("\n");
  const first = lines.findIndex((l) => l.trim());
  const choice = first >= 0 && lines[first].length <= 70 && !/\d/.test(lines[first]) && lines.slice(first + 1).join("").trim() ? OPTION.exec(lines[first]) : null;
  if (choice) return [choice[1], choice[2]].flatMap((m) => parseSiteJobs([...lines.slice(0, first), m.trim(), ...lines.slice(first + 1)].join("\n"), hintIn, uid));
  const heading = headingMaterial(text);
  const hint = heading.material ? { ...hintIn, material: heading.material, lapped: heading.lapped } : hintIn;
  const pre = prepareRepair(heading.rest, hint);
  // paragraphs made only of post repairs with their own sizes ("8 hardwood posts @2.7 (900 deep) cut existing posts repair") are their own repair quote
  const postQuotes = [];
  const keep = [];
  for (const p of String(pre.text || "").split(/\n\s*\n/)) {
    const ls = p.split("\n").map((x) => x.trim()).filter(Boolean);
    if (ls.length && ls.every(isPostRepairLine)) { const pq = postRepairQuote(ls, uid); pq.title = pq.summary.join(" + "); postQuotes.push(pq); } else keep.push(p);
  }
  // (a repair-only description with no length is left as written: it is handled below)
  const apart = pre.repair && pre.noLength ? { text: keep.join("\n\n"), forced: [] } : separateJobs(keep.join("\n\n"));
  const core = apart.text;
  const quotes = [...(core.trim() ? parseSiteJobsCore(core, hint, uid, apart.forced) : []), ...postQuotes];
  // (the heading belongs to every quote's own notes)
  if (heading.material) { const head = String(text || "").split("\n").find((l) => l.trim()) || ""; for (const q of quotes) if (q.source) q.source = `${head.trim()}\n${q.source}`; }
  if (!quotes.length) return parseSiteJobsCore(pre.text, hint, uid);
  if (!pre.repair || !pre.noLength) return quotes;
  // (a "retaining wall" mentioned as background in a repair — "a new retaining wall has been installed" — isn't a retaining wall to quote)
  for (const q of quotes) {
    q.items = (q.items || []).filter((it) => !/^Retaining wall/i.test(it.desc || ""));
    q.needsPrice = (q.needsPrice || []).filter((t) => !/^Retaining wall/i.test(t));
    q.summary = (q.summary || []).filter((t) => !/^Retaining wall/i.test(t));
  }
  const have = quotes.some((q) => q.items && q.items.length > 0);
  if (!have) {
    // nothing the builder knows how to price: one line with what they described (short ones only: a long paragraph isn't quote wording), to be priced by hand
    const said = pre.first && pre.first.length <= 140 ? `: ${pre.first.charAt(0).toLowerCase()}${pre.first.slice(1)}` : "";
    const sentence = `Repair of the existing fence${said}.`;
    return [{
      title: "", items: [{ id: uid(), desc: sentence, qty: 1, rate: 0, unit: "job" }], jobLength: "", fenceHeight: "", jobType: "Repairs",
      summary: ["Fence repair"], assumptions: [], needsPrice: ["Fence repair — there's no template for this job, so check the wording and add its price."], remarks: [], service: true,
    }];
  }
  const q = quotes[0];
  q.jobType = "Repairs";
  if (pre.first) q.remarks = [...(q.remarks || []), `They said: ${pre.first.slice(0, 220)}`];
  q.assumptions = [...(q.assumptions || [])];
  if (pre.pole) q.assumptions.push("They mentioned a new post (pole), so one post is quoted: check on site and change the number or remove it.");
  if (pre.straighten) q.needsPrice = [...(q.needsPrice || []), "Straightening the leaning panels and digging out anything against the fence isn't a line yet: add one with your price if you're charging for it."];
  q.assumptions.push("hipages only gave an estimated length for the fence (not used: this is a repair).");
  return quotes;
}

// ---------- two jobs written together ----------
// "…and a separate quote to repair the timber fence", "another quote for…": a new quote starts where you say so. And a repair written beside
// a new fence ("49m Colorbond inc removal" then "5 posts repair") is its own quote, never an extra line on the fence.
const NEW_QUOTE = /(?:^|[ \t.,;&+]+)(?:(?:and|also|plus|then|with|as well as)[ \t,]+)*(?:(?:i|they|he|she)?[ \t]*(?:also[ \t]+)?(?:wants?|needs?|would like)[ \t]+)?(?:an?[ \t]+)?(?:separate|seperate|second|2nd|another|different|extra)[ \t]+quote\b[ \t]*(?:(?:to|for|on|of)\b|[:\-–])?[ \t]*/gim;
const SAID_AFTER = /[ \t,(-]+(?:(?:as|in)[ \t]+)?(?:an?[ \t]+)?(?:separate|seperate|own)[ \t]+quote[ \t).]*$/i;
const REPAIR_SAID = /\brepair\w*\b|\bback\s+(?:to\s+)?level\b|\blevel\s+again\b/i;
const REPAIR_OF = /(?:\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s*x?\s+(?:[a-z]+\s+){0,3}?(?:posts?|poles?|panels?|sheets?|rails?|palings?)\b)|\b(?:metal|steel|hardwood)\s+(?:fence\s+)?posts?\b|\brepair\w*\s+(?:(?:to|on|of|the|their|existing|timber|colou?rbond|paling|pine)\s+){0,4}fence\b|\b(?:timber|colou?rbond|paling|pine)\s+fence\s+repair/i;
const isRepairJob = (t) => REPAIR_SAID.test(t) && REPAIR_OF.test(t);
const isNewRun = (t) => !REPAIR_SAID.test(t) && [...t.matchAll(/(?<![\d.])(\d+(?:\.\d+)?)\s*(?:m|mtrs?|metres?|meters?|lm)\b/gi)].some((m) => Number(m[1]) >= 3) && /colou?rbond|timber|paling|lapped|butted|slat|alumin|fence|@|removal/i.test(t);
// -> { text, forced }: forced = paragraphs that are a quote of their own
export function separateJobs(text) {
  const forced = [];
  // "metal posts x5" -> "5 metal posts"
  let t = String(text || "").replace(/\b((?:(?:metal|steel|hardwood|timber)[ \t]+)?posts)[ \t]*x[ \t]*(\d{1,2})\b/gi, "$2 $1");
  t = t.split("\n").map((l) => {
    const head = l.replace(SAID_AFTER, "");
    if (!SAID_AFTER.test(l) || !head.trim()) return l;
    const parts = head.split(/(?<=[.;,])[ \t]+|[ \t]+(?=(?:and|plus|also)\s)/i);
    let mine = parts.pop().replace(/^(?:and|plus|also)\s+/i, "");
    const rest = parts.join(" ");
    if (/\bgate\b/i.test(mine) && !/colou?rbond|steel|timber|paling|alumin|slat/i.test(mine) && /colou?rbond/i.test(rest) && !/timber|paling/i.test(rest)) mine = `Colorbond ${mine}`;
    return `${parts.join(" ").replace(/[,;\s]+$/, "")}\n\n\u0001${mine}\n\n`;
  }).join("\n");
  t = t.split(/\n\s*\n/).map((para) => {
    const flat = para.replace(/\s+/g, " ").trim();
    return OWN_QUOTE.test(flat) && !isNewRun(flat) && !isRepairJob(flat.replace(OWN_QUOTE, "")) ? para : para.replace(NEW_QUOTE, "\n\n\u0001");
  }).join("\n\n");
  const out = [];
  for (const para of t.split(/\n\s*\n/)) {
    if (!para.trim()) continue;
    if (para.includes("\u0001")) { const p = para.replace(/\u0001/g, "").trim(); if (p) { forced.push(p); out.push(p); } continue; }
    const lines = para.split("\n");
    const clauses = (l) => l.split(/(?<=[.;,])[ \t]+|[ \t]+(?=(?:and|plus|also)\s)/i);
    if (!lines.some((l) => clauses(l).some(isNewRun))) { out.push(para); continue; }
    const stay = [], repair = [];
    for (const l of lines) {
      const cs = clauses(l);
      if (!cs.some(isNewRun)) { (isRepairJob(l) ? repair : stay).push(l); continue; }
      if (!isRepairJob(cs.filter((c) => !isNewRun(c)).join(" "))) { stay.push(l); continue; }
      const mine = (c) => !isNewRun(c) && (REPAIR_SAID.test(c) || /\bposts?\b/i.test(c));
      stay.push(cs.filter((c) => !mine(c)).join(" ").replace(/[,;\s]+$/, ""));
      repair.push(cs.filter(mine).join(" ").replace(/^(?:and|plus|also)\s+/i, ""));
    }
    if (!repair.length) { out.push(para); continue; }
    if (stay.join("").trim()) out.push(stay.join("\n"));
    const own = repair.join("\n").trim();
    forced.push(own);
    out.push(own);
  }
  return { text: out.join("\n\n"), forced };
}

// ---------- post repair lines with their own sizes ----------
// "4 hardwood sleeper posts 0.8m each repair" (retaining wall posts) and "8 hardwood posts @2.7 (900 deep) cut existing posts repair" are
// POSTS to repair, with sizes: 0.8m, 2.7m and 900 deep are the post and its footing, never metres of new fence. A paragraph made only of lines like
// these is its own repair quote. (A bare "8 posts" or "2 posts on the colorbond fence" is still handled by the normal builder.)
const WORD_N = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const POST_COUNT = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:[a-z-]+\s+){0,3}?posts?\b/i;
const FENCE_WORDS = /\b(?:paling|palings|lapped|butted|slat|slats|alumin\w*|colou?rbond|chain\s*wire|gate)\b/i;
export function isPostRepairLine(line) {
  const s = String(line || "");
  if (!POST_COUNT.test(s) || FENCE_WORDS.test(s)) return false;
  const sleeper = /\bsleeper\b/i.test(s);
  const dims = /@\s*\d|\b\d+(?:\.\d+)?\s*m\b|\b\d{3,4}\s*(?:mm)?\s*deep\b|\bcut\b/i.test(s);
  return sleeper || dims;
}
export function postRepairQuote(lines, uid = () => Math.random().toString(36).slice(2, 10)) {
  const items = [], needsPrice = [], assumptions = [], summary = [];
  for (const raw of lines) {
    const s = String(raw).replace(/\s+/g, " ").trim();
    const m = POST_COUNT.exec(s);
    const qty = /^\d+$/.test(m[1]) ? Number(m[1]) : WORD_N[m[1].toLowerCase()] || 1;
    const sleeper = /\bsleeper\b/i.test(s);
    // sizes: "@2.7", "2.7m", "0.8m each" = the post's length; "(900 deep)" / "900mm deep" = the footing
    const len = /@\s*(\d(?:\.\d+)?)/.exec(s)?.[1] || /(\d(?:\.\d+)?)\s*m\b/i.exec(s)?.[1] || "";
    const depth = /(\d{3,4})\s*(?:mm)?\s*deep/i.exec(s)?.[1] || "";
    if (sleeper) {
      const t = template("Hardwood sleeper post replacement (retaining wall)");
      const it = line(uid, t, qty);
      it.desc = `${t.desc.replace(/\.$/, "")}${len ? `, ${len} metres each` : ""}.`;
      it.desc = postWording(it.desc, qty);
      items.push(it);
      assumptions.push(`Retaining wall sleeper posts are priced at $${t.rate} each: change it if this one is different.`);
      summary.push(`${qty} hardwood sleeper post${qty === 1 ? "" : "s"} (retaining wall)`);
    } else if (/\b(?:metal|steel)\b/i.test(s)) {
      const t = template(metalPostLabel(s.toLowerCase(), lines.join(" "), "timber"));
      const it = line(uid, t, qty);
      it.desc = postWording(depth ? t.desc.replace("600mm deep", `${depth}mm deep`) : t.desc, qty);
      items.push(it);
      summary.push(`${qty} metal post${qty === 1 ? "" : "s"} repair`);
    } else {
      const t = template("Timber fence post replacement");
      const it = line(uid, t, qty);
      let d = t.desc;
      if (len) d = d.replace(/\b2\.4 metres high\b\s*/, "").replace(/\bhardwood fence post/, `${len} metre long hardwood fence post`);
      if (depth) d = d.replace("600mm deep", `${depth}mm deep`);
      if (/\bcut\b/i.test(s)) d = `${d.replace(/\s+$/, "")} The existing post${qty === 1 ? "" : "s"} will be cut off.`;
      it.desc = postWording(d, qty);
      items.push(it);
      assumptions.push("Priced like a standard hardwood post replacement ($" + t.rate + " each): change the price if the longer posts or deeper footings cost more.");
      summary.push(`${qty} hardwood post${qty === 1 ? "" : "s"} repair`);
    }
  }
  return { title: "", items, jobLength: "", fenceHeight: "", jobType: "Repairs", summary, assumptions, needsPrice, remarks: [], service: false, postRepair: true };
}
