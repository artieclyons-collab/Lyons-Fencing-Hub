// Boundary lengths and slope for an address, from the Queensland Government's free land parcel (cadastre) and 1m LiDAR elevation services.
// address -> the lot's outline -> each side's length, which side it is (front / rear / left / right, as you'd see it from the street),
// and how much the ground falls along it (so you know before the visit whether the Colorbond needs a rake). Queensland addresses only for now.
// Server only (it calls the public ArcGIS services). The maths is pure so it can be tested.

const QLD = "https://spatial-gis.information.qld.gov.au/arcgis/rest/services/PlanningCadastre/LandParcelPropertyFramework/MapServer";
const NSW_DEM_URL = "https://maps.six.nsw.gov.au/arcgis/rest/services/public/NSW_5M_Elevation/ImageServer";
const DEM = "https://spatial-img.information.qld.gov.au/arcgis/rest/services/Elevation/QldDem/ImageServer";

const TYPES = new Set(["street", "st", "road", "rd", "avenue", "ave", "av", "crescent", "cres", "cr", "drive", "dr", "court", "ct", "place", "pl", "parade", "pde", "close", "cl", "boulevard", "blvd", "bvd", "lane", "ln", "terrace", "tce", "way", "circuit", "cct", "esplanade", "esp", "highway", "hwy", "grove", "gr", "square", "sq", "promenade", "loop", "link", "rise", "ridge", "walk", "mews", "key", "outlook", "retreat", "glade", "view", "vista", "gardens", "gdns", "row", "track", "trail", "bend", "chase", "heights"]);

// "2/16-18 Gardendale Crescent Burleigh Waters" / "20 Paddington Drive, Nerang" -> { number, street, suburb } (street without its type word). The suburb is whatever follows the street type.
export function parseStreetAddress(raw) {
  const a = String(raw || "").replace(/\bQLD\b|\bNSW\b|\b\d{4}\b/gi, " ").replace(/\s+/g, " ").replace(/\s*,\s*/g, ", ").trim();
  const m = /^(?:(\d+[A-Za-z]?)\s*\/\s*)?(\d+[A-Za-z]?)(?:\s*-\s*\d+[A-Za-z]?)?\s+(.+)$/.exec(a);
  if (!m) return null;
  const words = m[3].replace(/,/g, " ,").split(/\s+/).filter(Boolean);
  let t = words.findIndex((w) => TYPES.has(w.toLowerCase().replace(/\.$/, "")));
  if (t < 1) return null;
  const street = words.slice(0, t).join(" ").replace(/\s*,\s*$/, "");
  const suburb = words.slice(t + 1).join(" ").replace(/\s*,\s*/g, " ").trim();
  return { unit: m[1] || "", number: m[2], street, type: words[t].replace(/\.$/, ""), suburb };
}

