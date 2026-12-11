
import {
  timeToMinutes,
} from "./config.mjs";

// ==================================================
// TIMESTAMP VALIDATION
// ==================================================

export function parseScheduledAt(value) {
  if (typeof value !== "string") {
    throw new Error(
      "scheduled_at must be a string."
    );
  }

  const match = value.match(
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/
  );

  if (!match) {
    throw new Error(
      "scheduled_at must be an ISO timestamp with an explicit timezone."
    );
  }

  const [
    ,
    yearText,
    monthText,
    dayText,
    hourText,
    minuteText,
    secondText,
  ] = match;

  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const hour = Number(hourText);
  const minute = Number(minuteText);
  const second = Number(secondText);

  const leapYear =
    year % 4 === 0 &&
    (
      year % 100 !== 0 ||
      year % 400 === 0
    );

  const daysPerMonth = [
    31,
    leapYear ? 29 : 28,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31,
  ];

  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > daysPerMonth[month - 1] ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    throw new Error(
      "scheduled_at contains an invalid calendar date or time."
    );
  }

  const timestamp = new Date(value);

  if (!Number.isFinite(timestamp.getTime())) {
    throw new Error(
      "Invalid scheduled_at timestamp."
    );
  }

  return timestamp;
}

// ==================================================
// TIMEZONE UTILITIES
// ==================================================

export function formatLocalTime(
  date,
  timezone
) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    dateStyle: "medium",
    timeStyle: "long",
  }).format(date);
}

export function getLocalMinutes(
  date,
  timezone
) {
  const parts = new Intl.DateTimeFormat(
    "en-US",
    {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }
  ).formatToParts(date);

  const hour = Number(
    parts.find(
      (part) => part.type === "hour"
    ).value
  );

  const minute = Number(
    parts.find(
      (part) => part.type === "minute"
    ).value
  );

  return hour * 60 + minute;
}

// ==================================================
// PUBLISHING WINDOWS
// ==================================================

export function getPublishingWindow(
  settings,
  now = new Date()
) {
  const current = getLocalMinutes(
    now,
    settings.timezone
  );

  for (const window of settings.publishing_windows) {
    const start = timeToMinutes(window.start);
    const end = timeToMinutes(window.end);

    if (
      current >= start &&
      current < end
    ) {
      return window;
    }
  }

  return null;
}

export function isInsidePublishingWindow(
  settings,
  now = new Date()
) {
  return Boolean(
    getPublishingWindow(settings, now)
  );
}

// ==================================================
// RUNTIME OPTIONS
// ==================================================

function readBoolean(value, defaultValue) {
  if (value === undefined) {
    return defaultValue;
  }

  if (value === "true") {
    return true;
  }

  if (value === "false") {
    return false;
  }

  throw new Error(
    "Boolean environment options must be true or false."
  );
}

export function getRuntimeOptions(
  config,
  env = process.env
) {
  const executionSource =
    env.EXECUTION_SOURCE ?? "manual";

  const manualRun =
    env.GITHUB_EVENT_NAME === "workflow_dispatch" &&
    executionSource === "manual";

  const dryRun = readBoolean(
    env.DRY_RUN,
    false
  );

  const allowLatePosts =
    manualRun &&
    readBoolean(
      env.ALLOW_LATE_POSTS,
      false
    );

  const maxLatenessMinutes = Number(
    env.MAX_LATENESS_MINUTES ??
    config.scheduler.scheduler.max_lateness_minutes
  );

  if (
    !Number.isFinite(maxLatenessMinutes) ||
    maxLatenessMinutes <= 0
  ) {
    throw new Error(
      "Maximum lateness must be a positive number."
    );
  }

  return {
    manualRun,
    dryRun,
    allowLatePosts,
    maxLatenessMinutes,

    targetPlatform:
      env.TARGET_PLATFORM || "all",

    targetAccount:
      env.TARGET_ACCOUNT || "all",

    targetPostId:
      env.TARGET_POST_ID || null,
  };
}

// ==================================================
// POST ELIGIBILITY
// ==================================================

export function getLatenessMinutes(
  scheduledAt,
  now = new Date()
) {
  return (
    (now.getTime() - scheduledAt.getTime()) /
    60_000
  );
}

export function evaluateSchedule({
  scheduledAt,
  settings,
  options,
  now = new Date(),
}) {
  const scheduled =
    scheduledAt instanceof Date
      ? scheduledAt
      : parseScheduledAt(scheduledAt);

  if (!Number.isFinite(scheduled.getTime())) {
    throw new Error(
      "Invalid scheduled timestamp."
    );
  }

  if (!Number.isFinite(now.getTime())) {
    throw new Error(
      "Invalid current timestamp."
    );
  }

  const latenessMinutes = getLatenessMinutes(
    scheduled,
    now
  );

  if (scheduled > now) {
    return {
      eligible: false,
      status: "future",
      reason: "Scheduled time has not arrived.",
      latenessMinutes,
    };
  }

  if (
    !options.allowLatePosts &&
    latenessMinutes > options.maxLatenessMinutes
  ) {
    return {
      eligible: false,
      status: "missed",
      reason:
        `Exceeded ${options.maxLatenessMinutes}-minute posting limit.`,
      latenessMinutes,
    };
  }

  if (
    !options.manualRun &&
    !isInsidePublishingWindow(settings, now)
  ) {
    return {
      eligible: false,
      status: "deferred",
      reason:
        "Outside the permitted publishing window.",
      latenessMinutes,
    };
  }

  return {
    eligible: true,
    status: "due",
    reason: null,
    latenessMinutes,
  };
}

// ==================================================
// PRE-PUBLICATION SAFEGUARD
// ==================================================

export class SchedulingError extends Error {
  constructor(decision) {
    super(decision.reason);

    this.name = "SchedulingError";
    this.decision = decision;
  }
}

export function assertPublishingAllowed({
  scheduledAt,
  settings,
  options,
  now = new Date(),
}) {
  const decision = evaluateSchedule({
    scheduledAt,
    settings,
    options,
    now,
  });

  if (!decision.eligible) {
    throw new SchedulingError(decision);
  }

  return decision;
}
