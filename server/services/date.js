/**
 * Parse VOLP's DD/MM/YYYY timestamps as Asia/Kolkata wall-clock time.
 * VOLP has emitted 12-hour, 24-hour, and inconsistent 24-hour + AM/PM forms.
 */
const IST_OFFSET = "+05:30";
const DATE_RE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?:\s+(AM|PM))?$/i;

const pad = value => String(value).padStart(2, "0");

export function parseVOLPDateTime(value) {
    if (value === null || value === undefined) return null;
    if (value instanceof Date) {
        if (!Number.isFinite(value.getTime())) throw new Error("Invalid Date object");
        return new Date(value.getTime());
    }
    if (typeof value !== "string") {
        throw new Error("Expected a date string, received " + typeof value);
    }

    const input = value.trim();
    if (!input) return null;

    const match = DATE_RE.exec(input);
    if (!match) throw new Error('Unsupported VOLP date format: "' + input + '"');

    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);
    const rawHour = Number(match[4]);
    const minute = Number(match[5]);
    const period = match[6]?.toUpperCase() ?? null;

    let hour;
    if (period) {
        // Hours 00 or 13-23 are already 24-hour values despite the suffix.
        // Hours 01-12 follow conventional AM/PM conversion.
        if (rawHour === 0 || rawHour > 12) {
            hour = rawHour;
        } else if (rawHour >= 1 && rawHour <= 12) {
            hour = (rawHour % 12) + (period === "PM" ? 12 : 0);
        } else {
            throw new Error("Invalid hour: " + rawHour);
        }
    } else {
        hour = rawHour;
    }

    if (!Number.isInteger(day) || !Number.isInteger(month) ||
        !Number.isInteger(year) || !Number.isInteger(rawHour) ||
        !Number.isInteger(minute) || year < 1 || year > 9999 ||
        month < 1 || month > 12 || hour < 0 || hour > 23 ||
        minute < 0 || minute > 59) {
        throw new Error('Invalid VOLP date/time: "' + input + '"');
    }

    // Date.UTC normalizes invalid calendar dates; compare components to reject them.
    const calendarCheck = new Date(Date.UTC(year, month - 1, day));
    if (calendarCheck.getUTCFullYear() !== year ||
        calendarCheck.getUTCMonth() !== month - 1 ||
        calendarCheck.getUTCDate() !== day) {
        throw new Error('Invalid calendar date: "' + input + '"');
    }

    const iso = String(year).padStart(4, "0") + "-" +
        pad(month) + "-" + pad(day) + "T" +
        pad(hour) + ":" + pad(minute) + ":00" + IST_OFFSET;

    const parsed = new Date(iso);
    if (!Number.isFinite(parsed.getTime())) {
        throw new Error('Unable to parse VOLP date: "' + input + '"');
    }
    return parsed;
}
