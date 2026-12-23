// "address, suburb" without saying the suburb twice when the address already ends with it.
export function fullAddress(o) {
  const a = String(o?.address || "").trim().replace(/,$/, "");
  const s = String(o?.suburb || "").trim();
  if (!a || !s) return a || s;
  const town = s.replace(/(?:[,\s]+(?:qld|nsw))?(?:[,\s]+\d{4})?$/i, "").trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return town && new RegExp(`(?:,|\\s)${town}(?:[,\\s]+(?:qld|nsw|queensland))?(?:[,\\s]+\\d{4})?$`, "i").test(a) ? a : `${a}, ${s}`;
}
