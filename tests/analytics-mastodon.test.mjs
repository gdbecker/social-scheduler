
import test from "node:test";
import assert from "node:assert/strict";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  normalizeMastodonAnalyticsInstance,
  getMastodonAnalyticsCredentials,
  parseMastodonStatus,
  createMastodonAnalyticsAdapter,
} from "../scripts/analytics/platforms/mastodon.mjs";

import {
  calculateEngagement,
} from "../scripts/analytics/metrics.mjs";

// ==================================================
// TEST CONFIGURATION
// ==================================================

const config = loadConfig();

const GDD_ORIGIN =
  "https://mastodon.example";

const EDGE_ORIGIN =
  "https://other.example";

const GDD_TOKEN =
  "test-gdd-analytics-token";

const EDGE_TOKEN =
  "test-edge-analytics-token";

const STATUS_ID =
  "12345678901234567890";

const env = {
  MASTODON_GDD_INSTANCE_URL:
    GDD_ORIGIN,

  MASTODON_GDD_ACCESS_TOKEN:
    "test-publishing-token",

  MASTODON_GDD_ANALYTICS_ACCESS_TOKEN:
    GDD_TOKEN,

  MASTODON_EDGE_INSTANCE_URL:
    EDGE_ORIGIN,

  MASTODON_EDGE_ANALYTICS_ACCESS_TOKEN:
    EDGE_TOKEN,
};

// ==================================================
// FIXTURES
// ==================================================

function createPublication(
  overrides = {}
) {
  return {
    contentId:
      "mastodon-analytics-test",

    platform:
      "mastodon",

    account:
      "garretts_dev_desk",

    remoteReference:
      STATUS_ID,

    ...overrides,
  };
}

function createStatus(
  overrides = {}
) {
  return {
    id: STATUS_ID,

    account: {
      id: "10001",
      username: "example",
    },

    url:
      `${GDD_ORIGIN}/@example/${STATUS_ID}`,

    content:
      "<p>Rendered HTML content.</p>",

    favourites_count: 9,

    replies_count: 2,

    reblogs_count: 4,

    quotes_count: 1,

    media_attachments: [
      { id: "101" },
      { id: "102" },
    ],

    reblog: null,

    ...overrides,
  };
}

function createMockApi({
  identityStatus = 200,

  postStatus = 200,

  sourceStatus = 200,

  wrongOwner = false,

  wrongStatusId = false,

  missingQuotes = false,

  rateLimitOrigin = null,
} = {}) {
  const calls = [];

  async function fetchImpl(
    input,
    options
  ) {
    const url = new URL(input);

    const headers =
      new Headers(options.headers);

    const auth =
      headers.get("Authorization");

    calls.push({
      origin: url.origin,

      path: url.pathname,

      method: options.method,

      auth,
    });

    const edge =
      auth === `Bearer ${EDGE_TOKEN}`;

    const accountId =
      edge ? "10002" : "10001";

    function error(status) {
      return Response.json(
        {
          error:
            "Simulated API error.",
        },

        { status }
      );
    }

    // ----------------------------------------
    // Account verification
    // ----------------------------------------

    if (
      url.pathname ===
        "/api/v1/accounts/verify_credentials"
    ) {
      if (identityStatus !== 200) {
        return error(
          identityStatus
        );
      }

      return Response.json({
        id: accountId,

        username:
          edge
            ? "edge_example"
            : "gdd_example",
      });
    }

    // ----------------------------------------
    // Original source text
    // ----------------------------------------

    if (
      url.pathname.endsWith(
        "/source"
      )
    ) {
      if (sourceStatus !== 200) {
        return error(
          sourceStatus
        );
      }

      return Response.json({
        id:
          url.pathname
            .split("/")
            .at(-2),

        text:
          "Actual Mastodon text.\n\n" +
          "https://example.com #Example",

        spoiler_text: "",
      });
    }

    // ----------------------------------------
    // Status metadata and metrics
    // ----------------------------------------

    if (
      /^\/api\/v1\/statuses\/\d+$/
        .test(url.pathname)
    ) {
      if (
        url.origin === rateLimitOrigin
      ) {
        return error(429);
      }

      if (postStatus !== 200) {
        return error(postStatus);
      }

      const id =
        url.pathname
          .split("/")
          .at(-1);

      const result =
        createStatus({
          id:
            wrongStatusId
              ? "99999"
              : id,

          account: {
            id:
              wrongOwner
                ? "99999"
                : accountId,
          },

          url:
            `${url.origin}/@example/${id}`,
        });

      if (missingQuotes) {
        delete result.quotes_count;
      }

      return Response.json(
        result
      );
    }

    throw new Error(
      "Unexpected Mastodon API request."
    );
  }

  return {
    calls,
    fetchImpl,
  };
}

function createFixture(
  options = {}
) {
  const api =
    createMockApi(options);

  const adapter =
    createMastodonAnalyticsAdapter({
      env,

      fetchImpl:
        api.fetchImpl,
    });

  return {
    api,

    collect(
      publication =
        createPublication()
    ) {
      return adapter.collect(
        publication,

        { config }
      );
    },
  };
}

