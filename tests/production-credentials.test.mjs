
import test from "node:test";
import assert from "node:assert/strict";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  getProductionHealthTargets,
  evaluateCredentialExpiration,
  getInfrastructureExpirationChecks,
  summarizeProductionHealth,
  runProductionHealth,
  formatProductionHealthMarkdown,
} from "../scripts/auth/check_production_credentials.mjs";

const NOW =
  new Date("2027-01-01T12:00:00Z");

const TOKEN =
  "synthetic-private-access-token";

// ==================================================
// CONFIGURATION FIXTURE
// ==================================================

function createConfig() {
  const config =
    structuredClone(
      loadConfig()
    );

  // Make the fixture independent of
  // actual production enable settings.

  for (
    const account
    of Object.values(
      config.accounts.accounts
    )
  ) {
    account.enabled = false;
  }

  for (
    const settings
    of Object.values(
      config.scheduler.platforms
    )
  ) {
    settings.enabled = false;
  }

  const gdd =
    config.accounts.accounts
      .garretts_dev_desk;

  gdd.enabled = true;

  for (const platform of [
    "threads",

    "bluesky",

    "mastodon",

    "instagram",
  ]) {
    config.scheduler.platforms[
      platform
    ].enabled = true;

    gdd.platforms[
      platform
    ].enabled = true;
  }

  return config;
}

function healthyResult(options) {
  return {
    account:
      options.account,

    platform:
      options.platform,

    purpose:
      options.purpose,

    status:
      "healthy",

    identity:
      "private-test-identity",

    detail:
      "identity_verified;scopes_not_tested",
  };
}

const env = {
  INSTAGRAM_GDD_TOKEN_EXPIRES_AT:
    "never",

  GITHUB_DISPATCH_PAT_EXPIRES_AT:
    "2027-06-01T12:00:00Z",

  THREADS_SECRET_UPDATE_PAT_EXPIRES_AT:
    "2027-06-01T12:00:00Z",
};

// ==================================================
// TARGET DISCOVERY
// ==================================================

test("Enabled GDD platforms become production health targets", () => {
  const targets =
    getProductionHealthTargets(
      createConfig()
    );

  assert.equal(
    targets.length,
    4
  );

  assert.deepEqual(
    targets.map(
      (target) =>
        target.platform
    ).sort(),

    [
      "bluesky",
      "instagram",
      "mastodon",
      "threads",
    ]
  );

  assert.ok(
    targets.every(
      (target) =>
        target.purpose === "publishing"
    )
  );
});

test("Globally disabled platforms are excluded", () => {
  const config = createConfig();

  config.scheduler.platforms
    .instagram.enabled = false;

  const targets =
    getProductionHealthTargets(
      config
    );

  assert.equal(
    targets.length,
    3
  );

  assert.ok(
    targets.every(
      (target) =>
        target.platform !== "instagram"
    )
  );
});

test("Account-specific disabled platforms are excluded", () => {
  const config = createConfig();

  config.accounts.accounts
    .garretts_dev_desk
    .platforms.mastodon.enabled = false;

  const targets =
    getProductionHealthTargets(
      config
    );

  assert.equal(
    targets.length,
    3
  );

  assert.ok(
    targets.every(
      (target) =>
        target.platform !== "mastodon"
    )
  );
});

test("Newly enabled account configurations are discovered", () => {
  const config = createConfig();

  const edge =
    config.accounts.accounts
      .edge_studio;

  edge.enabled = true;

  for (
    const settings
    of Object.values(edge.platforms)
  ) {
    settings.enabled = false;
  }

  edge.platforms.threads.enabled = true;

  const targets =
    getProductionHealthTargets(
      config
    );

  assert.equal(
    targets.length,
    5
  );

  assert.ok(
    targets.some(
      (target) =>
        target.account === "edge_studio" &&
        target.platform === "threads"
    )
  );
});

// ==================================================
// EXPIRATION METADATA
// ==================================================

test("Verified non-expiring metadata is informational", () => {
  const result =
    evaluateCredentialExpiration({
      name: "instagram",

      value: "never",

      now: NOW,
    });

  assert.equal(
    result.status,
    "informational"
  );

  assert.equal(
    result.expiration,
    "never"
  );
});

test("Upcoming expiration creates a warning", () => {
  const result =
    evaluateCredentialExpiration({
      name: "example",

      value:
        "2027-01-05T12:00:00Z",

      now: NOW,
    });

  assert.equal(
    result.status,
    "warning"
  );
});

test("Expired metadata creates a failure", () => {
  const result =
    evaluateCredentialExpiration({
      name: "example",

      value:
        "2026-12-31T12:00:00Z",

      now: NOW,
    });

  assert.equal(
    result.status,
    "failed"
  );
});

test("Invalid expiration metadata is not silently accepted", () => {
  const result =
    evaluateCredentialExpiration({
      name: "example",

      value: "not-a-date",

      now: NOW,
    });

  assert.equal(
    result.status,
    "warning"
  );

  assert.equal(
    result.expiration,
    null
  );
});

test("Missing required expiration metadata creates a warning", () => {
  const result =
    evaluateCredentialExpiration({
      name: "instagram",

      value: "",

      now: NOW,

      required: true,
    });

  assert.equal(
    result.status,
    "warning"
  );
});

test("Optional infrastructure metadata can be absent", () => {
  const results =
    getInfrastructureExpirationChecks({
      env: {},

      now: NOW,
    });

  assert.equal(
    results.length,
    2
  );

  assert.ok(
    results.every(
      (result) =>
        result.status === "informational"
    )
  );
});

// ==================================================
// SUMMARY BEHAVIOR
// ==================================================