const NSW_SUBURBS = /^(tweed heads|tweed heads south|tweed heads west|banora point|terranora|kingscliff|pottsville|murwillumbah|cobaki|piggabeen|bilambil|chinderah|casuarina|salt|cabarita|bogangar|currumbin waters nsw)\b/i;
const esc = (s) => String(s).replace(/'/g, "''");
async function qjson(url, params) {
  const res = await fetch(`${url}?${new URLSearchParams({ f: "json", ...params })}`, { signal: AbortSignal.timeout(45000) }); // (the NSW service can take 15s)
  const j = await res.json();
  if (j.error) throw new Error(j.error.message || "service error");
  return j;
}

// ---------- geometry (metres, x east / y north) ----------
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const bearing = (a, b) => ((Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI + 360) % 360;
const angDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
function pointToSeg(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
const pointToRing = (p, ring) => Math.min(...ring.slice(0, -1).map((v, i) => pointToSeg(p, v, ring[i + 1])));
const centroid = (ring) => { const pts = ring.slice(0, -1); return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length]; };

// The ring's corners -> sides. Neighbouring pieces that run the same way (within 10 degrees) are one side; anything under 6m between longer sides is a corner cut.
// -> { sides: [{ from, to, length, bearing, vi: [first vertex index, last vertex index] }], cuts: [{ length }] }
export function sidesOf(ring) {
  const n = ring.length - 1;
  const segs = [];
  for (let i = 0; i < n; i++) segs.push({ a: ring[i], b: ring[i + 1], i, j: i + 1, len: dist(ring[i], ring[i + 1]), br: bearing(ring[i], ring[i + 1]) });
  const longSeg = (s) => s.len >= 6;
  // start at a long piece so a side is never split across the ring's first vertex
  const start = Math.max(0, segs.findIndex(longSeg));
  const order = segs.slice(start).concat(segs.slice(0, start));
  const sides = [];
  const cuts = [];
  let cutLen = 0;
  const flush = () => { if (cutLen > 0) { cuts.push({ length: cutLen }); cutLen = 0; } };
  for (const s of order) {
    if (!longSeg(s)) { cutLen += s.len; continue; }
    flush();
    const last = sides[sides.length - 1];
    if (last && angDiff(last.bearing, s.br) <= 10 && last.endSeg === s.i) {
      last.to = s.b; last.vi[1] = s.j; last.endSeg = s.j % n; last.length = dist(last.from, last.to); last.bearing = bearing(last.from, last.to); last.pathLen += s.len;
    } else sides.push({ from: s.a, to: s.b, length: s.len, pathLen: s.len, bearing: s.br, vi: [s.i, s.j], endSeg: s.j % n });
  }
  flush();
  // the first and last sides may be one (the ring wrapped)
  if (sides.length > 1) {
    const f = sides[0], l = sides[sides.length - 1];
    if (angDiff(f.bearing, l.bearing) <= 10 && l.endSeg === f.vi[0] && cuts.length === 0) {
      f.from = l.from; f.vi[0] = l.vi[0]; f.length = dist(f.from, f.to); f.pathLen += l.pathLen; f.bearing = bearing(f.from, f.to); sides.pop();
    }
  }
  return { sides: sides.map(({ endSeg, ...s }) => s), cuts };
}

const norm = (s) => String(s || "").toLowerCase().replace(/\b(street|st|road|rd|avenue|ave|crescent|cres|drive|dr|court|ct|place|pl|parade|close|boulevard|lane|terrace|way|circuit|esplanade|highway)\b/g, "").replace(/[^a-z]/g, "");

// Which side is which. roads: [{ name, ring }] the road parcels touching the lot; frontName: the street in the address.
// -> sides with { role: "front" | "rear" | "left" | "right" | "street" | "side", road? }, in the order front, left, rear, right
export function labelSides(sides, ring, roads, frontName) {
  const cen = centroid(ring);
  const mid = (s) => [(s.from[0] + s.to[0]) / 2, (s.from[1] + s.to[1]) / 2];
  const withRoad = sides.map((s) => {
    const m = mid(s);
    let best = null;
    for (const r of roads) { const d = Math.min(...r.rings.map((rg) => pointToRing(m, rg))); if (d < (r.near || 1.5) && (!best || d < best.d)) best = { d, name: r.name }; }
    return { ...s, road: best ? best.name : "" };
  });
  const roadSides = withRoad.filter((s) => s.road);
  let front = roadSides.find((s) => frontName && norm(s.road) && (norm(s.road).includes(norm(frontName)) || norm(frontName).includes(norm(s.road))));
  if (!front && roadSides.length) front = [...roadSides].sort((a, b) => a.length - b.length)[0];
  if (!front) return { sides: withRoad.map((s) => ({ ...s, role: "side" })), front: null };
  const fm = mid(front);
  let vx = cen[0] - fm[0], vy = cen[1] - fm[1];
  const vl = Math.hypot(vx, vy) || 1; vx /= vl; vy /= vl; // facing into the lot from the street
  const leftV = [-vy, vx];
  const out = withRoad.map((s) => {
    if (s === front || (s.from === front.from && s.to === front.to)) return { ...s, role: "front" };
    if (s.road) return { ...s, role: "street" }; // the other street of a corner lot
    const m = mid(s);
    const along = (m[0] - fm[0]) * vx + (m[1] - fm[1]) * vy; // how far back from the front
    const parallel = angDiff((s.bearing * 2) % 360, (front.bearing * 2) % 360) / 2 <= 35; // (a side runs "parallel" whichever way you walk it)
    if (parallel && along > 0.5 * Math.max(...withRoad.map((x) => Math.abs((mid(x)[0] - fm[0]) * vx + (mid(x)[1] - fm[1]) * vy)))) return { ...s, role: "rear" };
    const w = [m[0] - cen[0], m[1] - cen[1]];
    return { ...s, role: w[0] * leftV[0] + w[1] * leftV[1] > 0 ? "left" : "right" };
  });
  const rank = { front: 0, left: 1, street: 2, rear: 3, right: 4, side: 5 };
  return { sides: out.sort((a, b) => rank[a.role] - rank[b.role] || a.bearing - b.bearing), front };
}

// A slope verdict for a fence on flat panels. fall = metres of height change from one end of the side to the other, over the side's length.
// Each 2.4m panel steps by slope x 2.4: up to 100mm a flat stepped fence is fine, 100-200mm is a judgement call, over 200mm a rake is needed.
export function rakeVerdict(slopePct) {
  const step = (Math.abs(slopePct) / 100) * 2.4;
  if (step <= 0.1) return { verdict: "flat", text: "flat enough, no rake" };
  if (step <= 0.2) return { verdict: "maybe", text: `borderline: about ${Math.round(step * 1000)}mm step per panel, check on site` };
  return { verdict: "rake", text: `needs a rake: about ${Math.round(step * 1000)}mm per panel` };
}

// Least-squares slope of height over distance (percent), so a bump or a pit in the ground doesn't decide it. samples: [[distance, height]]
export function slopeOf(samples) {
  const pts = samples.filter((p) => Number.isFinite(p[1]));
  if (pts.length < 3) return null;
  const n = pts.length, mx = pts.reduce((s, p) => s + p[0], 0) / n, my = pts.reduce((s, p) => s + p[1], 0) / n;
  const num = pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0), den = pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
  if (!den) return null;
  const b = num / den; // metres per metre
  const span = Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0]));
  return { slopePct: Math.round(b * 1000) / 10, fall: Math.round(b * span * 100) / 100, high: Math.max(...pts.map((p) => p[1])), low: Math.min(...pts.map((p) => p[1])) };
}

