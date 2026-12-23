// One round of the two-way Google Calendar sync (server only). Used by the hub while it's open (app/api/calendar/sync) and by
// the outside timer (app/api/leads/inbox), so the calendar keeps up even when the hub isn't open.
import { scheduleEvents } from "@/lib/schedule";
import { loadCredentials, createGoogleClient } from "@/lib/googleCalendar";
import { runSync } from "@/lib/googleSync";

// Only these can be changed in the hub by a calendar edit.
const ALLOWED = { quotes: ["startDate"], leads: ["visitDate", "visitTime"], invoices: ["dueDate"] };
const todayBrisbane = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Brisbane" }).format(new Date());

export function calendarClient() {
  const credentials = loadCredentials();
  if (!credentials) return null;
  return { credentials, google: createGoogleClient({ credentials, calendarId: process.env.GOOGLE_CALENDAR_ID, apiBase: process.env.GOOGLE_API_BASE || undefined, tokenUrl: process.env.GOOGLE_TOKEN_URL || undefined }) };
}

let running = null; // one round at a time on this server

// -> null (not set up) | { busy: true } | the sync result. Throws when the hub or the calendar can't be read.
export async function calendarRound(db) {
  const c = calendarClient();
  if (!c || !db) return null;
  if (running) return { busy: true };
  running = (async () => {
    const [leads, quotes, invoices] = await Promise.all(["leads", "quotes", "invoices"].map((t) => db.from(t).select("*")));
    const failed = [leads, quotes, invoices].find((r) => r.error);
    if (failed) throw new Error(`Couldn't read the hub's data: ${failed.error.message}`);
    return runSync({
      desired: scheduleEvents({ leads: leads.data || [], quotes: quotes.data || [], invoices: invoices.data || [] }),
      today: todayBrisbane(),
      client: c.google,
      applyHubUpdate: async ({ table, id, fields }) => {
        const okFields = ALLOWED[table];
        if (!okFields || Object.keys(fields).some((k) => !okFields.includes(k))) throw new Error(`Not allowed to change ${table}`);
        const { error } = await db.from(table).update(fields).eq("id", id);
        if (error) throw new Error(error.message);
      },
    });
  })();
  try {
    return await running;
  } finally {
    running = null;
  }
}
