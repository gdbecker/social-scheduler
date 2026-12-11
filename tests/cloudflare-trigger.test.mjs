
import test from "node:test";
import assert from "node:assert/strict";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  DISPATCH_WINDOWS,
  getLocalTimeParts,
  getActiveWindow,
  getDispatchSlot,
  evaluateTrigger,
  getMode,
  getGitHubConfig,
  buildDispatchPayload,
  dispatchWorkflow,
  runScheduledTrigger,
} from "../cloudflare/scheduler-trigger/worker.js";

// ==================================================
// TEST FIXTURES
// ==================================================

const WINTER_MORNING =
  Date.parse(
    "2027-01-05T14:17:00Z"
  );

const SUMMER_MORNING =
  Date.parse(
    "2027-07-05T13:17:00Z"
  );

const baseEnv = {
  GITHUB_OWNER: "example-user",

  GITHUB_REPO: "social-scheduler",

  GITHUB_WORKFLOW:
    "social-scheduler.yml",

  GITHUB_REF: "main",

  GITHUB_DISPATCH_PAT:
    "test-only-github-token",

  SCHEDULER_TIMEZONE:
    "America/New_York",

  SCHEDULER_MODE:
    "preview",
};

function createFixture({
  mode = "preview",

  responseStatus = 204,

  failRequest = false,
} = {}) {
  const calls = [];

  const logs = [];

  const env = {
    ...baseEnv,

    SCHEDULER_MODE: mode,
  };

  async function fetchImpl(
    url,
    options
  ) {
    calls.push({
      url: String(url),

      options,

      payload:
        JSON.parse(options.body),
    });

    if (failRequest) {
      throw new Error(
        "Simulated network failure."
      );
    }

    return new Response(
      null,

      {
        status: responseStatus,

        headers: {
          "x-github-request-id":
            "test-request-id",
        },
      }
    );
  }

  const logger = {
    log(...values) {
      logs.push(
        values.join(" ")
      );
    },

    warn(...values) {
      logs.push(
        values.join(" ")
      );
    },
  };

  async function run(
    scheduledTime =
      WINTER_MORNING,

    now =
      scheduledTime + 1000
  ) {
    return runScheduledTrigger({
      scheduledTime,

      now,

      env,

      fetchImpl,

      logger,
    });
  }

  return {
    calls,
    logs,
    env,
    run,
  };
}

// ==================================================
// TIMEZONE TESTS
// ==================================================

test("Winter timestamps use Eastern Standard Time", () => {
  const local = getLocalTimeParts(
    WINTER_MORNING
  );

  assert.equal(
    local.time,
    "09:17"
  );

  assert.equal(
    local.date,
    "2027-01-05"
  );
});

test("Summer timestamps use Eastern Daylight Time", () => {
  const local = getLocalTimeParts(
    SUMMER_MORNING
  );

  assert.equal(
    local.time,
    "09:17"
  );

  assert.equal(
    local.date,
    "2027-07-05"
  );
});

test("Midnight is represented as hour zero", () => {
  const local = getLocalTimeParts(
    Date.parse(
      "2027-01-05T05:00:00Z"
    )
  );

  assert.equal(
    local.time,
    "00:00"
  );

  assert.equal(
    local.minutes,
    0
  );
});

test("Invalid timestamps are rejected", () => {
  assert.throws(
    () => getLocalTimeParts(NaN)
  );
});

test("Invalid timezones are rejected", () => {
  assert.throws(
    () => getLocalTimeParts(
      WINTER_MORNING,

      "Invalid/Timezone"
    )
  );
});

// ==================================================
// DISPATCH SCHEDULE TESTS
// ==================================================

test("Morning publishing begins at 9:17 AM", () => {
  assert.equal(
    getDispatchSlot(
      WINTER_MORNING
    ).window,

    "morning"
  );
});

test("Morning does not dispatch before 9:17 AM", () => {
  assert.equal(
    getDispatchSlot(
      Date.parse(
        "2027-01-05T14:16:00Z"
      )
    ),

    null
  );
});

test("Minutes between dispatch opportunities are skipped", () => {
  assert.equal(
    getDispatchSlot(
      Date.parse(
        "2027-01-05T14:18:00Z"
      )
    ),

    null
  );
});

test("Morning has additional five-minute dispatches", () => {
  assert.equal(
    getDispatchSlot(
      Date.parse(
        "2027-01-05T14:22:00Z"
      )
    ).window,

    "morning"
  );
});

test("Midday publishing begins at 12:07 PM", () => {
  assert.equal(
    getDispatchSlot(
      Date.parse(
        "2027-01-05T17:07:00Z"
      )
    ).window,

    "midday"
  );
});

test("Midday dispatches every ten minutes", () => {
  assert.equal(
    getDispatchSlot(
      Date.parse(
        "2027-01-05T17:17:00Z"
      )
    ).window,

    "midday"
  );

  assert.equal(
    getDispatchSlot(
      Date.parse(
        "2027-01-05T17:12:00Z"
      )
    ),

    null
  );
});

