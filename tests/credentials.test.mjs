
import test from "node:test";
import assert from "node:assert/strict";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  parseHealthArguments,
  classifyCredentialError,
  assessExpiration,
  checkInstagram,
  runCredentialChecks,
} from "../scripts/auth/check_credentials.mjs";

// ==================================================
// FIXTURES
// ==================================================

const config = loadConfig();

const NOW =
  new Date("2027-01-01T12:00:00Z");

const USER_ID =
  "17841401234567890";

const MEDIA_ID =
  "17918195224117851";

const TOKEN =
  "fake-instagram-token";

const credentials = {
  userId: USER_ID,
  username: "gdd_example",
  accessToken: TOKEN,
  apiVersion: "v25.0",
  expiresAt: "2027-03-01T12:00:00Z",
  authMode: "unified_login",
};

function createMockApi({
  failAuthentication = false,
  noMedia = false,
  emptyInsights = false,
  denyInsights = false,
} = {}) {
  const calls = [];

  async function fetchImpl(
    input,
    options
  ) {
    const url = new URL(input);

    calls.push({
      pathname: url.pathname,
      method: options.method,
    });

    if (failAuthentication) {
      return Response.json({
        error: {
          code: 190,
          message: "Simulated failure.",
        },
      }, {
        status: 401,
      });
    }

    if (
      url.pathname.endsWith(
        "/me/assigned_instagram_accounts"
      )
    ) {
      assert.equal(
        url.origin,
        "https://graph.facebook.com"
      );

      return Response.json({
        data: [
          {
            id: USER_ID,
            username: "gdd_example",
          },
        ],
      });
    }

    if (
      url.pathname.endsWith(
        "/content_publishing_limit"
      )
    ) {
      return Response.json({
        data: [
          {
            quota_usage: 2,
          },
        ],
      });
    }

    if (url.pathname.endsWith("/media")) {
      return Response.json({
        data: noMedia
          ? []
          : [{ id: MEDIA_ID }],
      });
    }

    if (
      url.pathname.endsWith("/insights")
    ) {
      if (denyInsights) {
        return Response.json({
          error: {
            code: 200,
            message: "Permission denied.",
          },
        }, {
          status: 403,
        });
      }

      return Response.json({
        data: emptyInsights
          ? []
          : [
              {
                name: "reach",
                period: "lifetime",
                values: [
                  { value: 100 },
                ],
              },
            ],
      });
    }

    throw new Error(
      "Unexpected test API request."
    );
  }

  return {
    calls,
    fetchImpl,
  };
}

// ==================================================
// ARGUMENT AND EXPIRATION TESTS
// ==================================================

test("Credential checks default to GDD", () => {
  assert.equal(
    parseHealthArguments([]).account,
    "garretts_dev_desk"
  );
});

test("Explicit platform filters are supported", () => {
  const options =
    parseHealthArguments([
      "--platform=instagram",
      "--purpose=analytics",
    ]);

  assert.equal(
    options.platform,
    "instagram"
  );

  assert.equal(
    options.purpose,
    "analytics"
  );
});

test("Invalid platform selections are rejected", () => {
  assert.throws(
    () => parseHealthArguments([
      "--platform=unknown",
    ])
  );
});

test("Invalid credentials are identified", () => {
  assert.equal(
    classifyCredentialError({
      status: 401,
      apiCode: 190,
    }),
    "authentication_failed"
  );
});

test("Expiration warnings begin seven days before expiry", () => {
  assert.equal(
    assessExpiration(
      "2027-01-07T12:00:00Z",
      NOW
    ),
    "expiring_soon"
  );
});

test("Expired tokens are identified", () => {
  assert.equal(
    assessExpiration(
      "2026-12-31T12:00:00Z",
      NOW
    ),
    "expired"
  );
});

test("Unknown expiration is not fabricated", () => {
  assert.equal(
    assessExpiration(null, NOW),
    "unknown"
  );
});

// ==================================================
// INSTAGRAM CAPABILITY CHECKS
// ==================================================