// ==================================================
// INSTANCE AND CREDENTIAL TESTS
// ==================================================

test("Mastodon instance URLs are normalized", () => {
  assert.equal(
    normalizeMastodonAnalyticsInstance(
      "https://mastodon.example/"
    ),

    GDD_ORIGIN
  );
});

test("Insecure Mastodon instance URLs are rejected", () => {
  assert.throws(
    () =>
      normalizeMastodonAnalyticsInstance(
        "http://mastodon.example"
      )
  );
});

test("Instance URLs cannot contain embedded credentials", () => {
  assert.throws(
    () =>
      normalizeMastodonAnalyticsInstance(
        "https://user:password@mastodon.example"
      )
  );
});

test("Instance URLs cannot contain arbitrary paths", () => {
  assert.throws(
    () =>
      normalizeMastodonAnalyticsInstance(
        "https://mastodon.example/api"
      )
  );
});

test("Analytics credentials remain separate from publishing credentials", () => {
  const credentials =
    getMastodonAnalyticsCredentials(
      "garretts_dev_desk",
      config,
      env
    );

  assert.equal(
    credentials.accessToken,
    GDD_TOKEN
  );

  assert.notEqual(
    credentials.accessToken,

    env.MASTODON_GDD_ACCESS_TOKEN
  );
});

test("Edge Studio uses its own Mastodon instance", () => {
  const credentials =
    getMastodonAnalyticsCredentials(
      "edge_studio",
      config,
      env
    );

  assert.equal(
    credentials.instanceUrl,
    EDGE_ORIGIN
  );

  assert.equal(
    credentials.accessToken,
    EDGE_TOKEN
  );
});

test("Missing analytics credentials do not fall back to publishing credentials", () => {
  assert.throws(
    () =>
      getMastodonAnalyticsCredentials(
        "garretts_dev_desk",

        config,

        {
          ...env,

          MASTODON_GDD_ANALYTICS_ACCESS_TOKEN:
            "",
        }
      ),

    /Missing analytics credential/
  );
});

// ==================================================
// STATUS NORMALIZATION
// ==================================================

function parseStatus(
  status = createStatus()
) {
  return parseMastodonStatus(
    status,
    {
      expectedId:
        STATUS_ID,

      expectedAccountId:
        "10001",

      instanceUrl:
        GDD_ORIGIN,
    }
  );
}

test("Mastodon favorites and boosts are normalized", () => {
  const result =
    parseStatus();

  assert.equal(
    result.metrics.likes,
    9
  );

  assert.equal(
    result.metrics.replies,
    2
  );

  assert.equal(
    result.metrics.reposts,
    4
  );

  assert.equal(
    result.metrics.quotes,
    1
  );
});

test("Mastodon attachment counts are preserved", () => {
  const result =
    parseStatus();

  assert.equal(
    result.mediaCount,
    2
  );
});

test("Zero attachment counts are preserved", () => {
  const result =
    parseStatus(
      createStatus({
        media_attachments: [],
      })
    );

  assert.equal(
    result.mediaCount,
    0
  );
});

test("Missing quote counts remain unavailable", () => {
  const result =
    parseStatus(
      createStatus({
        quotes_count: undefined,
      })
    );

  assert.equal(
    result.metrics.quotes,
    null
  );
});

test("Mastodon views and shares remain unavailable", () => {
  const result =
    parseStatus();

  assert.equal(
    result.metrics.views,
    null
  );

  assert.equal(
    result.metrics.shares,
    null
  );
});

test("Statuses belonging to another account are rejected", () => {
  assert.throws(
    () =>
      parseStatus(
        createStatus({
          account: {
            id: "99999",
          },
        })
      ),

    /identity mismatch/
  );
});

test("Unexpected remote status IDs are rejected", () => {
  assert.throws(
    () =>
      parseStatus(
        createStatus({
          id: "99999",
        })
      ),

    /identity mismatch/
  );
});

test("Boost wrapper records are not treated as original posts", () => {
  assert.throws(
    () =>
      parseStatus(
        createStatus({
          reblog: {
            id: "99999",
          },
        })
      ),

    /boost record/
  );
});

test("Mastodon permalinks must belong to the configured instance", () => {
  const result =
    parseStatus(
      createStatus({
        url:
          "https://other.example/@example/1",
      })
    );

  assert.equal(
    result.postUrl,
    null
  );
});

test("Core interactions remain available without views", () => {
  const result =
    calculateEngagement(
      parseStatus().metrics
    );

  assert.equal(
    result.total_interactions,
    15
  );

  assert.equal(
    result.engagement_rate_pct,
    null
  );
});

// ==================================================
// ADAPTER INTEGRATION TESTS
// ==================================================

test("Mastodon collects metrics and original source text", async () => {
  const fixture =
    createFixture();

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "success"
  );

  assert.equal(
    result.metrics.likes,
    9
  );

  assert.equal(
    result.postText,

    "Actual Mastodon text.\n\n" +
    "https://example.com #Example"
  );

  assert.equal(
    fixture.api.calls.length,
    3
  );
});

