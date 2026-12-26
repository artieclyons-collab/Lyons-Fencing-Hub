// When the job length or fence height on a quote changes (typically on a duplicate), the rest of the quote follows:
//   - the length: lines priced per metre that were at the old length move to the new one, and the "longer or shorter than 26m" note
//   - the height: a fence line swaps to the matching template for the new height (same style, raked, lapped, sleeper),
//     with its wording and rate, and the sleeper note is added or removed
// Anything you've edited yourself (a changed rate or description, a different quantity) is left alone and mentioned.
import { JOB_TEMPLATES } from "./constants";
import { pickFence } from "./siteNotes";
import { SLEEPER_NOTE, BITUMEN_NOTE, CB_CAPS_NOTE, CB_COLOUR_NOTE, CB_PROFILE_NOTE, suggestedNotes, saysMetalPost, HARDWOOD_POST } from "./logic";
import { palingSide, setPalingSide, SIDE_UNCONFIRMED } from "./palingSide";
import { removalParts, withRemovalWording } from "./removalWording";

const byLabel = (label) => JOB_TEMPLATES.find((t) => t.label === label);
const isFenceLine = (it) => /fence installation/i.test(it.tpl || "");
const flagsOf = (label) => ({
  style: /colou?rbond/i.test(label) ? "colorbond" : "timber",
  raked: /^raked/i.test(label),
  stepped: /^stepped/i.test(label),
  lapped: /lapped|good neighbour/i.test(label),
  goodNeighbour: /good neighbour/i.test(label),
  sleeper: /sleeper/i.test(label),
});
const near = (h, target) => Math.abs(h - target) < 0.06;

// form: the quote as it is now. change: { jobLength?, fenceHeight?, oldLength?, oldHeight? } — oldLength/oldHeight are the last
// real values (the field may have been cleared while typing). -> { patch, changes[], warnings[] } where patch is what to merge into the form.
export function adjustForDimensions(form, change) {
  let items = (form.items || []).map((it) => ({ ...it }));
  let notes = String(form.notes || "");
  const changes = [];
  const warnings = [];

  if (change.jobLength !== undefined) {
    const next = Number(change.jobLength) || 0;
    const prev = Number(change.oldLength) || 0;
    // The standard "…longer or shorter than 26m" sentence always follows the job length, even when the number in it was already
    // out of step (a quote copied before its notes were kept in line, or typed over by hand).
    if (next > 0) {
      const re = /(longer or shorter than )(\d+(?:\.\d+)?)m/g;
      const fixed = notes.replace(re, (m, lead, n) => (Number(n) === next ? m : `${lead}${next}m`));
      if (fixed !== notes) { notes = fixed; changes.push("the length in the notes"); }
    }
    if (next > 0 && prev > 0 && next !== prev) {
      let moved = 0;
      let kept = 0;
      items = items.map((it) => {
        if (it.unit !== "m") return it;
        if (Number(it.qty) === prev) { moved++; return { ...it, qty: next }; }
        kept++;
        return it;
      });
      if (moved) changes.push(`${moved} line${moved === 1 ? "" : "s"} per metre now ${next}m (was ${prev}m)`);
      if (kept) warnings.push(`${kept} per-metre line${kept === 1 ? " has" : "s have"} a quantity you set yourself, so I left ${kept === 1 ? "it" : "them"} alone.`);
      if (notes.includes(`${prev}m`)) {
        notes = notes.split(`${prev}m`).join(`${next}m`);
        if (!changes.includes("the length in the notes")) changes.push("the length in the notes");
      }
    }
  }

  if (change.fenceHeight !== undefined) {
    const h = Number(change.fenceHeight) || 0;
    const prevH = Number(change.oldHeight) || 0;
    const known = near(h, 1.8) || near(h, 2) || near(h, 2.1);
    if (h > 0 && h !== prevH) {
      if (!known) {
        if (h >= 1.2) warnings.push(`I don't have a fence template for ${h}m, so the lines are as they were.`);
      } else {
        items = items.map((it) => {
          if (!isFenceLine(it)) return it;
          if (/alumin/i.test(it.tpl || "")) {
            warnings.push("Aluminium slat fencing only has a 1.8m template, so that line is as it was — check the height, slat count and rate.");
            return it;
          }
          const old = byLabel(it.tpl);
          const pick = pickFence({ ...flagsOf(it.tpl), height: h });
          const t = byLabel(pick.label);
          if (pick.note) { warnings.push(`There's no ${h}m template for "${it.tpl}", so that line is as it was — check its wording and rate.`); return it; }
          if (!t || t.label === it.tpl) return it;
          // A line with a rate you changed, or a lot of extra wording of your own, isn't swapped for the template's.
          // (Older wording that's simply out of date is fine: it's refreshed to the current template's.)
          if (old && (Number(it.rate) !== Number(old.rate) || String(it.desc || "").length > old.desc.length + 80)) {
            warnings.push(`"${it.tpl}" has a rate or wording you changed, so I didn't swap it to ${t.label}.`);
            return it;
          }
          changes.push(`${it.tpl} → ${t.label}`);
          const desc = /\bgate return\b/i.test(it.desc || "") ? t.desc.replace(/ fence at /, " gate return at ") : t.desc;
          return { ...it, desc, rate: t.rate, tpl: t.label, unit: t.unit };
        });
        const hasSleeper = items.some((it) => /sleeper/i.test(it.desc || ""));
        if (hasSleeper && !notes.includes(SLEEPER_NOTE)) {
          notes = [notes.trim(), SLEEPER_NOTE].filter(Boolean).join("\n");
          changes.push("the sleeper note added");
        } else if (!hasSleeper && notes.includes(SLEEPER_NOTE)) {
          notes = notes.split("\n").filter((l) => l.trim() !== SLEEPER_NOTE).join("\n");
          changes.push("the sleeper note removed");
        }
      }
    }
  }

  const patch = { items, notes };
  return { patch, changes, warnings };
}

