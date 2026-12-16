
import test from "node:test";
import assert from "node:assert/strict";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  getThreadsAnalyticsCredentials,
  classifyThreadsAnalyticsError,
  verifyThreadsAnalyticsAccount,
  parseThreadsInsights,
  parseThreadsPost,
  getThreadsMediaCount,
  fetchThreadsInsights,
  createThreadsAnalyticsAdapter,
} from "../scripts/analytics/platforms/threads.mjs";

import {
  buildAnalyticsRow,
  normalizeCollectionError,
} from "../scripts/analytics/metrics.mjs";

import {
  createObservationCollector,
  buildAnalyticsExport,
} from "../scripts/analytics/export_insights.mjs";

// ==================================================
// TEST CONFIGURATION
// ==================================================

const config = loadConfig();

const NOW =
  "2027-01-24T18:00:00.000Z";

const POST_ID =
  "12345678901234567890";

const GDD_TOKEN =
  "test-gdd-analytics-token";

const EDGE_TOKEN =
  "test-edge-analytics-token";

const env = {
  THREADS_GARRETTS_DEV_DESK_USER_ID:
    "10001",

  THREADS_GARRETTS_DEV_DESK_ACCESS_TOKEN:
    "test-publishing-token",

  THREADS_GARRETTS_DEV_DESK_ANALYTICS_ACCESS_TOKEN:
    GDD_TOKEN,

  THREADS_EDGE_STUDIO_USER_ID:
    "10002",

  THREADS_EDGE_STUDIO_ANALYTICS_ACCESS_TOKEN:
    EDGE_TOKEN,
};

// ==================================================
// FIXTURES
// ==================================================

function createPublication(
  overrides = {}
) {
  return {
    contentId: "analytics-threads-001",

    account: "garretts_dev_desk",

    platform: "threads",

    publicationStatus: "posted",

    remoteReference: POST_ID,

    cid: null,

    segmentIndex: 0,

    theme: "practical_workflows",

    series: "example_campaign",

    scheduledAt:
      "2027-01-05T14:15:00.000Z",

    publishedAt:
      "2027-01-05T14:17:00.000Z",

    publishedAtSource:
      "segment_history",

    sourceText:
      "Original queue text.",

    postText:
      "Original queue text.",

    textSource:
      "queue_estimate",

    mediaCount: 0,

    mediaCountSource:
      "queue_estimate",

    sourceMediaCount: 0,

    ...overrides,
  };
}

function createQueueItem() {
  return {
    id: "analytics-threads-001",

    account:
      "garretts_dev_desk",

    theme:
      "practical_workflows",

    series:
      "example_campaign",

    scheduled_at:
      "2027-01-05T09:15:00-05:00",

    posts: [
      "Original queue text.",
    ],

    media: [],
    alt: [],

    platforms: {
      threads: {
        status: "posted",

        published_posts: [
          {
            index: 0,
            id: POST_ID,

            posted_at:
              "2027-01-05T14:17:00Z",
          },
        ],
      },

      bluesky: {
        status: "posted",

        published_posts: [
          {
            index: 0,

            uri:
              "at://did:plc:example/" +
              "app.bsky.feed.post/example",

            cid: "example-cid",

            posted_at:
              "2027-01-05T14:18:00Z",
          },
        ],
      },
    },
  };
}

function createInsightsResponse(
  metrics = {
    views: 1250,
    likes: 42,
    replies: 11,
    reposts: 4,
    quotes: 2,
    shares: 3,
  }
) {
  return {
    data: Object.entries(
      metrics
    ).map(
      ([name, value]) => ({
        name,

        period: "lifetime",

        values: [
          { value },
        ],
      })
    ),
  };
}

function apiError(
  status,
  code
) {
  return Response.json(
    {
      error: {
        message:
          "Simulated API failure.",

        code,
      },
    },
    { status }
  );
}

// ==================================================
// MOCK THREADS API
// ==================================================

