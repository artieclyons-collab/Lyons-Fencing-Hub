// The "Booked jobs" tab: every accepted quote that hasn't been finished, one card per job, grouped by when it starts.
// Pure functions. A job is finished once its final (not deposit) invoice has gone out, or you tick it done (cash jobs),
// which is kept as a small System row in the expenses table (id "done-<quoteId>"), so no database column is needed.
import { fullAddress } from "./address";
import { itemsTotal, gstBreakdown, isDepositInvoice } from "./logic";
import { estimateHours, jobDays, jobLengthM, gateCount, postCount, worksSaturday, isIsoDate, addDaysIso } from "./jobSchedule";
import { isColorbondQuote, colourOnQuote, colourMap } from "./jobChecks";

export const DONE_PREFIX = "done-";

const tidy = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);
const round1 = (n) => Math.round(n * 10) / 10;

// invoices for one quote: linked to it, or naming its number in their notes
const invoicesFor = (q, invoices) =>
  invoices.filter((i) => (i.quoteId ? i.quoteId === q.id : q.docNumber && new RegExp(`\\b${q.docNumber}\\b`).test(String(i.notes || ""))));

// the Sunday that ends the week `iso` is in
const weekEnd = (iso) => addDaysIso(iso, (7 - new Date(`${iso}T00:00:00Z`).getUTCDay()) % 7);

export const SECTIONS = [
  ["week", "This week"],
  ["next", "Next week"],
  ["later", "Later"],
  ["undated", "Needs a date"],
  ["passed", "Date has passed, no final invoice yet"],
];

// -> { jobs, sections: [{ key, label, jobs }] }
export function bookedJobs({ quotes = [], invoices = [], expenses = [], today }) {
  const done = new Set(expenses.filter((e) => String(e.id).startsWith(DONE_PREFIX)).map((e) => String(e.id).slice(DONE_PREFIX.length)));
  const colours = colourMap(expenses);
  const open = quotes.filter((q) => q.status === "Accepted" && !done.has(q.id) && !invoicesFor(q, invoices).some((i) => !isDepositInvoice(i)));

  // several quotes for one client at one address on one date are one job on the day
  const groups = new Map();
  for (const q of open) {
    const key = `${tidy(q.clientName)}|${tidy(q.address)}|${isIsoDate(q.startDate) ? q.startDate : ""}`;
    groups.set(key, [...(groups.get(key) || []), q]);
  }

  const jobs = [...groups.entries()].map(([key, qs]) => {
    const first = qs[0];
    const start = isIsoDate(first.startDate) ? first.startDate : "";
    const hours = sum(qs, (q) => estimateHours(q).hours);
    const days = start ? jobDays({ startDate: start, durationHours: hours, workSaturday: qs.some(worksSaturday) ? "yes" : "" }) : [];
    const deposits = qs.flatMap((q) => invoicesFor(q, invoices).filter(isDepositInvoice));
    const needColour = qs.filter((q) => isColorbondQuote(q) && !colours[q.id] && !colourOnQuote(q));
    return {
      key,
      ids: qs.map((q) => q.id),
      docNumbers: qs.map((q) => q.docNumber).filter(Boolean),
      client: first.clientName || "Client",
      phone: qs.map((q) => q.clientPhone).find(Boolean) || "",
      address: fullAddress(first),
      types: [...new Set(qs.map((q) => q.jobType).filter(Boolean))],
      metres: round1(sum(qs, jobLengthM)),
      gates: sum(qs, gateCount),
      posts: sum(qs, postCount),
      removal: qs.some((q) => (q.items || []).some((i) => /^\s*(?:removal|removed)\b/i.test(i.desc || ""))),
      total: sum(qs, (q) => gstBreakdown(itemsTotal(q.items)).total),
      start,
      end: days.length ? days[days.length - 1].date : "",
      hours,
      deposit: !deposits.length ? "none" : deposits.every((i) => i.status === "Paid") ? "paid" : "unpaid",
      colorbond: qs.some(isColorbondQuote),
      colour: [...new Set(qs.map((q) => colours[q.id] || colourOnQuote(q)).filter(Boolean))].join(" / "),
      colourFor: needColour.map((q) => q.id),
    };
  });

  const thisSunday = weekEnd(today);
  const nextSunday = addDaysIso(thisSunday, 7);
  const sectionOf = (j) => (!j.start ? "undated" : j.end < today ? "passed" : j.start <= thisSunday ? "week" : j.start <= nextSunday ? "next" : "later");
  const sections = SECTIONS.map(([key, label]) => ({
    key,
    label,
    jobs: jobs.filter((j) => sectionOf(j) === key).sort((a, b) => (key === "passed" ? b.start.localeCompare(a.start) : a.start.localeCompare(b.start)) || a.client.localeCompare(b.client)),
  })).filter((s) => s.jobs.length);
  return { jobs, sections };
}