test("Warnings and failures both require attention", () => {
  for (const status of [
    "warning",

    "failed",
  ]) {
    const summary =
      summarizeProductionHealth([
        { status },
      ]);

    assert.equal(
      summary.requiresAttention,
      true
    );
  }
});

test("Healthy and informational results do not fail monitoring", () => {
  const summary =
    summarizeProductionHealth([
      { status: "healthy" },

      { status: "informational" },
    ]);

  assert.equal(
    summary.requiresAttention,
    false
  );
});

// ==================================================
// COMPLETE PRODUCTION HEALTH
// ==================================================

test("Production checks explicitly select publishing credentials", async () => {
  const calls = [];

  const report =
    await runProductionHealth({
      config:
        createConfig(),

      env,

      now: NOW,

      async checkRunner({
        options,
      }) {
        calls.push(options);

        return [
          healthyResult(options),
        ];
      },
    });

  assert.equal(
    calls.length,
    4
  );

  assert.ok(
    calls.every(
      (call) =>
        call.purpose === "publishing"
    )
  );

  assert.equal(
    report.production_targets,
    4
  );

  assert.equal(
    report.summary.failed,
    0
  );

  assert.equal(
    report.summary.requiresAttention,
    false
  );
});

test("Missing production credentials cannot be treated as optional", async () => {
  const report =
    await runProductionHealth({
      config:
        createConfig(),

      env: {},

      now: NOW,

      async fetchImpl() {
        assert.fail(
          "Missing credentials must not make API requests."
        );
      },
    });

  const publishingChecks =
    report.checks.filter(
      (check) =>
        check.purpose === "publishing"
    );

  assert.equal(
    publishingChecks.length,
    4
  );

  assert.ok(
    publishingChecks.every(
      (check) =>
        check.status === "failed"
    )
  );
});

test("Unexpected skipped results are treated as failures", async () => {
  const report =
    await runProductionHealth({
      config:
        createConfig(),

      env,

      now: NOW,

      async checkRunner({
        options,
      }) {
        return [
          {
            ...healthyResult(options),

            status: "skipped",

            detail:
              "credential_not_configured",
          },
        ];
      },
    });

  assert.equal(
    report.summary.failed,
    4
  );
});

test("One platform failure does not prevent remaining checks", async () => {
  const visited = [];

  const report =
    await runProductionHealth({
      config:
        createConfig(),

      env,

      now: NOW,

      async checkRunner({
        options,
      }) {
        visited.push(
          options.platform
        );

        if (
          options.platform === "threads"
        ) {
          throw new Error(
            "Simulated failed request."
          );
        }

        return [
          healthyResult(options),
        ];
      },
    });

  assert.equal(
    visited.length,
    4
  );

  const threads =
    report.checks.find(
      (check) =>
        check.platform === "threads"
    );

  assert.equal(
    threads.status,
    "failed"
  );

  assert.equal(
    report.summary.requiresAttention,
    true
  );
});

test("Instagram expiration metadata is checked separately", async () => {
  const report =
    await runProductionHealth({
      config:
        createConfig(),

      env: {
        ...env,

        INSTAGRAM_GDD_TOKEN_EXPIRES_AT:
          "2027-01-03T12:00:00Z",
      },

      now: NOW,

      async checkRunner({
        options,
      }) {
        return [
          healthyResult(options),
        ];
      },
    });

  const expiration =
    report.checks.find(
      (check) =>
        check.platform === "instagram" &&
        check.purpose ===
          "expiration_metadata"
    );

  assert.equal(
    expiration.status,
    "warning"
  );

  assert.equal(
    report.summary.requiresAttention,
    true
  );
});

test("An empty production configuration is not considered healthy", async () => {
  const config = createConfig();

  config.accounts.accounts
    .garretts_dev_desk.enabled =
      false;

  const report =
    await runProductionHealth({
      config,

      env,

      now: NOW,

      async checkRunner() {
        assert.fail(
          "Unexpected health request."
        );
      },
    });

  assert.equal(
    report.production_targets,
    0
  );

  assert.equal(
    report.summary.requiresAttention,
    true
  );
});

// ==================================================
// REPORTING SECURITY
// ==================================================

test("Production reports exclude identities and credential values", async () => {
  const report =
    await runProductionHealth({
      config:
        createConfig(),

      env,

      now: NOW,

      async checkRunner({
        options,
      }) {
        return [
          {
            ...healthyResult(options),

            identity:
              TOKEN,

            accessToken:
              TOKEN,

            detail:
              TOKEN,
          },
        ];
      },
    });

  const json =
    JSON.stringify(report);

  const markdown =
    formatProductionHealthMarkdown(
      report
    );

  assert.equal(
    json.includes(TOKEN),
    false
  );

  assert.equal(
    markdown.includes(TOKEN),
    false
  );
});

test("Sanitized numeric API error codes are retained", async () => {
  const report =
    await runProductionHealth({
      config:
        createConfig(),

      env,

      now: NOW,

      async checkRunner({
        options,
      }) {
        return [
          {
            ...healthyResult(options),

            status: "failed",

            detail:
              "authentication_failed",

            httpStatus: 401,

            apiCode: 190,
          },
        ];
      },
    });

  const markdown =
    formatProductionHealthMarkdown(
      report
    );

  assert.ok(
    markdown.includes(
      "authentication_failed"
    )
  );

  assert.ok(
    markdown.includes("401")
  );

  assert.ok(
    markdown.includes("190")
  );
});

test("Health report identifies that no publication occurs", async () => {
  const report =
    await runProductionHealth({
      config:
        createConfig(),

      env,

      now: NOW,

      async checkRunner({
        options,
      }) {
        return [
          healthyResult(options),
        ];
      },
    });

  const markdown =
    formatProductionHealthMarkdown(
      report
    );

  assert.ok(
    markdown.includes(
      "do not publish content"
    )
  );
});