async function elevations(lonlat, nsw = false) {
  const j = await qjson(`${nsw ? NSW_DEM_URL : DEM}/getSamples`, { geometry: JSON.stringify({ points: lonlat, spatialReference: { wkid: 4326 } }), geometryType: "esriGeometryMultipoint", returnFirstValueOnly: "true" });
  return (j.samples || []).sort((a, b) => a.locationId - b.locationId).map((s) => { const v = Number(s.value); return Number.isFinite(v) && s.value !== "NoData" ? v : NaN; });
}

const ROLE_NAME = { front: "Front boundary", rear: "Rear boundary", left: "Left boundary", right: "Right boundary", street: "Side street boundary", side: "Boundary" };

// address -> { ok, address, lotplan, area, sides: [{ role, label, length, road?, slope?, fall?, rake?, rakeText? }], cuts, notes[] } or { ok: false, error }

// ---------- New South Wales (Tweed, Banora Point...): NSW property polygons, OpenStreetMap roads, 5m elevation ----------
const NSW = "https://maps.six.nsw.gov.au/arcgis/rest/services/public";
const NSW_DEM = `${NSW}/NSW_5M_Elevation/ImageServer`;
const TYPE_FULL = { ave: "AVENUE", av: "AVENUE", st: "STREET", rd: "ROAD", dr: "DRIVE", cres: "CRESCENT", cr: "CRESCENT", ct: "COURT", pl: "PLACE", pde: "PARADE", cl: "CLOSE", blvd: "BOULEVARD", tce: "TERRACE", cct: "CIRCUIT", esp: "ESPLANADE", hwy: "HIGHWAY", ln: "LANE" };
// lat/long -> metres on a flat plane around one point (good to a few cm over a lot)
const flat = (lon0, lat0) => ([lon, lat]) => [(lon - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180), (lat - lat0) * 110574];
const ringArea = (ring) => Math.abs(ring.slice(0, -1).reduce((s, p, i) => s + (p[0] * ring[i + 1][1] - ring[i + 1][0] * p[1]), 0)) / 2;

