"use client";
// Labourer invoice: pick who and the days and hours, and it makes their sub-contractor invoice (labourer → Lyons Fencing) as a PDF.
// Sending it texts them a link to the PDF (they open it, save it and email it to you); their invoice number then moves on by one.
// Usher is the one it opens on; anyone else is added with "Someone else" and has their own details, numbering and draft.
// What's typed is kept on this device (draft, rate, bank details, past invoices) so it's all still there next time.
import { useState, useEffect, useMemo } from "react";
import { X, Plus, Download, FileText, Trash2, CalendarDays, Send, Camera, Check } from "lucide-react";
import { uid, today, money } from "@/lib/logic";
import { addDaysIso } from "@/lib/jobSchedule";
import { smsLink } from "@/lib/introText";
import { LABOURER, PAYER, fmtAbn, parseHours, labourTotals, fmtHours, dayLabel, longDate, paidHours, encodeLabour, isLabourRow, labourRow, labourFromRow, workerOf, workerId, firstName, makeWorker, savedWorkers, workersRow } from "@/lib/labourInvoice";

const KEY = "lyons:labour-invoice";
// a photo is shrunk before it's sent (the server takes about 4MB a request)
function shrinkImage(file, max = 1600) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({ base64: c.toDataURL("image/jpeg", 0.85).split(",")[1], mediaType: "image/jpeg" });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Couldn't open that image.")); };
    img.src = url;
  });
}
const QUICK_HOURS = [6, 7, 8, 9, 10];
const isUsher = (w) => !w || w.id === LABOURER.id;
const keyFor = (id) => (!id || id === LABOURER.id ? KEY : `${KEY}:${id}`);
const FRESH = (w = LABOURER) => ({
  number: 1, date: today(), rate: w.rate, lunchMin: w.lunchMin,
  days: [], bank: { ...w.bank }, notes: "", history: [],
  ...(isUsher(w) ? {} : { worker: { id: w.id, name: w.name, abn: w.abn || "", phone: w.phone || "" } }),
});

const load = (w = LABOURER) => {
  const base = FRESH(w);
  try {
    const raw = JSON.parse(window.localStorage.getItem(keyFor(w.id)) || "null");
    if (raw && typeof raw === "object") {
      const bank = { ...base.bank };
      for (const k of Object.keys(bank)) if (raw.bank?.[k]) bank[k] = raw.bank[k]; // a blank saved value never hides their real details
      return { ...base, ...raw, bank, worker: base.worker, days: Array.isArray(raw.days) ? raw.days : [], history: Array.isArray(raw.history) ? raw.history : [] };
    }
  } catch { /* private window or bad data: start fresh */ }
  return base;
};
const BLANK_PERSON = { id: "", name: "", phone: "", abn: "", rate: String(LABOURER.rate), accountName: "", bsb: "", accountNumber: "" };

const dow = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).getDay(); };
// the day after `iso`, skipping Sundays (Saturdays are worked)
const nextDay = (iso) => { let d = addDaysIso(iso, 1); if (dow(d) === 0) d = addDaysIso(d, 1); return d; };
// the most recent day up to today that isn't a Sunday (a new invoice is for work already done, never future days)
const lastWorkDay = () => { let d = today(); if (dow(d) === 0) d = addDaysIso(d, -1); return d; };
// the Monday of the week that today falls in (a Sunday counts as the end of the week just worked)
const mondayOfWeek = () => addDaysIso(today(), -((dow(today()) + 6) % 7));
const periodOf = (rows) => (rows.length ? (rows[0].date === rows[rows.length - 1].date ? longDate(rows[0].date) : `${longDate(rows[0].date)} – ${longDate(rows[rows.length - 1].date)}`) : "");
const shortPeriod = (rows) => (rows.length ? (rows[0].date === rows[rows.length - 1].date ? dayLabel(rows[0].date) : `${dayLabel(rows[0].date)} – ${dayLabel(rows[rows.length - 1].date)}`) : "");