// The materials list for a quote as it stands now (style from the job type, length/height from the quote, raked/lapped/gates from its lines).
export function materialsInputs(form) {
  const items = form.items || [];
  const style = /alumin/i.test(form.jobType || "") ? "aluminium" : /colou?rbond/i.test(form.jobType || "") ? "colorbond" : /timber/i.test(form.jobType || "") ? "timber" : null;
  // How deep the holes are, if the quote says so ("900mm deep concrete footings due to the sand"): the deepest mention counts.
  const text = `${items.map((it) => it.desc || "").join(" ")} ${form.notes || ""}`;
  const depths = [...text.matchAll(/(\d{3,4})\s*mm\s+deep/gi)].map((m) => Number(m[1])).filter((d) => d >= 600 && d <= 1500);
  return {
    style,
    holeDepth: depths.length ? Math.max(...depths) : 600,
    timberStyle: items.some((it) => /lapped|good neighbour/i.test(it.tpl || "")) ? "lapped" : "butted",
    length: form.jobLength,
    height: form.fenceHeight || "1.8",
    slatWidth: items.some((it) => /alumin/i.test(it.tpl || "") && /90mm/i.test(it.tpl || "")) ? 90 : 65,
    gateWidth: items.some((it) => /alumin/i.test(it.tpl || "") && /1720/.test(it.tpl || "")) ? 1.7 : 1,
    raked: items.some((it) => /^raked/i.test(it.tpl || "")),
    sleeper: items.some((it) => /fence installation/i.test(it.tpl || "") && /sleeper/i.test(`${it.tpl || ""} ${it.desc || ""}`)),
    gates: items.filter((it) => /gate/i.test(it.tpl || it.desc || "") && it.unit !== "m").reduce((n, it) => n + (Number(it.qty) || 0), 0),
  };
}

// ---------- you reword, add or remove a line ----------
// Everything that was there because of the old wording follows: the hub's own standard sentences in the notes, the kind of post line it
// counts as (for the materials cost), and the job type when the fence changes material. Anything you typed yourself is never touched,
// and your prices are left as they are.
const METAL_TIMBER = "Metal fence post (timber fence repair)";
const fenceMaterial = (items) => {
  const said = new Set((items || []).filter((it) => it.unit === "m" && /\bfence\b/i.test(it.desc || "") && !/^\s*remov|^\s*digging/i.test(it.desc || ""))
    .map((it) => (/colou?rbond/i.test(it.desc) ? "Colorbond" : /paling|timber fence/i.test(it.desc) ? "Timber fencing" : "other")));
  return said.size === 1 ? [...said][0] : "";
};
const NOTE_NAMES = [[BITUMEN_NOTE, "bitumen paint"], [SLEEPER_NOTE, "sleeper"], [CB_CAPS_NOTE, "post caps"], [CB_COLOUR_NOTE, "colour"], [CB_PROFILE_NOTE, "profile"]];
const noteName = (n) => NOTE_NAMES.find(([x]) => x === n)?.[1] || (/posts \(100x75mm\)/.test(n) ? "hardwood posts" : /^Timber fence palings/.test(n) ? "timber sizes" : /Australian made/.test(n) ? "genuine Colorbond" : /^Concrete/.test(n) ? "concrete" : /^Metal fence posts are/.test(n) ? "metal post size" : /warranty/i.test(n) ? "warranty" : /palings/i.test(n) ? "paling side" : /price per post|rate per metre/.test(n) ? "final price" : "standard");
const named = (list) => [...new Set(list.map(noteName))].join(", ");