async function lotNsw(p) {
  // Searching the property layer by address text takes 40 seconds, but a map search near a point is quick: find the street with the free OpenStreetMap
  // search, then ask for the properties within 200m and pick the one with this number and street.
  const UA = { "User-Agent": "LyonsFencingHub/1.0 (lyonsfencingservices@gmail.com)" };
  let pt = null;
  for (const q of [`${p.number} ${p.street} ${p.type}, ${p.suburb}, NSW, Australia`, `${p.street} ${p.type}, ${p.suburb}, NSW, Australia`]) {
    const g = await (await fetch(`https://nominatim.openstreetmap.org/search?${new URLSearchParams({ format: "jsonv2", countrycodes: "au", limit: "1", q })}`, { headers: UA, signal: AbortSignal.timeout(12000) })).json();
    if (g[0]) { pt = { x: Number(g[0].lon), y: Number(g[0].lat) }; break; }
  }
  if (!pt) return { error: `I couldn't find ${p.street} ${p.type}, ${p.suburb} on the map.` };
  const pr = await qjson(`${NSW}/NSW_Property/MapServer/4/query`, { geometry: JSON.stringify({ ...pt, spatialReference: { wkid: 4326 } }), geometryType: "esriGeometryPoint", inSR: "4326", spatialRel: "esriSpatialRelIntersects", distance: "200", units: "esriSRUnit_Meter", outFields: "address", outSR: "4326", returnGeometry: "true" });
  const want = `${p.number} ${p.street.toUpperCase()} `;
  const mine = (pr.features || []).filter((x) => String(x.attributes.address).toUpperCase().startsWith(want));
  const inSuburb = mine.filter((x) => String(x.attributes.address).toUpperCase().endsWith(p.suburb.toUpperCase()));
  const hit = (inSuburb.length ? inSuburb : mine)[0];
  if (!hit?.geometry?.rings?.length) return { error: `I couldn't find ${p.number} ${p.street} ${p.type}, ${p.suburb} in the New South Wales property data. Check the spelling.` };
  const ll = hit.geometry.rings[0];
  const lon0 = ll.reduce((s, q) => s + q[0], 0) / ll.length, lat0 = ll.reduce((s, q) => s + q[1], 0) / ll.length;
  const toM = flat(lon0, lat0);
  const ring = ll.map(toM);
  // the street the lot fronts onto: OpenStreetMap road lines within 60m, as lines in the same flat metres
  const roadsP = (async () => {
    try {
    const ov = await fetch(`https://overpass-api.de/api/interpreter?data=${encodeURIComponent(`[out:json][timeout:15];way(around:60,${lat0},${lon0})["highway"]["name"];out geom;`)}`, { headers: UA, signal: AbortSignal.timeout(14000) });
    const j = await ov.json();
    return (j.elements || []).filter((e) => e.geometry?.length > 1).map((e) => ({ name: e.tags.name, rings: [e.geometry.map((g) => toM([g.lon, g.lat]))], near: 14 }));
    } catch { return []; /* no road data: the sides just aren't labelled front / left / right */ }
  })();
  return { ring, ll, roadsP, lotplan: "", area: Math.round(ringArea(ring)), address: hit.attributes.address, notes0: ["New South Wales height data is a 5 metre grid: rougher than Queensland's, so treat the slope as a guide only."], usedPoint: false, nsw: true };
}

