
import {
  parseScheduledAt,
} from "../shared/scheduling.mjs";

// ==================================================
// ANALYTICS DATE RANGE UTILITIES
// ==================================================

export const DEFAULT_ANALYTICS_TIMEZONE =
  "America/New_York";

export const DEFAULT_ANALYTICS_DAYS = 21;

const formatterCache = new Map();

// ==================================================
// LOCAL DATE CONVERSION
// ==================================================

function getDateFormatter(timeZone) {
  if (!formatterCache.has(timeZone)) {
    formatterCache.set(
      timeZone,
      new Intl.DateTimeFormat(
        "en-US",
        {
          timeZone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }
      )
    );
  }

  return formatterCache.get(timeZone);
}

export function getLocalDate(
  timestamp,
  timeZone = DEFAULT_ANALYTICS_TIMEZONE
) {
  const date =
    timestamp instanceof Date
      ? timestamp
      : parseScheduledAt(timestamp);

  if (!Number.isFinite(date.getTime())) {
    throw new Error(
      "Invalid analytics timestamp."
    );
  }

  const parts = Object.fromEntries(
    getDateFormatter(timeZone)
      .formatToParts(date)
      .map((part) => [
        part.type,
        part.value,
      ])
  );

  return `${parts.year}-${parts.month}-${parts.day}`;
}

// ==================================================
// CALENDAR DATE VALIDATION
// ==================================================

export function validateCalendarDate(value) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
  ) {
    throw new Error(
      "Dates must use YYYY-MM-DD format."
    );
  }

  const date = new Date(
    `${value}T00:00:00.000Z`
  );

  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new Error(
      `Invalid calendar date: ${value}`
    );
  }

  return value;
}

// ==================================================
// CALENDAR DATE ARITHMETIC
// ==================================================

export function addCalendarDays(
  dateString,
  numberOfDays
) {
  validateCalendarDate(dateString);

  if (
    !Number.isSafeInteger(numberOfDays)
  ) {
    throw new Error(
      "Calendar day adjustment must be an integer."
    );
  }

  const date = new Date(
    `${dateString}T00:00:00.000Z`
  );

  date.setUTCDate(
    date.getUTCDate() + numberOfDays
  );

  return validateCalendarDate(
    date.toISOString().slice(0, 10)
  );
}

// ==================================================
// CREATE ANALYTICS DATE RANGE
// ==================================================

export function createDateRange({
  days,
  from,
  to,

  now = new Date(),

  timeZone =
    DEFAULT_ANALYTICS_TIMEZONE,
} = {}) {
  if (
    days !== undefined &&
    (
      from !== undefined ||
      to !== undefined
    )
  ) {
    throw new Error(
      "Use either --days or --from and --to."
    );
  }

  const today = getLocalDate(
    now,
    timeZone
  );

  // ------------------------------------------
  // Explicit calendar date range
  // ------------------------------------------

  if (
    from !== undefined ||
    to !== undefined
  ) {
    if (
      from === undefined ||
      to === undefined
    ) {
      throw new Error(
        "Both --from and --to are required."
      );
    }

    const start = validateCalendarDate(from);

    const end = validateCalendarDate(to);

    if (start > end) {
      throw new Error(
        "Analytics start date must precede or equal the end date."
      );
    }

    return {
      from: start,
      to: end,
      timeZone,
      mode: "explicit",
    };
  }

  // ------------------------------------------
  // Rolling calendar date range
  // ------------------------------------------

  const numberOfDays =
    days ?? DEFAULT_ANALYTICS_DAYS;

  if (
    !Number.isSafeInteger(numberOfDays) ||
    numberOfDays < 1 ||
    numberOfDays > 3660
  ) {
    throw new Error(
      "Analytics days must be an integer from 1 to 3660."
    );
  }

  return {
    from: addCalendarDays(
      today,
      -(numberOfDays - 1)
    ),

    to: today,

    timeZone,

    mode: "rolling",

    days: numberOfDays,
  };
}

// ==================================================
// DATE RANGE MEMBERSHIP
// ==================================================

export function isWithinDateRange(
  timestamp,
  range
) {
  const localDate = getLocalDate(
    timestamp,
    range.timeZone
  );

  return (
    localDate >= range.from &&
    localDate <= range.to
  );
}