// -> { patch: { items, notes, jobType } | null, changes[], warnings[] }
export function followLines(form, prevItems) {
  const changes = [];
  const warnings = [];
  let typeChanged = false;
  let screws = false;
  const old = new Map((prevItems || []).map((it) => [it.id, it.desc]));
  let items = (form.items || []).map((line) => {
    if (old.get(line.id) === line.desc) return line;
    // what goes into the new post follows what the post is made of
    let it = line;
    const into = (from, to) => {
      const desc = String(it.desc || "").replace(new RegExp(`${from}(?= will be screwed into the new)`, "i"), to);
      if (desc !== it.desc) { it = { ...it, desc }; screws = true; changes.push(`the screws now say ${to}`); }
    };
    if (saysMetalPost(it)) into("\\d{2,3}mm (?:galvanised )?batten screws", "100mm metal tek screws");
    else if (HARDWOOD_POST.test(it.desc || "")) into("\\d{2,3}mm metal tek screws", "75mm galvanised batten screws");
    const metal = it.tpl === "Timber fence post replacement" && saysMetalPost(it);
    const hard = it.tpl === METAL_TIMBER && HARDWOOD_POST.test(it.desc || "");
    if (!metal && !hard) return it;
    typeChanged = true;
    const t = byLabel(metal ? METAL_TIMBER : "Timber fence post replacement");
    changes.push(metal ? "now counted as metal posts for the materials cost" : "now counted as hardwood posts for the materials cost");
    if (Number(it.rate) !== Number(t.rate)) warnings.push(`I left the price at $${it.rate} a post. Your usual ${metal ? "metal" : "hardwood"} post price is $${t.rate}.`);
    return { ...it, tpl: t.label };
  });
  // a gate or gate return added or taken off (or a removal line just put in): the removal line says what's coming out now
  let removal = false;
  const parts = removalParts(items);
  const sameParts = String(removalParts(prevItems)) === String(parts);
  items = items.map((line) => {
    if (old.has(line.id) && (sameParts || old.get(line.id) !== line.desc)) return line;
    const next = withRemovalWording(line, parts);
    if (next !== line) { removal = true; changes.push(`the removal line now says "${next.desc.replace(/^Removal and disposal of existing |\.$/g, "")}"`); }
    return next;
  });
  const was = fenceMaterial(prevItems), now = fenceMaterial(items);
  let jobType = form.jobType;
  if (was && now && was !== now && was === form.jobType && now !== "other") {
    jobType = now;
    changes.push(`job type is now ${now}`);
  }
  const before = suggestedNotes(form.jobType, form.jobLength, prevItems);
  const after = suggestedNotes(jobType, form.jobLength, items);
  const lines = String(form.notes || "").split("\n");
  const has = (n) => lines.some((l) => l.trim() === n);
  const drop = before.filter((n) => !after.includes(n) && has(n));
  // (only what this change brings in: a note you deleted yourself doesn't come back)
  const add = String(form.notes || "").trim() ? after.filter((n) => !before.includes(n) && !has(n) && !(/^Palings side/.test(n) && palingSide(form.notes))) : [];
  const kept = lines.filter((l) => !drop.includes(l.trim()));
  // a new note goes where it belongs among the standard ones, not just on the end
  for (const n of add) {
    const at = kept.findIndex((l) => after.indexOf(l.trim()) > after.indexOf(n));
    kept.splice(at < 0 ? kept.length : at, 0, n);
  }
  let notes = kept.join("\n").replace(/^\n+|\n+$/g, "");
  // no palings on the quote any more: the line saying which side they face goes too
  if (before.includes(SIDE_UNCONFIRMED) && !after.includes(SIDE_UNCONFIRMED) && palingSide(notes)) { notes = setPalingSide(notes, ""); drop.push(SIDE_UNCONFIRMED); }
  if (drop.length) changes.push(`notes taken out: ${named(drop)}`);
  if (add.length) changes.push(`notes added: ${named(add)}`);
  if (!drop.length && !add.length && !typeChanged && !screws && !removal && jobType === form.jobType) return { patch: null, changes: [], warnings: [] };
  return { patch: { items, notes, jobType }, changes, warnings };
}