test("Instagram publishing preflight checks identity and quota access", async () => {
  const api = createMockApi();

  const result =
    await checkInstagram({
      credentials,
      purpose: "publishing",
      fetchImpl: api.fetchImpl,
      now: NOW,
    });

  assert.equal(
    result.status,
    "healthy"
  );

  assert.equal(
    result.detail,
    "identity_verified;publishing_limit_accessible"
  );

  assert.equal(
    api.calls.length,
    2
  );

  assert.ok(
    api.calls.every(
      (call) => call.method === "GET"
    )
  );
});

test("Instagram analytics checks existing media Insights", async () => {
  const api = createMockApi();

  const result =
    await checkInstagram({
      credentials,
      purpose: "analytics",
      fetchImpl: api.fetchImpl,
      now: NOW,
    });

  assert.equal(
    result.status,
    "healthy"
  );

  assert.equal(
    api.calls.length,
    3
  );
});

test("Accounts without media return a warning", async () => {
  const api = createMockApi({
    noMedia: true,
  });

  const result =
    await checkInstagram({
      credentials,
      purpose: "analytics",
      fetchImpl: api.fetchImpl,
      now: NOW,
    });

  assert.equal(
    result.status,
    "warning"
  );

  assert.equal(
    api.calls.length,
    2
  );
});

test("Empty Insights responses return a warning", async () => {
  const api = createMockApi({
    emptyInsights: true,
  });

  const result =
    await checkInstagram({
      credentials,
      purpose: "analytics",
      fetchImpl: api.fetchImpl,
      now: NOW,
    });

  assert.equal(
    result.status,
    "warning"
  );
});

// ==================================================
// CENTRAL HEALTH CHECK INTEGRATION
// ==================================================

const env = {
  INSTAGRAM_GDD_USER_ID: USER_ID,
  INSTAGRAM_GDD_USERNAME: "gdd_example",

  INSTAGRAM_GDD_ACCESS_TOKEN: TOKEN,

  INSTAGRAM_GDD_ANALYTICS_ACCESS_TOKEN:
    TOKEN,

  INSTAGRAM_API_VERSION: "v25.0",
};

test("Missing requested credentials are reported without network calls", async () => {
  const results =
    await runCredentialChecks({
      config,
      env: {},

      options: {
        platform: "instagram",
      },

      async fetchImpl() {
        assert.fail(
          "Unexpected network request."
        );
      },
    });

  assert.equal(results.length, 2);

  assert.ok(
    results.every(
      (result) => result.status === "failed"
    )
  );
});

test("Bluesky analytics does not require credentials", async () => {
  const results =
    await runCredentialChecks({
      config,
      env: {},

      options: {
        platform: "bluesky",
        purpose: "analytics",
      },

      async fetchImpl() {
        assert.fail(
          "Unexpected network request."
        );
      },
    });

  assert.equal(
    results[0].status,
    "not_required"
  );
});

test("Invalid Instagram tokens produce sanitized failures", async () => {
  const api = createMockApi({
    failAuthentication: true,
  });

  const results =
    await runCredentialChecks({
      config,
      env,

      options: {
        platform: "instagram",
        purpose: "publishing",
      },

      fetchImpl: api.fetchImpl,
    });

  assert.equal(
    results[0].status,
    "failed"
  );

  assert.equal(
    results[0].detail,
    "authentication_failed"
  );

  assert.equal(
    JSON.stringify(results).includes(TOKEN),
    false
  );
});

test("Missing Insights permission is reported separately", async () => {
  const api = createMockApi({
    denyInsights: true,
  });

  const results =
    await runCredentialChecks({
      config,
      env,

      options: {
        platform: "instagram",
      },

      fetchImpl: api.fetchImpl,
    });

  assert.equal(
    results.find(
      (r) => r.purpose === "publishing"
    ).status,

    "healthy"
  );

  assert.equal(
    results.find(
      (r) => r.purpose === "analytics"
    ).detail,

    "permission_denied"
  );
});

test("Verified no-fixed-expiration metadata is recognized", () => {
  assert.equal(
    assessExpiration(
      "never",

      NOW
    ),

    "no_fixed_expiration"
  );
});

test("Explicit rate-limit codes take precedence over generic permission errors", () => {
  assert.equal(
    classifyCredentialError({
      status: 403,

      apiCode: 613,
    }),

    "rate_limited"
  );
});