// A gate comes with a D-latch unless the client wants better: "LokkLatch Deluxe" swaps the D-latch wording on the gate line and adds the upgrade
// as its own line (one per gate). Pure, used by the quote editor's button and by notes that mention a LokkLatch.
import { JOB_TEMPLATES } from "./constants";

export const LATCH_TPL = "LokkLatch Deluxe upgrade";
const D_LATCH = /Supply and installation of (?:a |the )?D-latch[^.]*\./i;
const uidDefault = () => Math.random().toString(36).slice(2, 10);

export const isDLatchGate = (it) => /\bgate\b/i.test(`${it?.tpl || ""} ${it?.desc || ""}`) && D_LATCH.test(String(it?.desc || ""));
export const hasLatchLine = (items) => (items || []).some((it) => it.tpl === LATCH_TPL);

// Upgrades every D-latch gate on the quote (or just the line `id`), adding the upgrade line after it. Returns the same array if there's none.
export function upgradeLatch(items, id = null, uid = uidDefault) {
  const t = JOB_TEMPLATES.find((x) => x.label === LATCH_TPL);
  if (!t) return items;
  let changed = false;
  const out = [];
  for (const it of items || []) {
    if (isDLatchGate(it) && (!id || it.id === id)) {
      changed = true;
      out.push({ ...it, desc: it.desc.replace(D_LATCH, "Fitted with a D&D LokkLatch Deluxe latch.") });
      out.push({ id: uid(), desc: t.desc, qty: Number(it.qty) || 1, rate: t.rate, unit: t.unit, tpl: t.label });
    } else out.push(it);
  }
  return changed ? out : items;
}