test("Afternoon publishing begins at 3:02 PM", () => {
  assert.equal(
    getDispatchSlot(
      Date.parse(
        "2027-01-05T20:02:00Z"
      )
    ).window,

    "afternoon"
  );
});

test("Evening publishing begins at 6:07 PM", () => {
  assert.equal(
    getDispatchSlot(
      Date.parse(
        "2027-01-05T23:07:00Z"
      )
    ).window,

    "evening"
  );
});

test("Publishing windows have exclusive end boundaries", () => {
  assert.equal(
    getActiveWindow(
      Date.parse(
        "2027-01-05T15:00:00Z"
      )
    ),

    null
  );
});

test("Overnight dispatches are not permitted", () => {
  for (
    const hour
    of [0, 1, 2, 3, 4, 5, 6, 7, 8]
  ) {
    const utcHour =
      String(hour + 5)
        .padStart(2, "0");

    const timestamp =
      Date.parse(
        `2027-01-05T${utcHour}:17:00Z`
      );

    assert.equal(
      getDispatchSlot(timestamp),
      null
    );
  }
});

test("There are exactly 33 winter dispatch opportunities", () => {
  const start =
    Date.parse(
      "2027-01-05T05:00:00Z"
    );

  let count = 0;

  for (
    let minute = 0;
    minute < 1440;
    minute += 1
  ) {
    if (
      getDispatchSlot(
        start + minute * 60_000
      )
    ) {
      count += 1;
    }
  }

  assert.equal(count, 33);
});

test("There are exactly 33 summer dispatch opportunities", () => {
  const start =
    Date.parse(
      "2027-07-05T04:00:00Z"
    );

  let count = 0;

  for (
    let minute = 0;
    minute < 1440;
    minute += 1
  ) {
    if (
      getDispatchSlot(
        start + minute * 60_000
      )
    ) {
      count += 1;
    }
  }

  assert.equal(count, 33);
});

test("Worker windows match central scheduler configuration", () => {
  const config = loadConfig();

  const configured =
    config.scheduler.scheduler
      .publishing_windows;

  const workerWindows =
    DISPATCH_WINDOWS.map(
      ({ name, start, end }) => ({
        name,
        start,
        end,
      })
    );

  assert.deepEqual(
    workerWindows,

    configured.map(
      ({ name, start, end }) => ({
        name,
        start,
        end,
      })
    )
  );
});

// ==================================================
// CRON FRESHNESS TESTS
// ==================================================

test("Fresh cron invocations are eligible", () => {
  const decision =
    evaluateTrigger({
      scheduledTime:
        WINTER_MORNING,

      now:
        WINTER_MORNING + 1000,
    });

  assert.equal(
    decision.eligible,
    true
  );
});

test("Delayed cron invocations are rejected", () => {
  const decision =
    evaluateTrigger({
      scheduledTime:
        WINTER_MORNING,

      now:
        WINTER_MORNING + 180_000,
    });

  assert.equal(
    decision.eligible,
    false
  );

  assert.equal(
    decision.reason,
    "stale_trigger"
  );
});

test("Future cron timestamps are rejected", () => {
  const decision =
    evaluateTrigger({
      scheduledTime:
        WINTER_MORNING,

      now:
        WINTER_MORNING - 1000,
    });

  assert.equal(
    decision.eligible,
    false
  );
});

test("Invalid cron timestamps are rejected", () => {
  const decision =
    evaluateTrigger({
      scheduledTime: NaN,
    });

  assert.equal(
    decision.eligible,
    false
  );
});

test("Late-night delivery of a morning trigger is rejected", () => {
  const decision =
    evaluateTrigger({
      scheduledTime:
        WINTER_MORNING,

      now:
        Date.parse(
          "2027-01-06T07:00:00Z"
        ),
    });

  assert.equal(
    decision.eligible,
    false
  );
});

// ==================================================
// CONFIGURATION TESTS
// ==================================================

test("Worker defaults to disabled mode", () => {
  assert.equal(
    getMode({}),
    "disabled"
  );
});

test("Invalid Worker modes are rejected", () => {
  assert.throws(
    () => getMode({
      SCHEDULER_MODE:
        "unexpected",
    })
  );
});

test("GitHub credentials are required", () => {
  assert.throws(
    () => getGitHubConfig({
      ...baseEnv,

      GITHUB_DISPATCH_PAT: "",
    })
  );
});

test("Dispatches must target main", () => {
  assert.throws(
    () => getGitHubConfig({
      ...baseEnv,

      GITHUB_REF:
        "development",
    })
  );
});

// ==================================================
// PAYLOAD TESTS
// ==================================================

test("Cloudflare payload identifies external scheduling", () => {
  const payload =
    buildDispatchPayload({
      ref: "main",

      scheduledTime:
        WINTER_MORNING,

      dryRun: false,
    });

  assert.equal(
    payload.inputs.execution_source,

    "cloudflare"
  );

  assert.equal(
    payload.inputs.allow_late_posts,

    false
  );

  assert.equal(
    payload.inputs.dispatch_time,

    "2027-01-05T14:17:00.000Z"
  );
});

