// Dates are YYYY-MM-DD strings in the vendor's timezone. Weeks start on Monday.
const DAY = 86_400_000;
const at = (date: string) => Date.parse(`${date}T00:00Z`);

export const todayIn = (timeZone: string, now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
export const addDays = (date: string, days: number) => new Date(at(date) + days * DAY).toISOString().slice(0, 10);
export const daysBetween = (from: string, to: string) => Math.round((at(to) - at(from)) / DAY);
export const weekStart = (date: string) => addDays(date, -((new Date(at(date)).getUTCDay() + 6) % 7));

export const formatDate = (date: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }) =>
  new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' }).format(at(date));
export const formatTime = (time: string) =>
  new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(Date.parse(`2000-01-01T${time}Z`));
/** "5 to 9 PM", or "17:00 to 21:00" where people use the 24-hour clock. */
export function formatHours(start: string, end: string) {
  const one = (time: string) => {
    const twelve = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12;
    const at = Date.parse(`2000-01-01T${time}Z`);
    return twelve && time.endsWith(':00') ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', timeZone: 'UTC' }).format(at) : formatTime(time);
  };
  const [a, b] = [one(start), one(end)], half = a.match(/\s?[AP]M$/i)?.[0];
  return `${half && b.endsWith(half) ? a.slice(0, -half.length) : a} to ${b}`;
}

/** "Today", "Yesterday" or the date, with the year when it is not this one. */
export function relativeDate(date: string, today: string) {
  if (date === today) return 'Today';
  if (date === addDays(today, -1)) return 'Yesterday';
  return formatDate(date, { weekday: 'short', month: 'short', day: 'numeric', ...(date.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) });
}
