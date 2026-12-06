"use client";
// Board card: messages the hub wasn't sure were enquiries (they might be a customer in different words). Nothing is made a lead until you tap
// "It's a lead"; "Not a lead" clears it. They're kept for two weeks. See lib/unsure.js and lib/enquiryAi.js.
import { useMemo } from "react";
import { HelpCircle, Check, X } from "lucide-react";
import { unsureList, UNSURE_ID } from "@/lib/unsure";
import { uid, today } from "@/lib/logic";
import { localPhone } from "@/lib/enquiry";
import { findJobType } from "@/lib/enquiry";

const digits = (s) => String(s || "").replace(/\D/g, "");

export default function NotSure({ expenses = [], setExpenses, setLeads }) {
  const items = useMemo(() => unsureList(expenses), [expenses]);
  if (!items.length) return null;

  const write = (rest) => setExpenses?.((es) => {
    const others = es.filter((e) => e.id !== UNSURE_ID);
    return rest.length ? [{ id: UNSURE_ID, category: "System", description: JSON.stringify(rest), amount: "0", date: today() }, ...others] : others;
  });
  const drop = (id) => write(items.filter((x) => x.id !== id));
  const makeLead = (it) => {
    const phone = digits(it.from).length >= 8 ? localPhone(it.from) : "";
    const row = {
      id: uid(), name: it.name || (phone ? `Enquiry ${phone}` : it.from || "Enquiry"), phone, email: it.email || "", address: "",
      jobType: findJobType(it.text), status: "New", notes: it.text, createdAt: today(), source: it.channel,
    };
    setLeads?.((ls) => [row, ...ls]);
    drop(it.id);
  };

  return (
    <div className="panel">
      <div className="panel-head"><HelpCircle size={16} /><span>Not sure about ({items.length})</span></div>
      <p className="calc-note" style={{ margin: "0 0 8px" }}>These might be customers but weren't clear enough to make a lead. Nothing is made until you tap It's a lead.</p>
      {items.map((it) => (
        <div key={it.id} className="text-row">
          <div className="upcoming-date">{it.channel === "email" ? "Email" : "Text"}</div>
          <div className="text-main">
            <div className="upcoming-name">{it.name || it.from || "Someone"}</div>
            <div className="upcoming-sub">{it.text}</div>
            {it.reason && <div className="calc-note" style={{ margin: "2px 0 0" }}>{it.reason}</div>}
            <div className="text-actions">
              <button className="btn-primary small" onClick={() => makeLead(it)}><Check size={13} /> It's a lead</button>
              <button className="btn-ghost small" onClick={() => drop(it.id)}><X size={13} /> Not a lead</button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