test("Cloudflare payload targets the full queue", () => {
  const payload =
    buildDispatchPayload({
      ref: "main",

      scheduledTime:
        WINTER_MORNING,

      dryRun: true,
    });

  assert.equal(
    payload.inputs.platform,

    "all"
  );

  assert.equal(
    payload.inputs.account,

    "all"
  );

  assert.equal(
    payload.inputs.post_id,

    ""
  );
});

// ==================================================
// WORKER MODE TESTS
// ==================================================

test("Disabled mode never contacts GitHub", async () => {
  const fixture = createFixture({
    mode: "disabled",
  });

  const result =
    await fixture.run();

  assert.equal(
    result.status,
    "disabled"
  );

  assert.equal(
    fixture.calls.length,
    0
  );
});

test("Preview mode dispatches a GitHub dry run", async () => {
  const fixture =
    createFixture();

  const result =
    await fixture.run();

  assert.equal(
    result.status,
    "dispatched"
  );

  assert.equal(
    fixture.calls.length,
    1
  );

  assert.equal(
    fixture.calls[0]
      .payload.inputs.dry_run,

    true
  );
});

test("Live mode dispatches an actual scheduled workflow", async () => {
  const fixture =
    createFixture({
      mode: "live",
    });

  await fixture.run();

  assert.equal(
    fixture.calls[0]
      .payload.inputs.dry_run,

    false
  );

  assert.equal(
    fixture.calls[0]
      .payload.inputs.allow_late_posts,

    false
  );
});

test("Non-dispatch minutes do not contact GitHub", async () => {
  const fixture =
    createFixture();

  const result =
    await fixture.run(
      WINTER_MORNING + 60_000
    );

  assert.equal(
    result.status,
    "skipped"
  );

  assert.equal(
    fixture.calls.length,
    0
  );
});

test("Stale triggers do not contact GitHub", async () => {
  const fixture =
    createFixture({
      mode: "live",
    });

  const result =
    await fixture.run(
      WINTER_MORNING,

      WINTER_MORNING + 180_000
    );

  assert.equal(
    result.status,
    "skipped"
  );

  assert.equal(
    fixture.calls.length,
    0
  );
});

// ==================================================
// HTTP REQUEST TESTS
// ==================================================

test("Worker calls the correct GitHub dispatch endpoint", async () => {
  const fixture =
    createFixture();

  await fixture.run();

  assert.equal(
    fixture.calls[0].url,

    "https://api.github.com/repos/" +
    "example-user/social-scheduler/" +
    "actions/workflows/" +
    "social-scheduler.yml/dispatches"
  );

  assert.equal(
    fixture.calls[0].options.method,

    "POST"
  );
});

test("GitHub authentication uses a bearer token", async () => {
  const fixture =
    createFixture();

  await fixture.run();

  const headers = new Headers(
    fixture.calls[0]
      .options.headers
  );

  assert.equal(
    headers.get("Authorization"),

    `Bearer ${baseEnv.GITHUB_DISPATCH_PAT}`
  );
});

test("GitHub HTTP 204 is accepted", async () => {
  const fixture =
    createFixture({
      responseStatus: 204,
    });

  const result =
    await fixture.run();

  assert.equal(
    result.accepted,
    true
  );

  assert.equal(
    result.status === "dispatched",
    true
  );
});

test("GitHub HTTP 200 is accepted", async () => {
  const fixture =
    createFixture({
      responseStatus: 200,
    });

  const result =
    await fixture.run();

  assert.equal(
    result.accepted,
    true
  );
});

test("GitHub permission errors are reported", async () => {
  const fixture =
    createFixture({
      responseStatus: 403,
    });

  await assert.rejects(
    () => fixture.run(),

    /HTTP 403/
  );
});

test("GitHub validation errors are reported", async () => {
  const fixture =
    createFixture({
      responseStatus: 422,
    });

  await assert.rejects(
    () => fixture.run(),

    /HTTP 422/
  );
});

test("Network failures do not trigger automatic retries", async () => {
  const fixture =
    createFixture({
      failRequest: true,
    });

  await assert.rejects(
    () => fixture.run(),

    /failed or timed out/
  );

  assert.equal(
    fixture.calls.length,
    1
  );
});

test("GitHub credentials are not included in logs", async () => {
  const fixture =
    createFixture();

  await fixture.run();

  assert.equal(
    fixture.logs.join("\n")
      .includes(
        baseEnv.GITHUB_DISPATCH_PAT
      ),

    false
  );
});

test("GitHub credentials are not included in error messages", async () => {
  await assert.rejects(
    () => dispatchWorkflow({
      env: baseEnv,

      scheduledTime:
        WINTER_MORNING,

      dryRun: true,

      async fetchImpl() {
        throw new Error(
          baseEnv.GITHUB_DISPATCH_PAT
        );
      },
    }),

    (error) => {
      assert.equal(
        error.message.includes(
          baseEnv.GITHUB_DISPATCH_PAT
        ),

        false
      );

      return true;
    }
  );
});
