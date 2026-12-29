/** Opening hours for online orders. Times are "HH:MM" in the location's own time zone. */

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Index 0 = Sunday. null = closed that day. A closing time at or before opening runs past midnight. */
export type WeekHours = ({ open: string; close: string } | null)[];

// Canada and the US are separate: BC, Alberta and Manitoba no longer change their clocks (2026).
export const TIME_ZONES = [
  ["America/Vancouver", "British Columbia"],
  ["America/Edmonton", "Alberta"],
  ["America/Regina", "Saskatchewan"],
  ["America/Winnipeg", "Manitoba"],
  ["America/Toronto", "Ontario and Quebec"],
  ["America/Halifax", "Atlantic Canada"],
  ["America/St_Johns", "Newfoundland"],
  ["America/Los_Angeles", "US Pacific"],
  ["America/Denver", "US Mountain"],
  ["America/Phoenix", "Arizona"],
  ["America/Chicago", "US Central"],
  ["America/New_York", "US Eastern"],
  ["Asia/Kolkata", "India"],
] as const;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const mins = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));

/** Seven open/close pairs from the form. All blank = no hours set, so always open. */
export function cleanHours(rows: { open: string; close: string }[]): WeekHours | null {
  const week = DAYS.map((day, i) => {
    const { open = "", close = "" } = rows[i] ?? {};
    if (!open && !close) return null;
    if (!TIME.test(open) || !TIME.test(close)) throw new Error(`${day} needs both an opening and a closing time`);
    return { open, close };
  });
  return week.some(Boolean) ? week : null;
}

/** Day index and minutes past midnight on the store's own clock. */
function localTime(timeZone: string, now: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return { day: DAYS.indexOf(get("weekday") as (typeof DAYS)[number]), m: Number(get("hour")) * 60 + Number(get("minute")) };
}

export function isOpen(hours: WeekHours | null | undefined, timeZone: string, now = new Date()): boolean {
  if (!hours) return true;
  const { day, m } = localTime(timeZone, now);
  const today = hours[day];
  const yesterday = hours[(day + 6) % 7];
  if (today) {
    const [o, c] = [mins(today.open), mins(today.close)];
    if (c > o ? m >= o && m < c : m >= o) return true;
  }
  return !!yesterday && mins(yesterday.close) <= mins(yesterday.open) && m < mins(yesterday.close);
}

/** For a store that is closed now: "today at 5:00 PM", "tomorrow at ...", "Friday at ..." */
export function nextOpening(hours: WeekHours, timeZone: string, now = new Date()): string | null {
  const { day, m } = localTime(timeZone, now);
  for (let ahead = 0; ahead <= 7; ahead++) {
    const i = (day + ahead) % 7;
    const h = hours[i];
    if (!h || (ahead === 0 && mins(h.open) <= m)) continue;
    const when = ahead === 0 ? "today" : ahead === 1 ? "tomorrow" : ahead === 7 ? `next ${DAYS[i]}` : DAYS[i];
    return `${when} at ${timeLabel(h.open)}`;
  }
  return null;
}

/** "11:00" -> "11:00 AM" */
export function timeLabel(t: string) {
  const h = Number(t.slice(0, 2));
  return `${h % 12 || 12}:${t.slice(3)} ${h < 12 ? "AM" : "PM"}`;
}
