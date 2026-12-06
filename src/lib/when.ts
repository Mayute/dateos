// Turns the planner's "When" choice (Tonight, This Weekend, ...) into a real calendar date
// using the user's own device clock, so the model knows the weekday, the date and the season.

/** Calendar-day arithmetic (not 24-hour blocks), so daylight-saving changes cannot shift the date. */
function addDays(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

const fmtDay = (d: Date) =>
  d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

const fmtTime = (d: Date) =>
  d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

/** The next date (today counts) that falls on `weekday` (0 = Sunday ... 6 = Saturday). */
function nextWeekday(from: Date, weekday: number): Date {
  const diff = (weekday - from.getDay() + 7) % 7;
  return addDays(from, diff);
}

/**
 * Lines added to the prompt so the model can pick venues that are open that day.
 * `now` is injectable for tests.
 */
export function resolveWhen(dayTime: string, now: Date = new Date()): string {
  switch (dayTime) {
    case 'Tonight':
      return `- Date: ${fmtDay(now)} (tonight)\n- Current local time: ${fmtTime(now)} — the first stop must start at least 45 minutes from now`;
    case 'Saturday Night': {
      // Saturday itself counts, unless it is already past midnight-ish late night.
      const d = nextWeekday(now, 6);
      return `- Date: ${fmtDay(d)} (Saturday night)`;
    }
    case 'Sunday Brunch': {
      // On a Sunday afternoon brunch is over, so use next Sunday.
      let d = nextWeekday(now, 0);
      if (now.getDay() === 0 && now.getHours() >= 14) d = addDays(d, 7);
      return `- Date: ${fmtDay(d)} (Sunday brunch)`;
    }
    case 'This Weekend': {
      const sat = nextWeekday(now, 6);
      const sun = addDays(sat, 1);
      if (now.getDay() === 0) return `- Date: ${fmtDay(now)} (the weekend is almost over; plan for today)`;
      return `- Date: this weekend, either ${fmtDay(sat)} or ${fmtDay(sun)} — choose venues that are open on BOTH days`;
    }
    default:
      return `- Date: ${fmtDay(now)} (today)`;
  }
}