function createMockApi({
  wrongAccount = false,

  failAuthentication = false,

  failMetadata = false,

  failInsights = false,

  missingPermission = false,

  rateLimited = false,

  rejectOptionalMetrics = false,

  emptyInsights = false,

  metrics,
} = {}) {
  const calls = [];

  async function fetchImpl(
    input,
    options = {}
  ) {
    const url = new URL(input);

    const headers =
      new Headers(options.headers);

    const auth =
      headers.get("Authorization");

    calls.push({
      host: url.host,

      path: url.pathname,

      method:
        options.method ?? "GET",

      params:
        Object.fromEntries(
          url.searchParams
        ),

      auth,
    });

    if (
      url.hostname ===
        "public.api.bsky.app" &&
      url.pathname ===
        "/xrpc/app.bsky.feed.getPosts"
    ) {
      return Response.json({
        posts: [
          {
            uri:
              url.searchParams.get("uris"),

            cid: "example-cid",

            author: {
              did: "did:plc:example",
            },

            record: {
              $type:
                "app.bsky.feed.post",

              text:
                "Actual published Bluesky text.",
            },

            likeCount: 7,
            replyCount: 2,
            repostCount: 1,
            quoteCount: 0,
          },
        ],
      });
    }

    if (
      url.pathname === "/v1.0/me"
    ) {
      if (failAuthentication) {
        return apiError(401, 190);
      }

      if (wrongAccount) {
        return Response.json({
          id: "99999",

          username:
            "wrong_account",
        });
      }

      const edge =
        auth === `Bearer ${EDGE_TOKEN}`;

      return Response.json({
        id:
          edge ? "10002" : "10001",

        username:
          edge
            ? "edge_example"
            : "gdd_example",
      });
    }

    if (
      url.pathname.endsWith(
        "/insights"
      )
    ) {
      if (rateLimited) {
        return apiError(429, 4);
      }

      if (missingPermission) {
        return apiError(403, 200);
      }

      if (failInsights) {
        return apiError(500, 2);
      }

      const requested =
        url.searchParams
          .get("metric")
          ?.split(",") ?? [];

      const supported = ["views", "likes", "replies", "reposts", "quotes", "shares"];
      if (requested.some(metric => !supported.includes(metric))) {
        return apiError(400, 100);
      }

      if (
        rejectOptionalMetrics &&
        (
          requested.includes("views") ||
          requested.includes("shares")
        )
      ) {
        return apiError(400, 100);
      }

      if (emptyInsights) {
        return Response.json({
          data: [],
        });
      }

      const result =
        createInsightsResponse(
          metrics
        );

      result.data =
        result.data.filter(
          (metric) =>
            requested.includes(
              metric.name
            )
        );

      return Response.json(
        result
      );
    }

    if (
      /^\/v1\.0\/\d+$/
        .test(url.pathname)
    ) {
      if (failMetadata) {
        return apiError(404, 100);
      }

      return Response.json({
        id:
          url.pathname.split("/")
            .at(-1),

        text:
          "Actual published Threads text.",

        permalink:
          "https://www.threads.com/" +
          "@example/post/ABC123",

        media_type:
          "TEXT_POST",
      });
    }

    throw new Error(
      "Unexpected Threads API endpoint."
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
    createThreadsAnalyticsAdapter({
      env,

      fetchImpl:
        api.fetchImpl,
    });

  return {
    api,
    adapter,

    async collect(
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
// CREDENTIAL TESTS
// ==================================================

test("Analytics uses its dedicated access token", () => {
  const credentials =
    getThreadsAnalyticsCredentials(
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

    env.THREADS_GARRETTS_DEV_DESK_ACCESS_TOKEN
  );

  assert.equal(
    credentials.userId,
    "10001"
  );
});

test("Edge Studio analytics credentials route independently", () => {
  const credentials =
    getThreadsAnalyticsCredentials(
      "edge_studio",
      config,
      env
    );

  assert.equal(
    credentials.accessToken,
    EDGE_TOKEN
  );

  assert.equal(
    credentials.userId,
    "10002"
  );
});

test("Missing analytics credentials never fall back to publishing tokens", () => {
  assert.throws(
    () =>
      getThreadsAnalyticsCredentials(
        "garretts_dev_desk",
        config,
        {
          ...env,

          THREADS_GARRETTS_DEV_DESK_ANALYTICS_ACCESS_TOKEN:
            "",
        }
      ),

    /Missing analytics credential/
  );
});

test("Invalid Threads account IDs are rejected", () => {
  assert.throws(
    () =>
      getThreadsAnalyticsCredentials(
        "garretts_dev_desk",
        config,
        {
          ...env,

          THREADS_GARRETTS_DEV_DESK_USER_ID:
            "not-an-id",
        }
      ),

    /Invalid Threads user ID/
  );
});

// ==================================================
// METRIC PARSING TESTS
// ==================================================

test("Lifetime Insights metrics are parsed", () => {
  const metrics =
    parseThreadsInsights(
      createInsightsResponse()
    );

  assert.equal(
    metrics.views,
    1250
  );

  assert.equal(
    metrics.likes,
    42
  );

  assert.equal(
    metrics.shares,
    3
  );
});

test("Missing metric values remain null", () => {
  const metrics =
    parseThreadsInsights(
      createInsightsResponse({
        likes: 5,
      })
    );

  assert.equal(
    metrics.likes,
    5
  );

  assert.equal(
    metrics.views,
    null
  );
});

test("Confirmed zero metric values are preserved", () => {
  const metrics =
    parseThreadsInsights(
      createInsightsResponse({
        likes: 0,
        replies: 0,
        reposts: 0,
      })
    );

  assert.equal(metrics.likes, 0);
  assert.equal(metrics.replies, 0);
  assert.equal(metrics.reposts, 0);
});

test("Empty Insights responses do not fabricate engagement", () => {
  const metrics =
    parseThreadsInsights({
      data: [],
    });

  assert.ok(
    Object.values(metrics)
      .every(
        (value) =>
          value === null
      )
  );
});

test("Time series values are not mistaken for lifetime values", () => {
  const metrics =
    parseThreadsInsights({
      data: [
        {
          name: "views",

          period: "day",

          values: [
            { value: 100 },
          ],
        },
      ],
    });

  assert.equal(
    metrics.views,
    null
  );
});

test("Ambiguous multiple values are not summed", () => {
  const metrics =
    parseThreadsInsights({
      data: [
        {
          name: "views",

          period: "lifetime",

          values: [
            { value: 100 },
            { value: 200 },
          ],
        },
      ],
    });

  assert.equal(
    metrics.views,
    null
  );
});

test("Duplicate metrics remain unavailable", () => {
  const metrics =
    parseThreadsInsights({
      data: [
        {
          name: "likes",
          period: "lifetime",
          values: [{ value: 5 }],
        },
        {
          name: "likes",
          period: "lifetime",
          values: [{ value: 10 }],
        },
      ],
    });

  assert.equal(
    metrics.likes,
    null
  );
});

test("Malformed Insights responses are rejected", () => {
  assert.throws(
    () =>
      parseThreadsInsights({
        data: null,
      })
  );
});

// ==================================================
// POST METADATA TESTS
// ==================================================

test("Published text is retained", () => {
  const result =
    parseThreadsPost(
      {
        id: POST_ID,
        text: "Actual text.",

        media_type:
          "TEXT_POST",
      },

      POST_ID
    );

  assert.equal(
    result.postText,
    "Actual text."
  );

  assert.equal(
    result.mediaCount,
    0
  );
});

test("Unexpected remote publication IDs are rejected", () => {
  assert.throws(
    () =>
      parseThreadsPost(
        {
          id: "999999",
        },
        POST_ID
      )
  );
});

test("Threads publication URLs are normalized", () => {
  const result =
    parseThreadsPost(
      {
        id: POST_ID,

        permalink:
          "https://www.threads.com/" +
          "@example/post/ABC?tracking=1",
      },
      POST_ID
    );

  assert.equal(
    result.postUrl,

    "https://www.threads.com/" +
    "@example/post/ABC"
  );
});

test("Unexpected publication URL hosts are rejected", () => {
  const result =
    parseThreadsPost(
      {
        id: POST_ID,

        permalink:
          "https://example.com/post/ABC",
      },

      POST_ID
    );

  assert.equal(
    result.postUrl,
    null
  );
});

test("Single image and video attachments are counted", () => {
  assert.equal(
    getThreadsMediaCount({
      media_type: "IMAGE",
    }),
    1
  );

  assert.equal(
    getThreadsMediaCount({
      media_type: "VIDEO",
    }),
    1
  );
});

test("Carousel child attachments are counted", () => {
  assert.equal(
    getThreadsMediaCount({
      media_type:
        "CAROUSEL_ALBUM",

      children: {
        data: [
          { id: "1" },
          { id: "2" },
          { id: "3" },
        ],
      },
    }),
    3
  );
});

test("Incomplete carousel information remains unavailable", () => {
  assert.equal(
    getThreadsMediaCount({
      media_type:
        "CAROUSEL_ALBUM",
    }),
    null
  );

  assert.equal(
    getThreadsMediaCount({
      media_type:
        "CAROUSEL_ALBUM",

      children: {
        data: [
          { id: "1" },
        ],

        paging: {
          next: "next-page",
        },
      },
    }),
    null
  );
});

// ==================================================
// ACCOUNT VERIFICATION TESTS
// ==================================================

test("Analytics account identity is verified", async () => {
  const api =
    createMockApi();

  const result =
    await verifyThreadsAnalyticsAccount({
      credentials:
        getThreadsAnalyticsCredentials(
          "garretts_dev_desk",
          config,
          env
        ),

      config,

      fetchImpl:
        api.fetchImpl,
    });

  assert.equal(
    result.userId,
    "10001"
  );
});

test("Wrong account identity blocks collection", async () => {
  const fixture =
    createFixture({
      wrongAccount: true,
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "unavailable"
  );

  assert.equal(
    result.error,
    "account_verification_failed"
  );

  assert.equal(
    fixture.api.calls.length,
    1
  );
});

// ==================================================
// ADAPTER INTEGRATION TESTS
// ==================================================

test("Successful Threads collection retrieves metadata and all metrics", async () => {
  const fixture =
    createFixture();

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "success"
  );

  assert.equal(
    result.metrics.views,
    1250
  );

  assert.equal(
    result.postText,

    "Actual published Threads text."
  );

  assert.equal(
    fixture.api.calls.length,
    3
  );
});

test("Analytics requests are read-only", async () => {
  const fixture =
    createFixture();

  await fixture.collect();

  for (const call of fixture.api.calls) {
    assert.equal(
      call.method,
      "GET"
    );

    assert.equal(
      call.host,
      "graph.threads.net"
    );

    assert.equal(
      call.params.access_token,
      undefined
    );
  }
});

test("Account verification is reused during a collection", async () => {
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
        call.path === "/v1.0/me"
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

test("Separate accounts receive independent identity checks", async () => {
  const fixture =
    createFixture();

  await fixture.collect();

  const result =
    await fixture.collect(
      createPublication({
        account:
          "edge_studio",

        remoteReference:
          "12345678901234567892",
      })
    );

  assert.equal(
    result.status,
    "success"
  );

  const identityCalls =
    fixture.api.calls.filter(
      (call) =>
        call.path === "/v1.0/me"
    );

  assert.equal(
    identityCalls.length,
    2
  );

  assert.notEqual(
    identityCalls[0].auth,
    identityCalls[1].auth
  );
});

test("Metadata survives an Insights request failure", async () => {
  const fixture =
    createFixture({
      failInsights: true,
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "partial"
  );

  assert.equal(
    result.postText,

    "Actual published Threads text."
  );

  assert.equal(
    result.metrics.views,
    null
  );

  assert.equal(
    result.error,
    "insights_server_error"
  );
});

test("Insights survive a metadata request failure", async () => {
  const fixture =
    createFixture({
      failMetadata: true,
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "partial"
  );

  assert.equal(
    result.metrics.views,
    1250
  );

  assert.equal(
    result.postText,
    null
  );
});

test("Empty Insights produce partial metadata observations", async () => {
  const fixture =
    createFixture({
      emptyInsights: true,
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "partial"
  );

  assert.equal(
    result.metrics.likes,
    null
  );

  assert.match(
    result.error,
    /missing_metrics/
  );
});

test("Combined exports collect Threads and Bluesky analytics", async () => {
  const fixture =
    createExportFixture();

  const snapshot =
    await fixture.run();

  const threads =
    snapshot.rows.find(
      (row) =>
        row.platform === "threads"
    );

  const bluesky =
    snapshot.rows.find(
      (row) =>
        row.platform === "bluesky"
    );

  assert.equal(
    threads.collection_status,
    "success"
  );

  assert.equal(
    threads.views,
    1250
  );

  assert.equal(
    bluesky.collection_status,
    "success"
  );

  assert.equal(
    bluesky.collection_error,
    null
  );

  assert.equal(
    bluesky.likes,
    7
  );

  assert.equal(
    bluesky.total_interactions,
    10
  );

  assert.equal(
    bluesky.views,
    null
  );

  assert.equal(
    bluesky.engagement_rate_pct,
    null
  );

  // Three Threads requests and one
  // public Bluesky request.

  assert.equal(
    fixture.api.calls.length,
    4
  );
});

// ==================================================
// RATE LIMIT AND FAILURE TESTS
// ==================================================

test("Rate limits stop additional Threads requests", async () => {
  const fixture =
    createFixture({
      rateLimited: true,
    });

  const first =
    await fixture.collect();

  assert.equal(
    first.status,
    "partial"
  );

  const count =
    fixture.api.calls.length;

  const second =
    await fixture.collect(
      createPublication({
        remoteReference:
          "12345678901234567891",
      })
    );

  assert.equal(
    second.error,
    "rate_limited"
  );

  assert.equal(
    second.status,
    "unavailable"
  );

  assert.equal(
    fixture.api.calls.length,
    count
  );
});

test("Authentication failures are not repeated for every publication", async () => {
  const fixture =
    createFixture({
      failAuthentication: true,
    });

  const first =
    await fixture.collect();

  assert.equal(
    first.error,
    "authentication_failed"
  );

  await fixture.collect();

  assert.equal(
    fixture.api.calls.length,
    1
  );
});

test("Insights permission failure blocks further collection for the account", async () => {
  const fixture =
    createFixture({
      missingPermission: true,
    });

  const first =
    await fixture.collect();

  assert.equal(
    first.status,
    "partial"
  );

  assert.equal(
    first.error,
    "insights_permission_denied"
  );

  const count =
    fixture.api.calls.length;

  const second =
    await fixture.collect();

  assert.equal(
    second.error,
    "permission_denied"
  );

  assert.equal(
    fixture.api.calls.length,
    count
  );
});

test("Meta OAuth failures are classified safely", () => {
  assert.equal(
    classifyThreadsAnalyticsError({
      status: 400,
      apiCode: 190,
    }),

    "authentication_failed"
  );
});

test("Known error categories can appear in exports", () => {
  assert.equal(
    normalizeCollectionError(
      "insights_permission_denied;missing_metrics"
    ),

    "insights_permission_denied;missing_metrics"
  );
});

test("Unexpected error messages are not exported verbatim", () => {
  assert.equal(
    normalizeCollectionError(
      "Unexpected secret: " + GDD_TOKEN
    ),

    "Platform analytics collection requires review."
  );
});

// ==================================================
// ANALYTICS ROW INTEGRATION
// ==================================================

test("Threads observations calculate engagement and override queue text", async () => {
  const fixture =
    createFixture();

  const publication =
    createPublication();

  const observation =
    await fixture.collect(
      publication
    );

  const row =
    buildAnalyticsRow({
      publication,

      observation,

      config,

      collectedAt: NOW,
    });

  assert.equal(
    row.views,
    1250
  );

  assert.equal(
    row.total_interactions,
    57
  );

  assert.equal(
    row.engagement_rate_pct,
    4.56
  );

  assert.equal(
    row.text_source,
    "platform_api"
  );

  assert.equal(
    row.collection_status,
    "success"
  );

  assert.equal(
    row.post_text,

    "Actual published Threads text."
  );
});

// ==================================================
// CENTRAL EXPORTER INTEGRATION
// ==================================================

function createExportFixture() {
  const api =
    createMockApi();

  const items =
    [createQueueItem()];

  const collector =
    createObservationCollector({
      env,

      fetchImpl:
        api.fetchImpl,
    });

  async function run(
    overrides = {}
  ) {
    return buildAnalyticsExport({
      config,

      now: new Date(NOW),

      options: {
        from: "2027-01-04",
        to: "2027-01-24",

        ...overrides,
      },

      observationCollector:
        collector,

      queueLoader() {
        return {
          documents: [
            {
              filePath:
                "posts/analytics-test.json",

              items,
            },
          ],

          errors: [],
        };
      },
    });
  }

  return {
    api,
    items,
    run,
  };
}

test("Live exports retrieve Threads analytics", async () => {
  const fixture =
    createExportFixture();

  const snapshot =
    await fixture.run({
      platform: "threads",
    });

  assert.equal(
    snapshot.collection_mode,
    "live"
  );

  assert.equal(
    snapshot.rows.length,
    1
  );

  assert.equal(
    snapshot.rows[0].views,
    1250
  );

  assert.equal(
    snapshot.summary.collectionCounts.success,
    1
  );
});

test("Offline exports make no API requests", async () => {
  const fixture =
    createExportFixture();

  const snapshot =
    await fixture.run({
      offline: true,
    });

  assert.equal(
    snapshot.collection_mode,
    "offline"
  );

  assert.equal(
    fixture.api.calls.length,
    0
  );

  assert.ok(
    snapshot.rows.every(
      (row) =>
        row.views === null
    )
  );
});

test("Preview exports make no API requests", async () => {
  const fixture =
    createExportFixture();

  const snapshot =
    await fixture.run({
      preview: true,
    });

  assert.equal(
    snapshot.collection_mode,
    "offline"
  );

  assert.equal(
    fixture.api.calls.length,
    0
  );
});

test("Combined exports collect Threads and Bluesky analytics", async () => {
  const fixture =
    createExportFixture();

  const snapshot =
    await fixture.run();

  const threads =
    snapshot.rows.find(
      (row) =>
        row.platform === "threads"
    );

  const bluesky =
    snapshot.rows.find(
      (row) =>
        row.platform === "bluesky"
    );

  assert.equal(
    threads.collection_status,
    "success"
  );

  assert.equal(
    threads.views,
    1250
  );

  assert.equal(
    bluesky.collection_status,
    "success"
  );

  assert.equal(
    bluesky.collection_error,
    null
  );

  assert.equal(
    bluesky.likes,
    7
  );

  assert.equal(
    bluesky.total_interactions,
    10
  );

  assert.equal(
    bluesky.views,
    null
  );

  assert.equal(
    bluesky.engagement_rate_pct,
    null
  );

  // Three Threads requests and one
  // public Bluesky request.

  assert.equal(
    fixture.api.calls.length,
    4
  );
});

test("Live collection does not modify publication history", async () => {
  const fixture =
    createExportFixture();

  const original =
    structuredClone(
      fixture.items
    );

  await fixture.run();

  assert.deepEqual(
    fixture.items,
    original
  );
});

test("Analytics results do not contain authentication credentials", async () => {
  const fixture =
    createExportFixture();

  const snapshot =
    await fixture.run();

  const serialized =
    JSON.stringify(snapshot);

  assert.equal(
    serialized.includes(GDD_TOKEN),
    false
  );

  assert.equal(
    serialized.includes(EDGE_TOKEN),
    false
  );
});
