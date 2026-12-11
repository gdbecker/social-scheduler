
// ==================================================
// SOCIAL SCHEDULER — CLOUDFLARE TRIGGER
//
// Responsibilities:
// 1. Evaluate Eastern Time dispatch schedules.
// 2. Reject delayed or invalid cron invocations.
// 3. Request GitHub Actions workflow executions.
// 4. Never publish social media content directly.
// ==================================================

// ==================================================
// SCHEDULING CONFIGURATION
// ==================================================

export const DEFAULT_TIMEZONE =
  "America/New_York";

export const MAX_TRIGGER_DELAY_MS =
  120_000;

export const GITHUB_REQUEST_TIMEOUT_MS =
  15_000;

export const DISPATCH_WINDOWS = Object.freeze([
  Object.freeze({
    name: "morning",

    start: "09:17",

    end: "10:00",

    intervalMinutes: 5,
  }),

  Object.freeze({
    name: "midday",

    start: "12:07",

    end: "13:00",

    intervalMinutes: 10,
  }),

  Object.freeze({
    name: "afternoon",

    start: "15:02",

    end: "16:00",

    intervalMinutes: 5,
  }),

  Object.freeze({
    name: "evening",

    start: "18:07",

    end: "19:00",

    intervalMinutes: 10,
  }),
]);

// ==================================================
// TIMEZONE UTILITIES
// ==================================================

const formatterCache = new Map();

function getFormatter(timeZone) {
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

          hour: "2-digit",

          minute: "2-digit",

          hourCycle: "h23",
        }
      )
    );
  }

  return formatterCache.get(
    timeZone
  );
}

function toMinutes(time) {
  if (
    typeof time !== "string" ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)
  ) {
    throw new Error(
      "Invalid publishing window time."
    );
  }

  const [hours, minutes] =
    time.split(":").map(Number);

  return hours * 60 + minutes;
}

export function getLocalTimeParts(
  timestamp,
  timeZone = DEFAULT_TIMEZONE
) {
  const date = new Date(timestamp);

  if (
    !Number.isFinite(date.getTime())
  ) {
    throw new Error(
      "Invalid scheduling timestamp."
    );
  }

  const parts = Object.fromEntries(
    getFormatter(timeZone)
      .formatToParts(date)
      .filter(
        (part) =>
          part.type !== "literal"
      )
      .map(
        (part) => [
          part.type,
          part.value,
        ]
      )
  );

  const minutes =
    Number(parts.hour) * 60 +
    Number(parts.minute);

  return {
    date:
      `${parts.year}-${parts.month}-${parts.day}`,

    time:
      `${parts.hour}:${parts.minute}`,

    minutes,
  };
}

// ==================================================
// PUBLISHING WINDOW EVALUATION
// ==================================================

export function getActiveWindow(
  timestamp,
  timeZone = DEFAULT_TIMEZONE
) {
  const local = getLocalTimeParts(
    timestamp,
    timeZone
  );

  return DISPATCH_WINDOWS.find(
    (window) => {
      const start =
        toMinutes(window.start);

      const end =
        toMinutes(window.end);

      return (
        local.minutes >= start &&
        local.minutes < end
      );
    }
  ) ?? null;
}

export function getDispatchSlot(
  timestamp,
  timeZone = DEFAULT_TIMEZONE
) {
  const local = getLocalTimeParts(
    timestamp,
    timeZone
  );

  const window = getActiveWindow(
    timestamp,
    timeZone
  );

  if (!window) {
    return null;
  }

  const elapsed =
    local.minutes -
    toMinutes(window.start);

  if (
    elapsed % window.intervalMinutes !== 0
  ) {
    return null;
  }

  return {
    window: window.name,

    localDate: local.date,

    localTime: local.time,

    scheduledAt:
      new Date(timestamp).toISOString(),
  };
}

// ==================================================
// CRON INVOCATION SAFETY
// ==================================================

