// A screen that has been open a while can hand out a quote / invoice number that has since been taken (by a draft the hub
// made itself, or another device). Before a NEW quote or invoice is saved, a number already in use is swapped for the next free one.
const NUMBER = /^LFS(\d+)$/;

// rows: the rows about to be saved. existingIds: ids already in that table. used: [{ id, docNumber }] across quotes AND invoices.
// -> { rows, renumbered: { id: "LFS650" }, next }  (next: the number to carry on from, or null when nothing changed)
export function freeNumbers(rows, existingIds, used) {
  const taken = new Map(); // docNumber -> id
  let max = 0;
  for (const u of used) {
    const m = NUMBER.exec(String(u.docNumber || ""));
    if (!m) continue;
    taken.set(u.docNumber, u.id);
    max = Math.max(max, Number(m[1]));
  }
  for (const r of rows) {
    const m = NUMBER.exec(String(r.docNumber || ""));
    if (m) max = Math.max(max, Number(m[1]));
  }
  const renumbered = {};
  const out = rows.map((r) => {
    if (existingIds.has(r.id) || !NUMBER.test(String(r.docNumber || ""))) return r;
    const holder = taken.get(r.docNumber);
    if (holder === undefined || holder === r.id) { taken.set(r.docNumber, r.id); return r; }
    const docNumber = `LFS${++max}`;
    taken.set(docNumber, r.id);
    renumbered[r.id] = docNumber;
    return { ...r, docNumber };
  });
  return { rows: out, renumbered, next: Object.keys(renumbered).length ? max + 1 : null };
}
