"use client";
// "Booked jobs": what's coming up, so the work can be organised in one place (see lib/bookedJobs.js).
import { useMemo, useState } from "react";
import { CalendarCheck, Check, Phone, MessageSquare, Navigation, FileText, CloudRain, Clock } from "lucide-react";
import { today, money } from "@/lib/logic";
import { smsLink } from "@/lib/introText";
import { hoursLabel, jobDays, isIsoDate, HOURS_PER_DAY } from "@/lib/jobSchedule";
import { COLOUR_PREFIX } from "@/lib/jobChecks";
import { bookedJobs, DONE_PREFIX } from "@/lib/bookedJobs";

const nice = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-AU", { weekday: "short", day: "numeric", month: "short" }).replace(",", "");
};
const mapsTo = (address) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}&travelmode=driving`;
const DEPOSIT = {
  paid: ["Deposit paid", "var(--good)"],
  unpaid: ["Deposit not paid", "var(--bad)"],
  none: ["No deposit invoice", "var(--text-dim)"],
};

export default function BookedJobs({ quotes = [], invoices = [], expenses = [], setQuotes, setExpenses, go, wet, ScheduleModal }) {
  const t = today();
  const { jobs, sections } = useMemo(() => bookedJobs({ quotes, invoices, expenses, today: t }), [quotes, invoices, expenses, t]);
  const [colourTyped, setColourTyped] = useState({});
  const [lastDone, setLastDone] = useState(null);
  const [scheduling, setScheduling] = useState(false);

  const setStart = (ids, startDate) => setQuotes((rows) => rows.map((q) => (ids.includes(q.id) ? { ...q, startDate } : q)));
  const systemRows = (ids, prefix, description) => ids.map((id) => ({ id: prefix + id, category: "System", description, amount: "0", date: t }));
  const markDone = (job) => {
    setExpenses((es) => [...systemRows(job.ids, DONE_PREFIX, "done"), ...es]);
    setLastDone(job);
  };
  const undoDone = () => {
    const ids = new Set(lastDone.ids.map((id) => DONE_PREFIX + id));
    setExpenses((es) => es.filter((e) => !ids.has(e.id)));
    setLastDone(null);
  };
  const saveColour = (job) => {
    const colour = (colourTyped[job.key] || "").trim();
    if (!colour) return;
    const ids = new Set(job.colourFor.map((id) => COLOUR_PREFIX + id));
    setExpenses((es) => [...systemRows(job.colourFor, COLOUR_PREFIX, colour), ...es.filter((e) => !ids.has(e.id))]);
  };

  const upcoming = sections.filter((s) => s.key !== "passed").flatMap((s) => s.jobs);
  const workDays = upcoming.reduce((n, j) => n + j.hours, 0) / HOURS_PER_DAY;
  const undated = quotes.filter((q) => jobs.some((j) => !j.start && j.ids.includes(q.id)));

  return (
    <div>
      <div className="panel">
        <div className="panel-head"><CalendarCheck size={16} /><span>Booked jobs</span></div>
        {jobs.length === 0 ? (
          <p className="calc-note">Nothing booked yet. Mark a quote as Accepted and it shows up here.</p>
        ) : (
          <p className="calc-note" style={{ margin: 0 }}>
            <strong>{upcoming.length}</strong> job{upcoming.length === 1 ? "" : "s"} coming up · <strong>{money(upcoming.reduce((n, j) => n + j.total, 0))}</strong> inc GST · about{" "}
            <strong>{Math.round(workDays * 2) / 2}</strong> day{Math.round(workDays * 2) / 2 === 1 ? "" : "s"} of work
          </p>
        )}
        {lastDone && (
          <div className="text-actions">
            <span className="calc-note" style={{ margin: 0 }}>{lastDone.client} marked done.</span>
            <button className="btn-ghost small" onClick={undoDone}>Undo</button>
          </div>
        )}
      </div>

      {sections.map((s) => (
        <div className="panel" key={s.key}>
          <div className="panel-head" style={s.key === "passed" ? { color: "var(--bad)" } : undefined}>
            <span>{s.label} ({s.jobs.length})</span>
          </div>
          {s.key === "undated" && ScheduleModal && (
            <div className="text-actions" style={{ marginTop: 0, marginBottom: 4 }}>
              <button className="btn-primary small" onClick={() => setScheduling(true)}><Clock size={13} /> Suggest dates</button>
            </div>
          )}
          {s.jobs.map((j) => {
            const rain = wet && j.start && jobDays({ startDate: j.start, durationHours: j.hours }).filter((d) => d.date >= t && wet.has(d.date));
            const [depositText, depositColour] = DEPOSIT[j.deposit];
            const facts = [
              j.types.join(" + "),
              j.metres > 0 && `${j.metres}m`,
              j.gates > 0 && `${j.gates} gate${j.gates === 1 ? "" : "s"}`,
              j.posts > 0 && `${j.posts} post${j.posts === 1 ? "" : "s"}`,
              j.removal && "removal",
            ].filter(Boolean).join(" · ");
            return (
              <div key={j.key} className="text-row">
                <div className="upcoming-date" style={{ minWidth: 88, textAlign: "center" }}>{j.start ? nice(j.start) : "No date"}</div>
                <div className="text-main" style={{ flex: 1, minWidth: 0 }}>
                  <div className="upcoming-name">{j.client}</div>
                  {j.address && <div className="upcoming-sub">{j.address}</div>}
                  <div className="upcoming-sub">{facts}</div>
                  <div className="upcoming-sub">
                    {hoursLabel(j.hours)}{j.end && j.end !== j.start ? `, finishes ${nice(j.end)}` : ""} · {money(j.total)} inc GST · {j.docNumbers.join(", ")}
                  </div>
                  <div className="upcoming-sub">
                    <span style={{ color: depositColour }}>{depositText}</span>
                    {j.colorbond && j.colour && <span> · Colour: {j.colour}</span>}
                    {j.colorbond && j.colourFor.length > 0 && <span style={{ color: "var(--bad)" }}> · Colour not confirmed</span>}
                    {rain && rain.length > 0 && <span style={{ color: "var(--bad)" }}> · <CloudRain size={12} style={{ verticalAlign: "-2px" }} /> Rain forecast {rain.map((d) => nice(d.date)).join(", ")}</span>}
                  </div>

                  {j.colorbond && j.colourFor.length > 0 && (
                    <div className="text-actions">
                      <input className="li-desc" style={{ maxWidth: 170 }} placeholder="Colour, e.g. Monument" value={colourTyped[j.key] || ""} onChange={(e) => setColourTyped((c) => ({ ...c, [j.key]: e.target.value }))} />
                      <button className="btn-ghost small" disabled={!(colourTyped[j.key] || "").trim()} onClick={() => saveColour(j)}><Check size={13} /> Save colour</button>
                    </div>
                  )}

                  <div className="text-actions">
                    <label className="calc-note" style={{ margin: 0 }}>
                      Start{" "}
                      <input type="date" className="li-desc" style={{ width: 160, display: "inline-block" }} value={j.start} onChange={(e) => { if (isIsoDate(e.target.value) && e.target.value >= "2020-01-01") setStart(j.ids, e.target.value); }} />
                    </label>
                    {j.phone && <a className="btn-ghost small" href={`tel:${j.phone.replace(/\s/g, "")}`}><Phone size={13} /> Call</a>}
                    {j.phone && <a className="btn-ghost small" href={smsLink(j.phone, "")}><MessageSquare size={13} /> Text</a>}
                    {j.address && <a className="btn-ghost small" href={mapsTo(j.address)} target="_blank" rel="noreferrer"><Navigation size={13} /> Directions</a>}
                    <button className="btn-ghost small" onClick={() => go("quotes", { open: { table: "quotes", id: j.ids[0] } })}><FileText size={13} /> Quote</button>
                    <button className="btn-ghost small" onClick={() => markDone(j)}><Check size={13} /> Done</button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ))}

      {scheduling && ScheduleModal && (
        <ScheduleModal
          quotes={quotes}
          todo={undated}
          blocked={wet}
          onClose={() => setScheduling(false)}
          onApply={(applied) => {
            setQuotes((rows) => rows.map((r) => { const a = applied.find((x) => x.id === r.id); return a ? { ...r, startDate: a.startDate } : r; }));
            setScheduling(false);
          }}
        />
      )}
    </div>
  );
}
