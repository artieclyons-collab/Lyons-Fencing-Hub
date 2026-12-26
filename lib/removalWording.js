// The removal line names what's actually coming out: "fence", "gate", "gate and gate return", "fence and gate"…
// Worked out from the other lines on the quote. Only the standard removal wording is rewritten: a line you've worded your own way is left alone.

const STANDARD = /^(Removal and disposal of existing )((?:double lapped and capped paling timber |timber and chain wire |chain wire |timber |colorbond |wire |pool )?)((?:fence return|gate returns?|fence|gates?)(?:(?:, and |, | and )(?:fence return|gate returns?|fence|gates?|sleepers))*)((?: (?:along|on|next to) [^.]*?)?)(\.?)$/i;

const firstSentence = (d) => String(d || "").replace(/(\d)\.(\d)/g, "$1_$2").replace(/future fence/gi, "").split(".")[0];
const NEW_GATE = /^(?:supply and install\w*|supplied and installed|installation of)\b(?:(?!\b(?:fence|from|along|next|post|latch|lokk\w*)\b)[^.])*?\bgates?\b(?!\s+(?:return|post|latch))/i;
const isRemovalLine = (it) => STANDARD.test(String(it?.desc || "").trim());
const isNewWork = (it) => !/^\s*(?:remov|digging|jackhammer)/i.test(it?.desc || "");

// -> ["fence", "gate", "gate return"] (what the old stuff is), or null when the quote gives nothing to go on
export function removalParts(items, { oldGate = false } = {}) {
  const work = (items || []).filter((it) => isNewWork(it));
  const gates = work.filter((it) => it.unit !== "m" && NEW_GATE.test(firstSentence(it.desc)));
  const returns = work.filter((it) => it.unit === "m" && /\bgate returns?\b/i.test(firstSentence(it.desc)));
  const fences = work.filter((it) => it.unit === "m" && !returns.includes(it) && /\b(?:fence|fencing)\b/i.test(firstSentence(it.desc)));
  const gateCount = gates.reduce((n, it) => n + (Number(it.qty) || 1), 0);
  const gateSpan = gates.reduce((n, it) => n + (Number(it.qty) || 1) * (Number(/(\d(?:\.\d+)?)\s*m\s+wide/i.exec(it.desc)?.[1]) || (/double|driveway/i.test(it.desc) ? 1.8 : 1)), 0);
  const returnLength = returns.reduce((n, it) => n + (Number(it.qty) || 0), 0);
  const removed = (items || []).filter(isRemovalLine).reduce((n, it) => n + (Number(it.qty) || 0), 0);
  // more coming out than the gate and its returns could cover: there's fence in it too
  const fence = fences.length > 0 || removed > gateSpan + returnLength + 1;
  const gate = gates.length > 0 || oldGate;
  if (!gate && !returns.length) return fences.length ? ["fence"] : null;
  return [
    ...(fence ? ["fence"] : []),
    ...(gate ? [gateCount > 1 ? "gates" : "gate"] : []),
    ...(returns.length ? [returns.length > 1 || returns.some((it) => /\bgate returns\b/i.test(it.desc)) ? "gate returns" : "gate return"] : []),
  ];
}

const list = (words) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);

export function withRemovalWording(item, parts) {
  const m = parts && STANDARD.exec(String(item?.desc || "").trim());
  if (!m) return item;
  const [, start, material, said, where, stop] = m;
  if (/\bfence return\b/i.test(said)) return item; // (you've listed it out yourself)
  const words = [...parts, ...(/\bsleepers\b/i.test(said) ? ["sleepers"] : [])];
  // "double lapped and capped…" and "timber and chain wire" describe a fence, not a gate on its own
  const made = parts.includes("fence") ? material : material.replace(/^(?:double lapped and capped paling timber |timber and chain wire )$/i, "timber ");
  const desc = `${start}${made}${list(words)}${where}${stop || "."}`;
  return desc === item.desc ? item : { ...item, desc };
}

// Reword the removal line of a freshly drafted quote. With two removal lines (different sides) there's no telling which has the gate, so they're left.
export function describeRemovals(items, options) {
  if ((items || []).filter(isRemovalLine).length !== 1) return items;
  const parts = removalParts(items, options);
  return items.map((it) => (isRemovalLine(it) ? withRemovalWording(it, parts) : it));
}