async function lotQld(p) {
  const where = `(street_number='${esc(p.number)}' OR street_no_1='${esc(p.number)}') AND UPPER(street_name)='${esc(p.street.toUpperCase())}' AND UPPER(locality)='${esc(p.suburb.toUpperCase())}'`;
  const fields = "lotplan,address,latitude,longitude,unit_number,locality";
  let addr = await qjson(`${QLD}/0/query`, { where, outFields: fields, returnGeometry: "false" });
  let hits = addr.features || [];
  const notes0 = [];
  if (!hits.length) {
    // the postal suburb isn't always the official locality (20 Paddington Drive "Nerang" is in Carrara): try the street number and name alone
    const loose = await qjson(`${QLD}/0/query`, { where: `(street_number='${esc(p.number)}' OR street_no_1='${esc(p.number)}') AND UPPER(street_name)='${esc(p.street.toUpperCase())}' AND UPPER(street_type)='${esc(p.type.toUpperCase().replace(/^ST$/, "STREET"))}'`, outFields: fields + ",local_authority", returnGeometry: "false" });
    const found = (loose.features || []).filter((h) => !h.attributes.unit_number && /gold coast|logan|scenic rim/i.test(h.attributes.local_authority || ""));
    const places = [...new Set(found.map((h) => h.attributes.locality))];
    if (places.length === 1) { hits = found; notes0.push(`The government data puts this address in ${places[0]}, not ${p.suburb}.`); }
  }
  if (!hits.length) return { error: `I couldn't find ${p.number} ${p.street} ${p.type}, ${p.suburb} in the Queensland address data. Check the spelling, or it may be a New South Wales address (not supported yet).` };
  const hit = hits.find((h) => !h.attributes.unit_number) || hits[0];
  const { lotplan, latitude, longitude } = hit.attributes;
  // the lot's outline in metres (MGA zone 56) and the same corners in lat/long (for the elevation lookup)
  let lot = (await qjson(`${QLD}/4/query`, { where: `lotplan='${esc(lotplan)}'`, outFields: "lotplan,lot_area,parcel_typ", outSR: "28356", returnGeometry: "true" })).features?.[0];
  let usedPoint = false;
  if (!lot) {
    lot = (await qjson(`${QLD}/8/query`, { geometry: JSON.stringify({ x: longitude, y: latitude, spatialReference: { wkid: 4326 } }), geometryType: "esriGeometryPoint", inSR: "4326", spatialRel: "esriSpatialRelIntersects", where: "1=1", outFields: "lotplan,lot_area,parcel_typ", outSR: "28356", returnGeometry: "true" })).features?.[0];
    usedPoint = true;
  }
  if (!lot?.geometry?.rings?.length) return { error: "I found the address but not the lot's outline (it may be a unit in a strata title). Measure on site." };
  const ring = lot.geometry.rings[0];
  const ll = (await qjson(`${QLD}/4/query`, { where: `lotplan='${esc(lot.attributes.lotplan)}'`, outFields: "lotplan", outSR: "4326", returnGeometry: "true" })).features?.[0]?.geometry?.rings?.[0];
  // the roads that touch the lot, to know which side is the front
  const xs = ring.map((q) => q[0]), ys = ring.map((q) => q[1]);
  const env = { xmin: Math.min(...xs) - 3, ymin: Math.min(...ys) - 3, xmax: Math.max(...xs) + 3, ymax: Math.max(...ys) + 3, spatialReference: { wkid: 28356 } };
  const near = (await qjson(`${QLD}/4/query`, { geometry: JSON.stringify(env), geometryType: "esriGeometryEnvelope", inSR: "28356", spatialRel: "esriSpatialRelIntersects", where: "parcel_typ LIKE '%Road%'", outFields: "feat_name,parcel_typ", outSR: "28356", returnGeometry: "true" })).features || [];
  const roads = near.map((f) => ({ name: f.attributes.feat_name || "", rings: f.geometry.rings }));

  return { ring, ll, roads, lotplan: lot.attributes.lotplan, area: lot.attributes.lot_area, address: hit.attributes.address, notes0, usedPoint, nsw: false };
}

const COMPASS = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];