test("Older instances without quotes can produce successful observations", async () => {
  const fixture =
    createFixture({
      missingQuotes: true,
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "success"
  );

  assert.equal(
    result.metrics.quotes,
    null
  );
});

test("Mastodon requests are read-only", async () => {
  const fixture =
    createFixture();

  await fixture.collect();

  for (
    const call
    of fixture.api.calls
  ) {
    assert.equal(
      call.method,
      "GET"
    );

    assert.equal(
      call.origin,
      GDD_ORIGIN
    );

    assert.equal(
      call.auth,
      `Bearer ${GDD_TOKEN}`
    );
  }
});

test("Account verification is cached", async () => {
  const fixture =
    createFixture();

  await fixture.collect();

  await fixture.collect(
    createPublication({
      remoteReference:
        "12345678901234567891",
    })
  );

  const identityCalls =
    fixture.api.calls.filter(
      (call) =>
        call.path ===
          "/api/v1/accounts/verify_credentials"
    );

  assert.equal(
    identityCalls.length,
    1
  );

  assert.equal(
    fixture.api.calls.length,
    5
  );
});

test("Separate accounts use their own instances and credentials", async () => {
  const fixture =
    createFixture();

  const first =
    await fixture.collect();

  const second =
    await fixture.collect(
      createPublication({
        account: "edge_studio",
      })
    );

  assert.equal(
    first.status,
    "success"
  );

  assert.equal(
    second.status,
    "success"
  );

  assert.ok(
    fixture.api.calls.some(
      (call) =>
        call.origin === EDGE_ORIGIN &&
        call.auth ===
          `Bearer ${EDGE_TOKEN}`
    )
  );
});

test("Ownership mismatches stop collection of incorrect metrics", async () => {
  const fixture =
    createFixture({
      wrongOwner: true,
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "unavailable"
  );

  assert.equal(
    result.error,

    "publication_identity_mismatch"
  );

  assert.equal(
    fixture.api.calls.length,
    2
  );
});

test("A wrong status ID prevents metric attribution", async () => {
  const fixture =
    createFixture({
      wrongStatusId: true,
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.error,

    "publication_identity_mismatch"
  );
});

// ==================================================
// PARTIAL OBSERVATIONS
// ==================================================

test("Metrics survive unavailable source text", async () => {
  const fixture =
    createFixture({
      sourceStatus: 404,
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "partial"
  );

  assert.equal(
    result.metrics.likes,
    9
  );

  assert.equal(
    result.postText,
    null
  );

  assert.match(
    result.error,

    /source_publication_unavailable/
  );
});

test("Source permission failures preserve status metrics", async () => {
  const fixture =
    createFixture({
      sourceStatus: 403,
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "partial"
  );

  assert.equal(
    result.metrics.reposts,
    4
  );

  assert.match(
    result.error,

    /source_permission_denied/
  );
});

test("Source permission failures are not repeated for every post", async () => {
  const fixture =
    createFixture({
      sourceStatus: 403,
    });

  await fixture.collect();

  await fixture.collect(
    createPublication({
      remoteReference:
        "12345678901234567891",
    })
  );

  const sourceCalls =
    fixture.api.calls.filter(
      (call) =>
        call.path.endsWith("/source")
    );

  assert.equal(
    sourceCalls.length,
    1
  );
});

// ==================================================
// FAILURE AND RATE LIMIT TESTS
// ==================================================

test("Authentication failures block subsequent account requests", async () => {
  const fixture =
    createFixture({
      identityStatus: 401,
    });

  const first =
    await fixture.collect();

  await fixture.collect();

  assert.equal(
    first.error,

    "authentication_failed"
  );

  assert.equal(
    fixture.api.calls.length,
    1
  );
});

test("Unavailable posts do not fabricate engagement", async () => {
  const fixture =
    createFixture({
      postStatus: 404,
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "unavailable"
  );

  assert.equal(
    result.error,

    "publication_unavailable"
  );

  assert.equal(
    result.metrics.likes ?? null,
    null
  );
});

test("Rate limits block further requests to the affected instance", async () => {
  const fixture =
    createFixture({
      rateLimitOrigin:
        GDD_ORIGIN,
    });

  const first =
    await fixture.collect();

  const count =
    fixture.api.calls.length;

  const second =
    await fixture.collect();

  assert.equal(
    first.error,
    "rate_limited"
  );

  assert.equal(
    second.error,
    "rate_limited"
  );

  assert.equal(
    fixture.api.calls.length,
    count
  );
});

test("A rate-limited instance does not block another instance", async () => {
  const fixture =
    createFixture({
      rateLimitOrigin:
        GDD_ORIGIN,
    });

  await fixture.collect();

  const result =
    await fixture.collect(
      createPublication({
        account: "edge_studio",
      })
    );

  assert.equal(
    result.status,
    "success"
  );
});

test("Analytics observations do not contain access tokens", async () => {
  const fixture =
    createFixture();

  const result =
    await fixture.collect();

  assert.equal(
    JSON.stringify(result)
      .includes(GDD_TOKEN),

    false
  );
});