export default function LabourInvoice({ addresses = [], expenses = [], setExpenses, onClose, onPreview }) {
  const [inv, setInv] = useState(null); // null until the saved draft has loaded on this device
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [reading, setReading] = useState(false);
  const [person, setPerson] = useState(null); // the "someone else" form while it's open
  useEffect(() => { setInv(load()); }, []);
  useEffect(() => {
    if (!inv) return;
    try { window.localStorage.setItem(keyFor(inv.worker?.id), JSON.stringify(inv)); } catch { /* not saved on this device */ }
  }, [inv]);
  const others = useMemo(() => savedWorkers(expenses), [expenses]);
  const currentId = workerId(inv);

  const totals = useMemo(() => (inv ? labourTotals(inv) : { rows: [], totalHours: 0, total: 0 }), [inv]);

  // Invoices are kept in the hub (see labourRow in lib/labourInvoice.js), so every device and the Finances tab see them.
  const past = useMemo(
    () => expenses.filter(isLabourRow).map((row) => ({ row, doc: labourFromRow(row) })).filter((x) => x.doc).sort((a, b) => String(b.doc.date).localeCompare(String(a.doc.date)) || Number(b.doc.number) - Number(a.doc.number)),
    [expenses]
  );
  const saveToHub = (doc) => {
    const row = labourRow(doc);
    setExpenses?.((es) => (es.some((e) => e.id === row.id) ? es.map((e) => (e.id === row.id ? { ...e, ...row } : e)) : [row, ...es]));
  };
  // Invoices an earlier version kept only on this device are moved into the hub the first time it's opened.
  useEffect(() => {
    if (!inv || !setExpenses || inv.history.length === 0) return;
    for (const h of inv.history) if (h?.doc) saveToHub(h.doc);
    setInv((i) => ({ ...i, history: [] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inv?.history?.length]);
  // A fresh invoice never reuses a number that's already in the hub (a new device starts at 1, for instance).
  const topNumber = Math.max(0, ...past.filter((p) => workerId(p.doc) === currentId).map((p) => Number(p.doc.number) || 0));
  useEffect(() => {
    if (inv && inv.days.length === 0 && (Number(inv.number) || 0) <= topNumber) setInv((i) => ({ ...i, number: topNumber + 1 }));
  }, [inv?.days?.length, inv?.number, topNumber, currentId]);
  if (!inv) return null;

  const who = workerOf(inv);
  const name = firstName(who);
  const phoneFor = (doc) => (doc.worker?.name ? others.find((w) => w.id === doc.worker.id)?.phone || doc.worker.phone || "" : LABOURER.phone);
  const personFor = (doc) => (doc.worker?.name ? others.find((w) => w.id === doc.worker.id) || makeWorker({ ...doc.worker, rate: doc.rate, lunchMin: doc.lunchMin, bank: doc.bank }) : LABOURER);

  const upsertWorker = (w) => setExpenses?.((es) => {
    const row = workersRow([...savedWorkers(es).filter((x) => x.id !== w.id), w], today());
    return es.some((e) => e.id === row.id) ? es.map((e) => (e.id === row.id ? { ...e, ...row } : e)) : [row, ...es];
  });
  const pick = (id) => {
    setError(""); setNote("");
    if (id === "new") { setPerson({ ...BLANK_PERSON }); return; }
    setPerson(null);
    setInv(load(others.find((w) => w.id === id) || LABOURER));
  };
  const editPerson = () => {
    const w = personFor(inv);
    setPerson({ id: w.id, name: w.name, phone: w.phone, abn: w.abn, rate: String(inv.rate), ...inv.bank });
  };
  const savePerson = () => {
    const old = others.find((w) => w.id === person.id);
    const w = makeWorker({ ...person, id: person.id || uid(), lunchMin: old?.lunchMin, bank: { accountName: person.accountName, bsb: person.bsb, accountNumber: person.accountNumber } });
    if (!w.name) { setError("Put their name in first."); return; }
    if (w.name.toLowerCase() === LABOURER.name.toLowerCase() || others.some((x) => x.id !== w.id && x.name.toLowerCase() === w.name.toLowerCase())) { setError("That name's already in the list."); return; }
    upsertWorker(w);
    const draft = person.id ? inv : load(w);
    setInv({ ...draft, rate: w.rate, bank: { ...w.bank }, worker: FRESH(w).worker });
    setPerson(null); setError("");
  };

  const set = (k, v) => setInv((i) => ({ ...i, [k]: v }));
  const setBank = (k, v) => setInv((i) => ({ ...i, bank: { ...i.bank, [k]: v } }));
  const setDay = (id, k, v) => setInv((i) => ({ ...i, days: i.days.map((d) => (d.id === id ? { ...d, [k]: v } : d)) }));
  const lastDay = [...inv.days].sort((a, b) => a.date.localeCompare(b.date)).pop();

  // the day after the last one added (today if it's empty), same job address as the last day
  const addDay = (hours) => {
    const date = lastDay ? nextDay(lastDay.date) : lastWorkDay();
    setInv((i) => ({ ...i, days: [...i.days, { id: uid(), date, hours: String(hours ?? lastDay?.hours ?? 8), address: lastDay?.address || "" }] }));
  };
  // The rest of that working week up to Friday (a whole Mon–Fri if the last day was Fri or later), same hours and address as the last day.
  // It never goes past today, and on a new invoice it starts at this week's Monday, so it can't make future dates.
  const addWeek = () => {
    let d = lastDay ? addDaysIso(lastDay.date, 1) : mondayOfWeek();
    while (dow(d) === 0 || dow(d) === 6) d = addDaysIso(d, 1);
    const days = [];
    while (d <= today()) {
      days.push({ id: uid(), date: d, hours: String(lastDay?.hours ?? 8), address: lastDay?.address || "" });
      if (dow(d) === 5) break;
      d = addDaysIso(d, 1);
    }
    if (days.length) setInv((i) => ({ ...i, days: [...i.days, ...days] }));
  };

  // A photo or screenshot of his days and hours (a message, a note, a timesheet): Claude reads the days off it and they're added below, for you to check.
  // Days already on the invoice are updated, not doubled.
  const fromPhoto = async (files) => {
    setReading(true); setError(""); setNote("");
    try {
      const images = [];
      for (const f of Array.from(files || []).slice(0, 4)) images.push(await shrinkImage(f));
      const res = await fetch("/api/ai/read-labour", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ images, today: today() }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Couldn't read that photo.");
      if (!body.days?.length) throw new Error("I couldn't find any days and hours in that. Try a clearer photo, or type them in.");
      setInv((i) => {
        const byDate = new Map(i.days.map((d) => [d.date, d]));
        for (const d of body.days) {
          const have = byDate.get(d.date);
          if (have) byDate.set(d.date, { ...have, hours: d.hours, address: d.address || have.address });
          else byDate.set(d.date, { id: uid(), date: d.date, hours: d.hours, address: d.address || "" });
        }
        return { ...i, days: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)) };
      });
      setNote(`Added ${body.days.length} ${body.days.length === 1 ? "day" : "days"} from the photo. Check the dates and hours below.${body.unclear?.length ? ` Couldn't read: ${body.unclear.join(", ")}.` : ""}`);
    } catch (e) { setError(e.message); } finally { setReading(false); }
  };

  // Once an invoice has gone out (downloaded or texted) it's kept in "Past invoices" and the next one starts, numbered one higher.
  const finish = (sent) => {
    saveToHub(sent);
    if (sent.worker) upsertWorker(makeWorker({ ...personFor(sent), rate: sent.rate, lunchMin: Number(sent.lunchMin), bank: sent.bank }));
    setInv((i) => {
      const top = Math.max(Number(i.number) || 0, Number(sent.number) || 0, ...past.filter((p) => workerId(p.doc) === workerId(sent)).map((p) => Number(p.doc.number) || 0));
      return { ...i, number: top + 1, date: today(), days: [], notes: "" };
    });
  };

  const snapshot = () => { const { history, ...rest } = inv; return { ...rest, days: inv.days.map((d) => ({ ...d })) }; }; // what goes out, without the past-invoices list

  const problems = [];
  if (totals.rows.length === 0) problems.push("Add at least one day with its hours.");
  if (inv.days.some((d) => parseHours(d.hours) == null || !d.date)) problems.push("A day has hours I can't read — use e.g. 8, 7.5 or 7-3:30.");

  const getPdf = async (doc) => {
    const res = await fetch("/api/pdf", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "labour", data: doc }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `PDF generation failed (${res.status})`);
    return res.blob();
  };
  const run = async (fn) => {
    setBusy(true); setError(""); setNote("");
    try { await fn(); } catch (e) { setError(e.message || "Couldn't make the PDF — try again."); } finally { setBusy(false); }
  };
  const saveFile = async (doc) => {
    const url = URL.createObjectURL(await getPdf(doc));
    const a = document.createElement("a");
    a.href = url; a.download = `Invoice ${doc.number} ${doc.worker?.name || LABOURER.short}.pdf`;
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };
  const textDoc = (doc) => {
    const t = labourTotals(doc);
    const link = `${window.location.origin}/api/labour-pdf?d=${encodeLabour(doc)}`;
    const body = `Hey ${firstName(workerOf(doc))},\n\nInvoice ${doc.number} for ${money(t.total)} (${shortPeriod(t.rows)}) is ready. Open the link, save the PDF and email it through to me please.\n\n${link}\n\nCheers,\nArtie`;
    window.location.href = smsLink(phoneFor(doc), body);
  };

  const download = () => run(async () => {
    const sent = snapshot();
    await saveFile(sent);
    finish(sent);
    setNote(`Downloaded invoice ${sent.number}. Now on invoice ${Number(sent.number) + 1}.`);
  });
  const text = () => {
    const sent = snapshot();
    textDoc(sent);
    finish(sent);
    setNote(`Opened Messages to ${name} for invoice ${sent.number} — press send there. Now on invoice ${Number(sent.number) + 1}.`);
  };
  // For someone who doesn't need the PDF: just record it, so it counts in your labour costs.
  const keep = () => {
    const sent = snapshot();
    finish(sent);
    setError("");
    setNote(`Saved ${name}'s invoice ${sent.number} (${money(labourTotals(sent).total)}). It's counted in Finances.`);
  };

  // Opens a saved invoice to change; saving/sending it again replaces that invoice (same number).
  const reopen = (doc) => {
    const draft = workerId(doc) === currentId ? inv : load(personFor(doc));
    if (draft.days.length > 0 && !window.confirm(`This replaces the days you've got typed in for ${firstName(workerOf(doc))}. Carry on?`)) return;
    setPerson(null);
    setInv({ ...draft, number: doc.number, date: doc.date, rate: doc.rate, lunchMin: doc.lunchMin, bank: { ...draft.bank, ...doc.bank }, notes: doc.notes || "", days: doc.days.map((d) => ({ ...d, hours: String(d.hours) })) });
    setNote(`${firstName(workerOf(doc))}'s invoice ${doc.number} is open to change. Download, text or save it again to keep the new version.`);
  };
  const removeSaved = (p) => {
    if (!window.confirm(`Delete ${firstName(workerOf(p.doc))}'s invoice ${p.doc.number} from the hub? The Finances labour figures drop it too.`)) return;
    setExpenses?.((es) => es.filter((e) => e.id !== p.row.id));
  };

  const ready = totals.rows.length > 0 && problems.length === 0;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span>Labourer invoice · {who.name}</span>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><X size={20} /></button>
        </div>
        <div className="modal-body">
          <label className="field">
            <span>Who's it for?</span>
            <select value={person && !person.id ? "new" : currentId} onChange={(e) => pick(e.target.value)}>
              <option value={LABOURER.id}>{LABOURER.name}</option>
              {others.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              <option value="new">+ Someone else…</option>
            </select>
          </label>
          {!person && currentId !== LABOURER.id && <button type="button" className="btn-ghost small" style={{ marginBottom: 10 }} onClick={editPerson}>Edit {name}'s details</button>}
          {person && (
            <div className="calc-preview" style={{ marginBottom: 12 }}>
              <label className="field"><span>Their name</span><input value={person.name} onChange={(e) => setPerson({ ...person, name: e.target.value })} autoFocus /></label>
              <div className="field-pair">
                <label className="field"><span>Hourly rate ($)</span><input inputMode="decimal" value={person.rate} onChange={(e) => setPerson({ ...person, rate: e.target.value })} /></label>
                <label className="field"><span>Phone (optional)</span><input inputMode="tel" value={person.phone} onChange={(e) => setPerson({ ...person, phone: e.target.value })} /></label>
              </div>
              <label className="field"><span>ABN (if they have one)</span><input inputMode="numeric" value={person.abn} onChange={(e) => setPerson({ ...person, abn: e.target.value })} /></label>
              <label className="field"><span>Bank account name (optional)</span><input value={person.accountName} onChange={(e) => setPerson({ ...person, accountName: e.target.value })} /></label>
              <div className="field-pair">
                <label className="field"><span>BSB</span><input inputMode="numeric" value={person.bsb} onChange={(e) => setPerson({ ...person, bsb: e.target.value })} /></label>
                <label className="field"><span>Account number</span><input inputMode="numeric" value={person.accountNumber} onChange={(e) => setPerson({ ...person, accountNumber: e.target.value })} /></label>
              </div>
              <div className="calc-trigger-row">
                <button type="button" className="btn-primary" onClick={savePerson}>{person.id ? "Save details" : "Add them"}</button>
                <button type="button" className="btn-ghost small" onClick={() => { setPerson(null); setError(""); }}>Cancel</button>
              </div>
            </div>
          )}
          <p className="calc-note" style={{ marginTop: 0 }}>
            Invoice <strong>{inv.number}</strong>. Add the days {name} worked and the hours on site. {inv.lunchMin} min lunch comes off every day (Saturdays too), at {money(inv.rate)}/hour — it doesn't show on the invoice. Billed to {PAYER.name} (ABN {fmtAbn(PAYER.abn)}), no GST.
          </p>

          <div className="line-items" style={{ gap: 8 }}>
            {inv.days.map((d) => {
              const worked = parseHours(d.hours);
              return (
                <div key={d.id} className="calc-preview" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <input className="li-desc" type="date" value={d.date} onChange={(e) => setDay(d.id, "date", e.target.value)} style={{ flex: 1, minWidth: 0 }} />
                    <input
                      className="li-num" style={{ width: 84, borderColor: worked == null && d.hours ? "var(--bad)" : undefined }}
                      inputMode="decimal" placeholder="Hours" aria-label="Hours on site" value={d.hours}
                      onChange={(e) => setDay(d.id, "hours", e.target.value)}
                    />
                    <button type="button" className="icon-btn" onClick={() => set("days", inv.days.filter((x) => x.id !== d.id))} aria-label="Remove day"><Trash2 size={15} /></button>
                  </div>
                  <input className="li-desc" list="labour-addresses" placeholder="Job address (optional)" value={d.address} onChange={(e) => setDay(d.id, "address", e.target.value)} />
                  <div className="calc-note" style={{ margin: 0 }}>
                    {d.date ? dayLabel(d.date) : "Pick a date"}
                    {worked != null && d.date ? ` · ${fmtHours(worked)}h on site → ${fmtHours(paidHours(worked, inv.lunchMin))}h paid · ${money(paidHours(worked, inv.lunchMin) * (Number(inv.rate) || 0))}` : ""}
                    {d.date && dow(d.date) === 0 ? " · Sunday" : ""}
                  </div>
                </div>
              );
            })}
          </div>
          <datalist id="labour-addresses">{addresses.map((a) => <option key={a} value={a} />)}</datalist>

          <div style={{ margin: "10px 0 4px", fontSize: 12.5, color: "var(--text-dim)" }}>
            Add {lastDay ? `${dayLabel(nextDay(lastDay.date))}` : "a day"} with:
          </div>
          <div className="calc-trigger-row">
            {QUICK_HOURS.map((h) => <button key={h} type="button" className="btn-ghost small" onClick={() => addDay(h)}>{h}h</button>)}
            <button type="button" className="btn-ghost small" onClick={() => addDay()}><Plus size={13} /> Same as last</button>
            <button type="button" className="btn-ghost small" onClick={addWeek}><CalendarDays size={13} /> Fill the week (to Fri)</button>
            <label className="btn-ghost small" style={{ cursor: "pointer" }}><Camera size={13} /> {reading ? "Reading…" : "Fill from a photo"}<input type="file" accept="image/*" hidden disabled={reading} onChange={(e) => { fromPhoto(e.target.files); e.target.value = ""; }} /></label>
          </div>
          <p className="calc-note" style={{ marginTop: 0 }}>Hours can be typed as 8, 7.5, or a start–finish like 7-3:30. They're the hours on site, before lunch comes off.</p>

          <p className="li-grand-total" style={{ marginBottom: 12 }}>
            {totals.rows.length} {totals.rows.length === 1 ? "day" : "days"} · {fmtHours(totals.totalHours)} paid hours · <strong>{money(totals.total)}</strong>
          </p>

          <details style={{ marginBottom: 12 }}>
            <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: 13, marginBottom: 10 }}>Invoice details &amp; bank details</summary>
            <div className="field-pair">
              <label className="field"><span>Invoice number</span><input inputMode="numeric" value={inv.number} onChange={(e) => set("number", e.target.value)} /></label>
              <label className="field"><span>Invoice date</span><input type="date" value={inv.date} onChange={(e) => set("date", e.target.value)} /></label>
            </div>
            <div className="field-pair">
              <label className="field"><span>Hourly rate ($)</span><input inputMode="decimal" value={inv.rate} onChange={(e) => set("rate", e.target.value)} /></label>
              <label className="field"><span>Lunch taken off (min/day)</span><input inputMode="numeric" value={inv.lunchMin} onChange={(e) => set("lunchMin", e.target.value)} /></label>
            </div>
            <label className="field"><span>Bank account name</span><input value={inv.bank.accountName} onChange={(e) => setBank("accountName", e.target.value)} /></label>
            <div className="field-pair">
              <label className="field"><span>BSB</span><input inputMode="numeric" value={inv.bank.bsb} onChange={(e) => setBank("bsb", e.target.value)} /></label>
              <label className="field"><span>Account number</span><input inputMode="numeric" value={inv.bank.accountNumber} onChange={(e) => setBank("accountNumber", e.target.value)} /></label>
            </div>
            <label className="field"><span>Notes on the invoice (optional)</span><textarea rows={2} value={inv.notes} onChange={(e) => set("notes", e.target.value)} /></label>
          </details>

          {past.length > 0 && (
            <details style={{ marginBottom: 12 }}>
              <summary style={{ cursor: "pointer", fontWeight: 600, fontSize: 13, marginBottom: 10 }}>Past invoices ({past.length})</summary>
              {past.map((p) => {
                const t = labourTotals(p.doc);
                return (
                  <div key={p.row.id} className="calc-row" style={{ alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <span style={{ flex: 1, minWidth: 160, color: "var(--text)", fontWeight: 400 }}>
                      <strong>{firstName(workerOf(p.doc))} #{p.doc.number}</strong> · {shortPeriod(t.rows)} · {fmtHours(t.totalHours)}h · {money(t.total)}
                    </span>
                    <button type="button" className="btn-ghost small" onClick={() => run(() => saveFile(p.doc))} disabled={busy}>PDF</button>
                    {phoneFor(p.doc) && <button type="button" className="btn-ghost small" onClick={() => textDoc(p.doc)}>Text</button>}
                    <button type="button" className="btn-ghost small" onClick={() => reopen(p.doc)}>Edit</button>
                    <button type="button" className="icon-btn" onClick={() => removeSaved(p)} aria-label="Delete invoice"><Trash2 size={14} /></button>
                  </div>
                );
              })}
            </details>
          )}

          {problems.length > 0 && <p className="calc-note" style={{ color: "var(--warn, #c9873a)" }}>{problems.join(" ")}</p>}
          {note && <p className="calc-note" style={{ color: "var(--hivis)" }}>{note}</p>}
          {error && <p className="calc-note" style={{ color: "var(--bad)" }}>{error}</p>}
        </div>
        <div className="modal-actions">
          <button className="btn-ghost" onClick={() => onPreview?.(snapshot())} disabled={busy || totals.rows.length === 0}><FileText size={15} /> Preview</button>
          <button className="btn-ghost" onClick={download} disabled={busy || !ready}>
            <Download size={15} /> {busy ? "Making PDF…" : "Download PDF"}
          </button>
          {currentId !== LABOURER.id && (
            <button className={phoneFor(inv) ? "btn-ghost" : "btn-primary"} onClick={keep} disabled={busy || !ready || !!person} title="Records it in the hub without sending anything">
              <Check size={15} /> Save
            </button>
          )}
          {phoneFor(inv) && (
            <button className="btn-primary" onClick={text} disabled={busy || !ready || !!person} title={`Opens Messages to ${name} with a link to the invoice`}>
              <Send size={15} /> Text to {name}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
