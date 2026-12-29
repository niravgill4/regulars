function parts(instant: number, timeZone: string) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  });
  const p = Object.fromEntries(format.formatToParts(instant).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, asUtc: Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}Z`) };
}

export const todayIn = (timeZone: string, now: Date) => parts(now.getTime(), timeZone).date;

/** The offset, like -05:00, in force at a local date and time. */
export function utcOffset(timeZone: string, date: string, time: string): string {
  const wall = Date.parse(`${date}T${time}Z`);
  const offsetAt = (instant: number) => parts(instant, timeZone).asUtc - instant;
  // Second pass corrects the guess when it lands across a daylight saving change.
  const minutes = Math.round(offsetAt(wall - offsetAt(wall)) / 60_000);
  const abs = Math.abs(minutes);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${minutes < 0 ? '-' : '+'}${two(Math.floor(abs / 60))}:${two(abs % 60)}`;
}
