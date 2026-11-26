import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function isValidIanaTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("vi-VN", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function formatDateTime(
  value: Date | string,
  timeZone = "Asia/Ho_Chi_Minh",
  locale = "vi-VN",
): string {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  const safeTimeZone = isValidIanaTimeZone(timeZone)
    ? timeZone
    : "Asia/Ho_Chi_Minh";

  return new Intl.DateTimeFormat(locale, {
    timeZone: safeTimeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

/**
 * Converts a wall-clock `datetime-local` string ("YYYY-MM-DDTHH:mm") interpreted in the
 * given IANA timezone (e.g. "Asia/Ho_Chi_Minh") into an exact UTC ISO-8601 string.
 */
export function zonedLocalDateTimeToIso(
  localValue: string,
  timeZone = "Asia/Ho_Chi_Minh",
): string | null {
  const match =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
      localValue.trim(),
    );
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? "0");

  const safeTz = isValidIanaTimeZone(timeZone) ? timeZone : "Asia/Ho_Chi_Minh";
  const targetUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  if (Number.isNaN(targetUtcMs)) return null;

  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });

  const wallMsAt = (utcMs: number): number => {
    const parts = formatter.formatToParts(new Date(utcMs));
    const get = (type: string) =>
      Number(parts.find((p) => p.type === type)?.value ?? "0");
    return Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
      get("second"),
    );
  };

  // Two-pass fixed-point adjustment handles DST boundaries cleanly
  let guess = targetUtcMs;
  for (let i = 0; i < 2; i++) {
    const diff = wallMsAt(guess) - targetUtcMs;
    guess -= diff;
  }
  const result = new Date(guess);
  return Number.isNaN(result.getTime()) ? null : result.toISOString();
}