export function evaluateTrigger({
  scheduledTime,

  now = Date.now(),

  timeZone = DEFAULT_TIMEZONE,
}) {
  if (
    !Number.isFinite(scheduledTime) ||
    !Number.isFinite(now)
  ) {
    return {
      eligible: false,

      reason: "invalid_timestamp",
    };
  }

  const delayMs =
    now - scheduledTime;

  if (
    delayMs < 0 ||
    delayMs > MAX_TRIGGER_DELAY_MS
  ) {
    return {
      eligible: false,

      reason: "stale_trigger",

      delayMs,
    };
  }

  const slot = getDispatchSlot(
    scheduledTime,
    timeZone
  );

  if (!slot) {
    return {
      eligible: false,

      reason: "not_dispatch_slot",
    };
  }

  const currentWindow =
    getActiveWindow(
      now,
      timeZone
    );

  const currentLocal =
    getLocalTimeParts(
      now,
      timeZone
    );

  if (
    !currentWindow ||
    currentWindow.name !== slot.window ||
    currentLocal.date !== slot.localDate
  ) {
    return {
      eligible: false,

      reason: "window_closed",
    };
  }

  return {
    eligible: true,

    reason: "dispatch_due",

    delayMs,

    slot,
  };
}

// ==================================================
// WORKER CONFIGURATION
// ==================================================

function requireValue(value, name) {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    throw new Error(
      `Missing Worker configuration: ${name}`
    );
  }

  return value.trim();
}

export function getMode(env) {
  const mode =
    env.SCHEDULER_MODE ??
    "disabled";

  if (
    ![
      "disabled",
      "preview",
      "live",
    ].includes(mode)
  ) {
    throw new Error(
      "Invalid SCHEDULER_MODE."
    );
  }

  return mode;
}

export function getGitHubConfig(env) {
  const owner = requireValue(
    env.GITHUB_OWNER,
    "GITHUB_OWNER"
  );

  const repository = requireValue(
    env.GITHUB_REPO,
    "GITHUB_REPO"
  );

  const workflow = requireValue(
    env.GITHUB_WORKFLOW,
    "GITHUB_WORKFLOW"
  );

  const ref = requireValue(
    env.GITHUB_REF,
    "GITHUB_REF"
  );

  const token = requireValue(
    env.GITHUB_DISPATCH_PAT,
    "GITHUB_DISPATCH_PAT"
  );

  if (
    !/^[a-zA-Z0-9-]+$/.test(owner) ||
    owner === "YOUR_GITHUB_USERNAME"
  ) {
    throw new Error(
      "Invalid GitHub repository owner."
    );
  }

  if (
    !/^[a-zA-Z0-9_.-]+$/.test(repository) ||
    repository === "." ||
    repository === ".."
  ) {
    throw new Error(
      "Invalid GitHub repository name."
    );
  }

  if (
    !/^[a-zA-Z0-9_.-]+\.ya?ml$/.test(workflow)
  ) {
    throw new Error(
      "Invalid GitHub workflow filename."
    );
  }

  if (ref !== "main") {
    throw new Error(
      "Scheduler dispatches must target main."
    );
  }

  return {
    owner,
    repository,
    workflow,
    ref,
    token,
  };
}

// ==================================================
// GITHUB DISPATCH PAYLOAD
// ==================================================

export function buildDispatchPayload({
  ref,

  scheduledTime,

  dryRun,
}) {
  if (
    !Number.isFinite(scheduledTime)
  ) {
    throw new Error(
      "Invalid dispatch timestamp."
    );
  }

  if (typeof dryRun !== "boolean") {
    throw new Error(
      "Invalid dry-run setting."
    );
  }

  return {
    ref,

    inputs: {
      platform: "all",

      account: "all",

      post_id: "",

      dry_run: dryRun,

      allow_late_posts: false,

      execution_source:
        "cloudflare",

      dispatch_time:
        new Date(scheduledTime)
          .toISOString(),
    },
  };
}

// ==================================================
// GITHUB ACTIONS API
// ==================================================

