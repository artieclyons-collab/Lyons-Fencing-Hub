"use client";
// Board card: first replies to new email enquiries, written for you. Check or edit the words and press Send; nothing goes until you do.
// Skip removes the draft without sending anything. See lib/replyQueue.js.
import { useMemo, useState } from "react";
import { Mail, Send, X } from "lucide-react";
import { replyDrafts, replyId } from "@/lib/replyQueue";
import { hasQuote } from "@/lib/leadQuotes";

function Draft({ d, lead, onSkip, onSent }) {
  const [subject, setSubject] = useState(d.subject);
  const [body, setBody] = useState(d.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async () => {
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/email/reply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ leadId: d.leadId, subject, body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't send that.");
      onSent();
    } catch (e) { setError(e.message || "Couldn't send that."); setBusy(false); }
  };
  return (
    <div className="email-others" style={{ marginBottom: 10 }}>
      <div className="upcoming-name">{lead.name} <span className="calc-note" style={{ margin: 0 }}>{lead.email}</span></div>
      {lead.notes && <div className="calc-note" style={{ margin: 0 }}>They wrote: {String(lead.notes).split("\n")[0].slice(0, 220)}</div>}
      <label className="field"><span>Subject</span><input value={subject} onChange={(e) => setSubject(e.target.value)} /></label>
      <label className="field"><span>Your reply (your sign-off, signature and logo are added)</span><textarea rows={7} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      {error && <p className="calc-note" style={{ color: "var(--bad)", margin: 0 }}>{error}</p>}
      <div className="modal-actions" style={{ marginTop: 4 }}>
        <button type="button" className="btn-ghost" onClick={onSkip} disabled={busy}><X size={14} /> Don't send</button>
        <button type="button" className="btn-primary" onClick={send} disabled={busy || !body.trim()}><Send size={15} /> {busy ? "Sending…" : "Send"}</button>
      </div>
    </div>
  );
}

export default function ReplyQueue({ expenses = [], setExpenses, leads = [], quotes = [] }) {
  const drafts = useMemo(() => replyDrafts(expenses), [expenses]);
  // (once a visit is booked or they have a quote, a "I'll be in touch to arrange a time" reply is out of date: it goes)
  const waiting = drafts.map((d) => ({ d, lead: leads.find((l) => l.id === d.leadId) })).filter((x) => x.lead && ["New", "Contacted"].includes(x.lead.status) && !x.lead.visitDate && !hasQuote(x.lead, quotes));
  if (!waiting.length) return null;
  const drop = (leadId) => setExpenses?.((es) => es.filter((e) => e.id !== replyId(leadId)));
  return (
    <div className="panel" style={{ borderColor: "var(--hivis)" }}>
      <div className="panel-head"><Mail size={16} /><span>Replies ready to send ({waiting.length})</span></div>
      {waiting.map(({ d, lead }) => (
        <Draft key={d.leadId} d={d} lead={lead} onSkip={() => drop(d.leadId)} onSent={() => { drop(d.leadId); window.dispatchEvent(new Event("hub-refresh")); }} />
      ))}
    </div>
  );
}
