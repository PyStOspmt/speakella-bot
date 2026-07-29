import { formatInTimeZone, toZonedTime } from "date-fns-tz";

const VALID_TIMEZONES = [
  "Europe/Berlin",
  "Europe/Kyiv",
  "Europe/Moscow",
  "Europe/London",
  "Europe/Paris",
  "Europe/Madrid",
  "Europe/Rome",
  "Europe/Vienna",
  "Europe/Warsaw",
  "Europe/Amsterdam",
  "Europe/Brussels",
  "Europe/Prague",
  "Europe/Zurich",
  "Europe/Stockholm",
  "Europe/Oslo",
  "Europe/Copenhagen",
  "Europe/Helsinki",
  "Europe/Lisbon",
  "Europe/Athens",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "America/Mexico_City",
  "America/Sao_Paulo",
  "Asia/Tbilisi",
  "Asia/Yerevan",
  "Asia/Almaty",
  "Asia/Tashkent",
  "Asia/Yekaterinburg",
  "Asia/Kolkata",
  "Asia/Dubai",
  "Asia/Tokyo",
  "Asia/Shanghai",
  "Australia/Sydney",
  "UTC",
];

export function isValidTimezone(tz: string): boolean {
  try {
    toZonedTime(new Date(), tz);
    return true;
  } catch {
    return false;
  }
}

export function formatTimeInTz(
  date: Date,
  timezone: string,
  formatStr = "HH:mm",
): string {
  return formatInTimeZone(date, timezone, formatStr);
}

export function formatDateInTz(
  date: Date,
  timezone: string,
  formatStr = "d MMMM",
): string {
  return formatInTimeZone(date, timezone, formatStr);
}

export function todayInTz(timezone: string): string {
  return formatInTimeZone(new Date(), timezone, "yyyy-MM-dd");
}

export function getCurrentHourInTz(timezone: string): number {
  return parseInt(formatInTimeZone(new Date(), timezone, "H"), 10);
}

export function isQuietHours(
  quietHours: string | null,
  timezone: string,
): boolean {
  if (!quietHours) return false;

  const match = quietHours.match(/^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/);
  if (!match) return false;

  const [, startH, startM, endH, endM] = match;
  const currentHour = getCurrentHourInTz(timezone);
  const currentMin = parseInt(
    formatInTimeZone(new Date(), timezone, "m"),
    10,
  );
  const currentTotal = currentHour * 60 + currentMin;

  const startTotal = parseInt(startH) * 60 + parseInt(startM);
  const endTotal = parseInt(endH) * 60 + parseInt(endM);

  if (startTotal < endTotal) {
    return currentTotal >= startTotal && currentTotal < endTotal;
  }
  return currentTotal >= startTotal || currentTotal < endTotal;
}

export function getWeekRangeInTz(
  timezone: string,
): { start: string; end: string } {
  const now = toZonedTime(new Date(), timezone);

  const start = new Date(now);
  const end = new Date(now);
  end.setDate(now.getDate() + 6);

  return {
    start: formatInTimeZone(start, timezone, "yyyy-MM-dd"),
    end: formatInTimeZone(end, timezone, "yyyy-MM-dd"),
  };
}

export { VALID_TIMEZONES };

export function fmtTime(time: string): string {
  return time.length > 5 ? time.slice(0, 5) : time;
}