export async function dispatchWorkflow({
  env,

  scheduledTime,

  dryRun,

  fetchImpl = globalThis.fetch,
}) {
  const config =
    getGitHubConfig(env);

  const endpoint =
    "https://api.github.com/repos/" +
    `${encodeURIComponent(config.owner)}/` +
    `${encodeURIComponent(config.repository)}/` +
    "actions/workflows/" +
    `${encodeURIComponent(config.workflow)}/` +
    "dispatches";

  const payload =
    buildDispatchPayload({
      ref: config.ref,

      scheduledTime,

      dryRun,
    });

  let response;

  try {
    response = await fetchImpl(
      endpoint,
      {
        method: "POST",

        headers: {
          Accept:
            "application/vnd.github+json",

          Authorization:
            `Bearer ${config.token}`,

          "Content-Type":
            "application/json",

          "User-Agent":
            "social-scheduler-cloudflare",

          "X-GitHub-Api-Version":
            "2026-03-10",
        },

        body:
          JSON.stringify(payload),

        signal:
          AbortSignal.timeout(
            GITHUB_REQUEST_TIMEOUT_MS
          ),

        redirect:
          "manual",
      }
    );

  } catch (error) {
    // Preserve useful diagnostics without
    // exposing authentication credentials.

    const errorName =
      error instanceof Error
        ? error.name
        : "UnknownError";

    const rawMessage =
      error instanceof Error
        ? error.message
        : "Unknown request failure.";

    const safeMessage =
      rawMessage
        .split(config.token)
        .join("[REDACTED]")
        .replace(
          /Bearer\s+\S+/gi,
          "Bearer [REDACTED]"
        );

    console.error(
      "GitHub dispatch diagnostic:",
      JSON.stringify({
        errorName,
        message: safeMessage.slice(0, 500),
      })
    );

    // Do not retry ambiguous requests.

    throw new Error(
      "GitHub dispatch request failed or timed out."
    );
  }

  const requestId =
    response.headers.get(
      "x-github-request-id"
    ) ?? null;

  // GitHub API versions may acknowledge dispatch
  // with a response body or no response body.

  if (
    ![200, 201, 202, 204]
      .includes(response.status)
  ) {
    throw new Error(
      `GitHub dispatch rejected: HTTP ${response.status}` +
      (
        requestId
          ? ` (request ${requestId})`
          : ""
      )
    );
  }

  return {
    accepted: true,

    status:
      response.status,

    requestId,
  };
}

// ==================================================
// CRON PROCESSING
// ==================================================

export async function runScheduledTrigger({
  scheduledTime,

  env,

  now = Date.now(),

  fetchImpl = globalThis.fetch,

  logger = console,
}) {
  const mode = getMode(env);

  if (mode === "disabled") {
    return {
      status: "disabled",
    };
  }

  const timeZone =
    env.SCHEDULER_TIMEZONE ??
    DEFAULT_TIMEZONE;

  const decision =
    evaluateTrigger({
      scheduledTime,

      now,

      timeZone,
    });

  if (!decision.eligible) {
    // Avoid logging every ordinary minute
    // that is not a dispatch opportunity.

    if (
      decision.reason !==
      "not_dispatch_slot"
    ) {
      logger.warn(
        "Scheduler trigger skipped:",

        decision.reason
      );
    }

    return {
      status: "skipped",

      reason: decision.reason,
    };
  }

  const dryRun =
    mode === "preview";

  logger.log(
    "Dispatching Social Scheduler:",

    JSON.stringify({
      mode,

      window:
        decision.slot.window,

      localDate:
        decision.slot.localDate,

      localTime:
        decision.slot.localTime,

      scheduledAt:
        decision.slot.scheduledAt,

      delayMs:
        decision.delayMs,
    })
  );

  const result =
    await dispatchWorkflow({
      env,

      scheduledTime,

      dryRun,

      fetchImpl,
    });

  logger.log(
    "GitHub dispatch accepted:",

    JSON.stringify({
      status: result.status,

      requestId: result.requestId,

      dryRun,
    })
  );

  return {
    status: "dispatched",

    dryRun,

    slot: decision.slot,

    accepted: result.accepted,

    httpStatus: result.status,

    requestId: result.requestId,
  };
}

// ==================================================
// CLOUDFLARE WORKER ENTRY POINT
// ==================================================

export default {
  async scheduled(controller, env) {
    await runScheduledTrigger({
      scheduledTime:
        controller.scheduledTime,

      env,

      now:
        Date.now(),
    });
  },
};