export async function findBoundaries(address) {
  const p = parseStreetAddress(address);
  if (!p || !p.suburb) return { ok: false, error: "I need the street number, street and suburb to find the lot." };
  const L = NSW_SUBURBS.test(p.suburb) ? await lotNsw(p) : await lotQld(p);
  if (L.error) return { ok: false, error: L.error };
  const { ring, ll, notes0, usedPoint } = L;
  const { sides: raw, cuts } = sidesOf(ring);
  raw.forEach((s, i) => { s.idx = i; });
  if (raw.length > 9 || (/\d(?:SP|BUP|GTP)\d/i.test(L.lotplan) && (Number(L.area) > 1500 || raw.length > 6))) {
    return { ok: false, error: `That address is in a unit or townhouse complex (${L.lotplan || "strata"}, ${Math.round(L.area)}m² in one lot), so the lot outline isn't this property's boundary. Measure on site.` };
  }
  // heights along every side in ONE request (about every metre, up to 40 points a side), started now and collected after the roads
  const plans = raw.map((s) => {
    const a = ll[s.vi[0]], b = ll[s.vi[1] % (ll.length - 1)];
    const n = Math.max(3, Math.min(40, Math.round(s.length)));
    return { n, pts: Array.from({ length: n }, (_, k) => [a[0] + ((b[0] - a[0]) * k) / (n - 1), a[1] + ((b[1] - a[1]) * k) / (n - 1)]) };
  });
  const heightsP = elevations(plans.flatMap((x) => x.pts), L.nsw).catch(() => null);
  const roads = L.roadsP ? await L.roadsP : L.roads || [];
  const { sides, front } = labelSides(raw, ring, roads, p.street);
  const heights = await heightsP;
  const notes = [...notes0];
  if (!front) notes.push("I couldn't tell which side is the street, so the sides are named by compass direction instead of front / left / right.");
  if (usedPoint) notes.push("This lot is a strata or unit title: the outline is the whole lot, not just the unit.");
  if (cuts.length) notes.push(`The corner is cut off or rounded (about ${Math.round(cuts.reduce((s, c) => s + c.length, 0) * 10) / 10}m in total); that is not counted in the side lengths.`);
  const cen = ring.slice(0, -1).reduce((c, q) => [c[0] + q[0] / (ring.length - 1), c[1] + q[1] / (ring.length - 1)], [0, 0]);
  const out = [];
  let offset = 0;
  const starts = plans.map((x) => { const o = offset; offset += x.n; return o; });
  for (const s of sides) {
    const o = { role: s.role, length: Math.round(s.length * 100) / 100, bearing: Math.round(s.bearing), road: s.road || "" };
    if (!front) {
      const m = [(s.from[0] + s.to[0]) / 2 - cen[0], (s.from[1] + s.to[1]) / 2 - cen[1]];
      o.compass = COMPASS[Math.round(((Math.atan2(m[0], m[1]) * 180) / Math.PI + 360) % 360 / 45) % 8];
    }
    if (heights) {
      const n = plans[s.idx].n;
      const hs = heights.slice(starts[s.idx], starts[s.idx] + n);
      const sl = slopeOf(hs.map((h, k) => [(s.length * k) / (n - 1), h]));
      if (sl) { const v = rakeVerdict(sl.slopePct); Object.assign(o, { slopePct: sl.slopePct, fall: sl.fall, verdict: v.verdict, rakeText: v.text }); }
    }
    out.push(o);
  }
  // two sides with the same role ("left" twice on an L-shaped lot) are numbered
  const count = {};
  for (const o of out) { const k = o.compass || o.role; count[k] = (count[k] || 0) + 1; }
  const idx = {};
  for (const o of out) {
    const k = o.compass || o.role;
    idx[k] = (idx[k] || 0) + 1;
    const base = o.compass ? `${o.compass[0].toUpperCase()}${o.compass.slice(1)} boundary` : `${ROLE_NAME[o.role]}${o.road && o.role === "street" ? ` (${o.road})` : ""}`;
    o.label = `${base}${count[k] > 1 ? ` ${idx[k]}` : ""}`;
  }
  return { ok: true, address: L.address, lotplan: L.lotplan, area: L.area, sides: out, notes };
}
