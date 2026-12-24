/**
 * Organization-timezone-aware date/time helpers using standard Intl APIs.
 * Keeps attendance check-in/out times consistent even when an admin views
 * records from a browser in a different timezone than the organization.
 */

export const isValidTimeZone = (tz?: string | null): tz is string => {
  if (!tz || typeof tz !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export const resolveSafeTimeZone = (tz?: string | null): string => {
  if (isValidTimeZone(tz)) return tz;
  try {
    const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (isValidTimeZone(browserTz)) return browserTz;
  } catch { /* ignore */ }
  return 'UTC';
};

function getZonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour === '24' ? '00' : map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

/**
 * Format a Date as YYYY-MM-DD in the given IANA timezone.
 */
export const formatDateYMDInTimeZone = (date: Date, timeZone?: string | null): string => {
  const tz = resolveSafeTimeZone(timeZone);
  const p = getZonedParts(date, tz);
  return `${String(p.year).padStart(4, '0')}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
};

/**
 * Format an ISO timestamptz (or legacy bare HH:mm string) as HH:mm in the given IANA timezone.
 */
export const isoToZonedHHMM = (val: string | null | undefined, timeZone?: string | null): string => {
  if (!val) return '';
  if (/^\d{2}:\d{2}/.test(val)) return val.slice(0, 5);
  const d = new Date(val);
  if (isNaN(d.getTime())) return val;
  const tz = resolveSafeTimeZone(timeZone);
  const p = getZonedParts(d, tz);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
};

/**
 * Convert a wall-clock YYYY-MM-DD + HH:mm[:ss] in `timeZone` into a UTC ISO string.
 * When `rolloverAfterHHMM` is supplied and the target time is earlier (overnight shift),
 * advances the local calendar date by 1 day before converting.
 */
export const zonedHHMMToISO = (
  hhmm: string | undefined,
  dateYMD?: string,
  timeZone?: string | null,
  rolloverAfterHHMM?: string,
): string | null => {
  if (!hhmm || hhmm === '-' || String(hhmm).trim() === '') return null;
  if (/T\d{2}:\d{2}/.test(hhmm)) return hhmm;

  const tz = resolveSafeTimeZone(timeZone);
  const baseDate = dateYMD || formatDateYMDInTimeZone(new Date(), tz);
  const dateParts = baseDate.split('T')[0].split('-').map(Number);
  const timeParts = String(hhmm).split(':').map(Number);
  if (dateParts.length < 3 || timeParts.length < 2) return null;

  let [year, month, day] = dateParts;
  const hour = timeParts[0];
  const minute = timeParts[1];
  const second = timeParts[2] || 0;
  if ([year, month, day, hour, minute, second].some(n => Number.isNaN(n))) return null;

  if (rolloverAfterHHMM) {
    const afterNorm = rolloverAfterHHMM.slice(0, 5);
    const currNorm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    if (/^\d{2}:\d{2}$/.test(afterNorm) && currNorm < afterNorm) {
      const nextDay = new Date(Date.UTC(year, month - 1, day + 1));
      year = nextDay.getUTCFullYear();
      month = nextDay.getUTCMonth() + 1;
      day = nextDay.getUTCDate();
    }
  }

  // Two-pass UTC offset resolution handles DST transitions accurately.
  const wallAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  let utcMs = wallAsUtcMs;
  for (let i = 0; i < 2; i++) {
    const p = getZonedParts(new Date(utcMs), tz);
    const zonedAsUtcMs = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    utcMs = wallAsUtcMs - (zonedAsUtcMs - utcMs);
  }
  const finalDate = new Date(utcMs);
  return isNaN(finalDate.getTime()) ? null : finalDate.toISOString();
};
