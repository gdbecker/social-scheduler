
import test from "node:test";
import assert from "node:assert/strict";

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  buildAnalyticsExport,
  createObservationCollector,
  writeAnalyticsExport,
} from "../scripts/analytics/export_insights.mjs";

import {
  summarizeMetricCompleteness,
  summarizeExpectedCoverage,
  buildQualityReport,
  createProgressReporter,
} from "../scripts/analytics/reporting.mjs";

// ==================================================
// TEST CONFIGURATION
// ==================================================

const config = loadConfig();

const NOW =
  new Date("2027-01-25T14:00:00Z");

const THREADS_ID =
  "12345678901234567890";

const BLUESKY_DID =
  "did:plc:example";

const BLUESKY_URI =
  `at://${BLUESKY_DID}/app.bsky.feed.post/example1`;

const MASTODON_ID =
  "98765432101234567890";

const MASTODON_ORIGIN =
  "https://mastodon.example";

const THREADS_TOKEN =
  "test-threads-analytics-token";

const MASTODON_TOKEN =
  "test-mastodon-analytics-token";

const INSTAGRAM_USER_ID = "17841400000000001";
const INSTAGRAM_ID = "18000000000000001";
const INSTAGRAM_TOKEN = "test-instagram-analytics-token";
const INSTAGRAM_METRICS = Object.freeze({
  views: 1240,
  reach: 860,
  likes: 42,
  comments: 8,
  shares: 12,
  saved: 24,
  reposts: 0,
  total_interactions: 86,
});

const env = {
  THREADS_GARRETTS_DEV_DESK_USER_ID:
    "10001",

  THREADS_GARRETTS_DEV_DESK_ANALYTICS_ACCESS_TOKEN:
    THREADS_TOKEN,

  MASTODON_GDD_INSTANCE_URL:
    MASTODON_ORIGIN,

  MASTODON_GDD_ANALYTICS_ACCESS_TOKEN:
    MASTODON_TOKEN,

  INSTAGRAM_AUTH_MODE: "unified_login",
  INSTAGRAM_API_VERSION: "v25.0",
  INSTAGRAM_GDD_USER_ID: INSTAGRAM_USER_ID,
  INSTAGRAM_GDD_USERNAME: "gdd_example",
  INSTAGRAM_GDD_ANALYTICS_ACCESS_TOKEN: INSTAGRAM_TOKEN,
};

// ==================================================
// PUBLICATION FIXTURE
// ==================================================

function createQueueItem() {
  return {
    id:
      "integration-campaign-001",

    account:
      "garretts_dev_desk",

    theme:
      "home_organization",

    series:
      "home_systems_record",

    scheduled_at:
      "2027-01-05T09:15:00-05:00",

    posts: [
      "How do you organize your household records?",
    ],

    media: [],

    alt: [],

    platforms: {
      threads: {
        status: "posted",

        published_posts: [
          {
            index: 0,

            id: THREADS_ID,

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

            uri: BLUESKY_URI,

            cid:
              "example-cid",

            posted_at:
              "2027-01-05T14:18:00Z",
          },
        ],
      },

      mastodon: {
        status: "posted",

        visibility: "public",

        published_posts: [
          {
            index: 0,

            id: MASTODON_ID,

            posted_at:
              "2027-01-05T14:19:00Z",
          },
        ],
      },
    },
  };
}

// ==================================================
// MOCK MULTI-PLATFORM API
// ==================================================

function createMockApi({
  failThreads = false,

  rateLimitBluesky = false,

  failMastodonSource = false,

  rateLimitInstagram = false,

  failInstagramAuthentication = false,
} = {}) {
  const calls = [];

  async function fetchImpl(
    input,
    options = {}
  ) {
    const url = new URL(input);

    const headers =
      new Headers(options.headers);

    const authorization =
      headers.get("Authorization");

    calls.push({
      host: url.hostname,

      path: url.pathname,

      method:
        options.method ?? "GET",

      metric: url.searchParams.get("metric"),
    });

    // Every analytics request must be read-only.

    assert.equal(
      options.method,
      "GET"
    );

    // ----------------------------------------
    // Threads
    // ----------------------------------------

    if (
      url.hostname ===
      "graph.threads.net"
    ) {
      assert.equal(
        authorization,

        `Bearer ${THREADS_TOKEN}`
      );

      if (
        url.pathname === "/v1.0/me"
      ) {
        return Response.json({
          id: "10001",

          username:
            "gdd_example",
        });
      }

      if (
        url.pathname.endsWith(
          "/insights"
        )
      ) {
        if (failThreads) {
          return Response.json(
            {
              error: {
                code: 190,

                message:
                  "Simulated authorization failure.",
              },
            },

            { status: 401 }
          );
        }

        // A shared output schema must not leak Instagram-only metrics
        // into a Threads API request. Simulate the real API rejecting it.
        const requested = url.searchParams.get("metric")?.split(",") ?? [];
        const allowed = ["views", "likes", "replies", "reposts", "quotes", "shares"];
        if (requested.some(name => !allowed.includes(name))) {
          return Response.json({ error: { code: 100 } }, { status: 400 });
        }
        assert.deepEqual(requested, allowed);

        const metrics = {
          views: 1000,
          likes: 30,
          replies: 10,
          reposts: 5,
          quotes: 2,
          shares: 3,
        };

        return Response.json({
          data:
            Object.entries(metrics)
              .map(
                ([name, value]) => ({
                  name,

                  period: "lifetime",

                  values: [
                    { value },
                  ],
                })
              ),
        });
      }

      if (
        url.pathname ===
          `/v1.0/${THREADS_ID}`
      ) {
        return Response.json({
          id: THREADS_ID,

          text:
            "Actual Threads campaign text.",

          permalink:
            "https://www.threads.com/" +
            "@example/post/TEST",

          media_type:
            "TEXT_POST",
        });
      }
    }

    // ----------------------------------------
    // Bluesky
    // ----------------------------------------

    if (
      url.hostname ===
      "public.api.bsky.app"
    ) {
      assert.equal(
        authorization,
        null
      );

      assert.equal(
        url.searchParams.get("uris"),
        BLUESKY_URI
      );

      if (rateLimitBluesky) {
        return Response.json(
          {
            error: "RateLimitExceeded",
          },

          { status: 429 }
        );
      }

      return Response.json({
        posts: [
          {
            uri: BLUESKY_URI,

            cid: "example-cid",

            author: {
              did: BLUESKY_DID,
            },

            record: {
              $type:
                "app.bsky.feed.post",

              text:
                "Actual Bluesky campaign text.",
            },

            likeCount: 12,

            replyCount: 3,

            repostCount: 2,

            quoteCount: 1,
          },
        ],
      });
    }

    // ----------------------------------------
    // Mastodon
    // ----------------------------------------

    if (
      url.origin ===
      MASTODON_ORIGIN
    ) {
      assert.equal(
        authorization,

        `Bearer ${MASTODON_TOKEN}`
      );

      if (
        url.pathname ===
        "/api/v1/accounts/verify_credentials"
      ) {
        return Response.json({
          id: "20001",

          username:
            "gdd_example",
        });
      }

      if (
        url.pathname ===
        `/api/v1/statuses/${MASTODON_ID}/source`
      ) {
        if (failMastodonSource) {
          return Response.json(
            {
              error: "Not found",
            },

            { status: 404 }
          );
        }

        return Response.json({
          id: MASTODON_ID,

          text:
            "Actual Mastodon campaign text.",

          spoiler_text: "",
        });
      }

      if (
        url.pathname ===
        `/api/v1/statuses/${MASTODON_ID}`
      ) {
        return Response.json({
          id: MASTODON_ID,

          account: {
            id: "20001",
          },

          url:
            `${MASTODON_ORIGIN}/` +
            `@gdd_example/${MASTODON_ID}`,

          favourites_count: 9,

          replies_count: 2,

          reblogs_count: 4,

          media_attachments: [],

          reblog: null,
        });
      }
    }

    // ----------------------------------------
    // Instagram (real adapter + read-only Graph API mock)
    // ----------------------------------------

    if (url.origin === "https://graph.facebook.com") {
      assert.equal(authorization, `Bearer ${INSTAGRAM_TOKEN}`);
      assert.equal(url.searchParams.has("access_token"), false);

      if (failInstagramAuthentication) {
        return Response.json({ error: { code: 190 } }, { status: 401 });
      }

      if (url.pathname === "/v25.0/me/assigned_instagram_accounts") {
        return Response.json({ data: [{ id: INSTAGRAM_USER_ID, username: "gdd_example" }] });
      }

      if (url.pathname === `/v25.0/${INSTAGRAM_ID}`) {
        const fields = url.searchParams.get("fields")?.split(",") ?? [];
        if (fields.some(field => ["caption", "media_product_type"].includes(field))) {
          return Response.json({ error: { code: 100 } }, { status: 400 });
        }
        return Response.json({
          id: INSTAGRAM_ID,
          owner: { id: INSTAGRAM_USER_ID },
          username: "gdd_example",
          media_type: "CAROUSEL_ALBUM",
          permalink: "https://www.instagram.com/p/example/",
          timestamp: "2027-01-05T14:16:00Z",
        });
      }

      if (url.pathname === `/v25.0/${INSTAGRAM_ID}/insights`) {
        const metric = url.searchParams.get("metric");
        assert.ok(Object.hasOwn(INSTAGRAM_METRICS, metric), `Unexpected Instagram metric: ${metric}`);
        if (rateLimitInstagram && metric === "likes") {
          return Response.json({ error: { code: 4 } }, { status: 429 });
        }
        return Response.json({ data: [{ name: metric, period: "lifetime", values: [{ value: INSTAGRAM_METRICS[metric] }] }] });
      }
    }

    throw new Error(
      "Unexpected integration test API request."
    );
  }

  return {
    calls,

    fetchImpl,
  };
}

// ==================================================
// EXPORT FIXTURE
// ==================================================

function createFixture(
  apiOptions = {}
) {
  const api =
    createMockApi(apiOptions);

  const items = [
    createQueueItem(),
  ];

  async function run(
    options = {},

    overrides = {}
  ) {
    return buildAnalyticsExport({
      config,

      now: NOW,

      options: {
        from: "2027-01-04",

        to: "2027-01-24",

        ...options,
      },

      observationCollector:
        createObservationCollector({
          env,

          fetchImpl:
            api.fetchImpl,
        }),

      queueLoader() {
        return {
          documents: [
            {
              filePath:
                "posts/integration-fixture.json",

              items,
            },
          ],

          errors: [],
        };
      },

      ...overrides,
    });
  }

  return {
    api,

    items,

    run,
  };
}

function createFourPlatformFixture(apiOptions = {}) {
  const fixture = createFixture(apiOptions);
  // Instagram is intentionally first chronologically so the failure
  // isolation tests prove other platforms still run AFTER it fails.
  fixture.items[0].platforms.instagram = {
    status: "posted",
    format: "carousel",
    posts: ["Queue Instagram caption."],
    media: [
      { type: "image", path: "media/instagram/example-slide-01.jpg", alt: "Slide one." },
      { type: "image", path: "media/instagram/example-slide-02.jpg", alt: "Slide two." },
    ],
    published_posts: [{ index: 0, id: INSTAGRAM_ID, posted_at: "2027-01-05T14:16:00Z" }],
  };
  return fixture;
}

function getRow(
  snapshot,
  platform
) {
  const row =
    snapshot.rows.find(
      (item) =>
        item.platform === platform
    );

  assert.ok(
    row,

    `Missing ${platform} analytics row.`
  );

  return row;
}

// ==================================================
// THREE-PLATFORM COLLECTION TESTS
// ==================================================

test("Unified exports collect all three platforms", async () => {
  const fixture =
    createFixture();

  const snapshot =
    await fixture.run();

  assert.equal(
    snapshot.collection_mode,
    "live"
  );

  assert.equal(
    snapshot.rows.length,
    3
  );

  assert.equal(
    snapshot.summary
      .collectionCounts.success,
    3
  );

  assert.equal(
    getRow(snapshot, "threads")
      .total_interactions,
    45
  );

  assert.equal(
    getRow(snapshot, "bluesky")
      .total_interactions,
    17
  );

  assert.equal(
    getRow(snapshot, "mastodon")
      .total_interactions,
    15
  );

  // Threads: 3
  // Bluesky: 1
  // Mastodon: 3

  assert.equal(
    fixture.api.calls.length,
    7
  );
});

test("Platform-specific text overrides queue estimates", async () => {
  const fixture =
    createFixture();

  const snapshot =
    await fixture.run();

  assert.equal(
    getRow(snapshot, "threads")
      .post_text,

    "Actual Threads campaign text."
  );

  assert.equal(
    getRow(snapshot, "bluesky")
      .post_text,

    "Actual Bluesky campaign text."
  );

  assert.equal(
    getRow(snapshot, "mastodon")
      .post_text,

    "Actual Mastodon campaign text."
  );

  assert.ok(
    snapshot.rows.every(
      (row) =>
        row.text_source ===
          "platform_api"
    )
  );
});

test("View-based engagement is calculated only when views are known", async () => {
  const snapshot =
    await createFixture().run();

  assert.equal(
    getRow(snapshot, "threads")
      .engagement_rate_pct,
    4.5
  );

  for (const platform of [
    "bluesky",
    "mastodon",
  ]) {
    const row =
      getRow(snapshot, platform);

    assert.equal(
      row.views,
      null
    );

    assert.equal(
      row.engagement_rate_pct,
      null
    );
  }
});

test("A shared content entry retains its campaign identity", async () => {
  const snapshot =
    await createFixture().run();

  for (const row of snapshot.rows) {
    assert.equal(
      row.content_id,

      "integration-campaign-001"
    );

    assert.equal(
      row.series,

      "home_systems_record"
    );

    assert.equal(
      row.theme,

      "home_organization"
    );
  }
});

// ==================================================
// FAILURE ISOLATION TESTS
// ==================================================

test("Threads authentication failure does not block other platforms", async () => {
  const fixture =
    createFixture({
      failThreads: true,
    });

  const snapshot =
    await fixture.run();

  const threads =
    getRow(snapshot, "threads");

  assert.equal(
    threads.collection_status,
    "partial"
  );

  assert.equal(
    threads.views,
    null
  );

  assert.equal(
    getRow(snapshot, "bluesky")
      .collection_status,

    "success"
  );

  assert.equal(
    getRow(snapshot, "mastodon")
      .collection_status,

    "success"
  );
});

test("Bluesky rate limiting does not block Threads or Mastodon", async () => {
  const fixture =
    createFixture({
      rateLimitBluesky: true,
    });

  const snapshot =
    await fixture.run();

  assert.equal(
    getRow(snapshot, "bluesky")
      .collection_error,

    "rate_limited"
  );

  assert.equal(
    getRow(snapshot, "threads")
      .collection_status,

    "success"
  );

  assert.equal(
    getRow(snapshot, "mastodon")
      .collection_status,

    "success"
  );
});

test("Mastodon source errors preserve engagement metrics", async () => {
  const fixture =
    createFixture({
      failMastodonSource: true,
    });

  const snapshot =
    await fixture.run();

  const mastodon =
    getRow(snapshot, "mastodon");

  assert.equal(
    mastodon.collection_status,
    "partial"
  );

  assert.equal(
    mastodon.total_interactions,
    15
  );

  assert.equal(
    mastodon.post_text,
    null
  );

  assert.ok(
    mastodon.source_text
  );
});

// ==================================================
// FILTER AND SAFETY TESTS
// ==================================================

test("Campaign filters work across all three platforms", async () => {
  const fixture =
    createFixture();

  const snapshot =
    await fixture.run({
      series:
        "home_systems_record",
    });

  assert.equal(
    snapshot.rows.length,
    3
  );

  assert.equal(
    fixture.api.calls.length,
    7
  );
});

test("Unmatched campaign filters make no API requests", async () => {
  const fixture =
    createFixture();

  const snapshot =
    await fixture.run({
      series:
        "another_campaign",
    });

  assert.equal(
    snapshot.rows.length,
    0
  );

  assert.equal(
    fixture.api.calls.length,
    0
  );
});

test("Offline and preview exports make no API requests", async () => {
  for (const options of [
    { offline: true },

    { preview: true },
  ]) {
    const fixture =
      createFixture();

    const snapshot =
      await fixture.run(options);

    assert.equal(
      snapshot.rows.length,
      3
    );

    assert.equal(
      fixture.api.calls.length,
      0
    );

    assert.ok(
      snapshot.rows.every(
        (row) =>
          row.collection_status ===
            "not_collected"
      )
    );
  }
});

test("Unified exports do not modify publication history", async () => {
  const fixture =
    createFixture();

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

test("Unified analytics snapshots do not expose credential values", async () => {
  const snapshot =
    await createFixture().run();

  const serialized =
    JSON.stringify(snapshot);

  for (const token of [
    THREADS_TOKEN,
    MASTODON_TOKEN,
  ]) {
    assert.equal(
      serialized.includes(token),
      false
    );
  }
});

// ==================================================
// METRIC COMPLETENESS TESTS
// ==================================================

test("Confirmed zeros count as available metrics", () => {
  const report =
    summarizeMetricCompleteness([
      { likes: 0 },

      { likes: 5 },

      { likes: null },
    ]);

  assert.equal(
    report.likes.available,
    2
  );

  assert.equal(
    report.likes.missing,
    1
  );

  assert.equal(
    report.likes.coverage_pct,
    66.67
  );
});

test("Empty datasets have undefined coverage rather than zero percent", () => {
  const report =
    summarizeMetricCompleteness([]);

  assert.equal(
    report.views.coverage_pct,
    null
  );
});

test("Unsupported Bluesky views do not reduce expected coverage", () => {
  const report =
    summarizeExpectedCoverage([
      {
        platform: "bluesky",

        views: null,

        likes: 0,

        replies: 0,

        reposts: 0,

        quotes: 0,

        shares: null,
      },
    ]);

  assert.equal(
    report.expected_values,
    4
  );

  assert.equal(
    report.coverage_pct,
    100
  );
});

test("Unsupported Mastodon quotes do not reduce expected coverage", () => {
  const report =
    summarizeExpectedCoverage([
      {
        platform: "mastodon",

        likes: 0,

        replies: 0,

        reposts: 0,

        quotes: null,
      },
    ]);

  assert.equal(
    report.expected_values,
    3
  );

  assert.equal(
    report.coverage_pct,
    100
  );
});

test("Quality reports distinguish shared content from platform rows", async () => {
  const snapshot =
    await createFixture().run();

  const report =
    snapshot.quality_report;

  assert.equal(
    report.overall.rows,
    3
  );

  assert.equal(
    report.overall.unique_content,
    1
  );

  assert.equal(
    report.overall
      .rows_with_core_interactions,
    3
  );

  assert.equal(
    report.overall.rows_with_views,
    1
  );

  assert.equal(
    report.overall
      .rows_with_engagement_rate,
    1
  );

  assert.equal(
    report.overall
      .expected_metric_coverage
      .coverage_pct,
    100
  );
});

test("Quality reports retain separate platform summaries", async () => {
  const snapshot =
    await createFixture().run();

  const report =
    snapshot.quality_report;

  for (const platform of [
    "threads",
    "bluesky",
    "mastodon",
  ]) {
    assert.equal(
      report.by_platform[platform]
        .rows,
      1
    );

    assert.equal(
      report.by_platform[platform]
        .collection_status.success,
      1
    );
  }
});

test("Partial data remains usable for core interaction analysis", async () => {
  const snapshot =
    await createFixture({
      failMastodonSource: true,
    }).run();

  const report =
    snapshot.quality_report
      .by_platform.mastodon;

  assert.equal(
    report.collection_status.partial,
    1
  );

  assert.equal(
    report.rows_with_core_interactions,
    1
  );
});

test("Quality reports handle empty exports", () => {
  const report =
    buildQualityReport([]);

  assert.equal(
    report.overall.rows,
    0
  );

  assert.equal(
    report.overall.unique_content,
    0
  );

  assert.deepEqual(
    report.by_platform,
    {}
  );
});

// ==================================================
// PROGRESS REPORTING TESTS
// ==================================================

test("Progress reports first final and interval observations", () => {
  const logs = [];

  const reporter =
    createProgressReporter({
      interval: 10,

      logger: {
        log(message) {
          logs.push(message);
        },
      },
    });

  for (
    let completed = 1;
    completed <= 23;
    completed += 1
  ) {
    reporter({
      completed,

      total: 23,

      platform: "threads",

      status: "success",
    });
  }

  assert.equal(
    logs.length,
    4
  );

  assert.match(
    logs[0],
    /1\/23/
  );

  assert.match(
    logs[1],
    /10\/23/
  );

  assert.match(
    logs[2],
    /20\/23/
  );

  assert.match(
    logs[3],
    /23\/23 \(100%\)/
  );
});

test("Invalid progress intervals are rejected", () => {
  assert.throws(
    () =>
      createProgressReporter({
        interval: 0,
      })
  );
});

// ==================================================
// EXPORT PERSISTENCE TEST
// ==================================================

test("Unified export persists campaign data and quality metadata", async (t) => {
  const directory =
    fs.mkdtempSync(
      path.join(
        os.tmpdir(),

        "social-analytics-integration-"
      )
    );

  t.after(() => {
    fs.rmSync(
      directory,

      {
        recursive: true,
        force: true,
      }
    );
  });

  const snapshot =
    await createFixture().run({
      series:
        "home_systems_record",
    });

  const files =
    writeAnalyticsExport(
      snapshot,

      {
        outputDirectory:
          directory,
      }
    );

  const saved =
    JSON.parse(
      fs.readFileSync(
        files.snapshotPath,

        "utf8"
      )
    );

  assert.equal(
    saved.rows.length,
    3
  );

  assert.equal(
    saved.quality_report.overall.rows,
    3
  );

  assert.equal(
    saved.filters.series,

    "home_systems_record"
  );

  const csv =
    fs.readFileSync(
      files.csvPath,

      "utf8"
    );

  assert.ok(
    csv.includes(
      "Actual Threads campaign text."
    )
  );

  assert.ok(
    csv.includes(
      "Actual Bluesky campaign text."
    )
  );

  assert.ok(
    csv.includes(
      "Actual Mastodon campaign text."
    )
  );

  assert.equal(
    csv.includes(THREADS_TOKEN),
    false
  );

  assert.equal(
    csv.includes(MASTODON_TOKEN),
    false
  );
});


// ==================================================
// FOUR REAL ADAPTERS, ONE REPORT (MOCK HTTP)
// ==================================================

test("All four real analytics adapters consolidate into one CSV and JSON snapshot", async (t) => {
  const { CSV_COLUMNS } = await import("../scripts/analytics/metrics.mjs");
  const { toCsv } = await import("../scripts/analytics/csv.mjs");
  const fixture = createFourPlatformFixture();
  const original = structuredClone(fixture.items);
  const snapshot = await fixture.run();
  assert.equal(snapshot.rows.length, 4);
  assert.equal(snapshot.summary.collectionCounts.success, 4);
  assert.deepEqual(snapshot.rows.map(row => row.platform).sort(), ["bluesky", "instagram", "mastodon", "threads"]);
  assert.equal(snapshot.quality_report.overall.expected_metric_coverage.coverage_pct, 100);
  assert.equal(snapshot.quality_report.overall.unique_content, 1);
  const instagram = getRow(snapshot, "instagram");
  assert.equal(instagram.platform_post_id, INSTAGRAM_ID);
  assert.equal(instagram.media_format, "carousel");
  assert.equal(instagram.media_count, 2);
  assert.equal(instagram.media_count_source, "queue_estimate");
  assert.equal(instagram.post_text, "Queue Instagram caption.");
  assert.equal(instagram.text_source, "queue_estimate");
  assert.equal(instagram.views, 1240);
  assert.equal(instagram.reach, 860);
  assert.equal(instagram.comments, 8);
  assert.equal(instagram.saves, 24);
  assert.equal(instagram.reposts, 0);
  assert.equal(instagram.replies, null);
  assert.equal(instagram.total_interactions, 86);
  assert.equal(instagram.platform_total_interactions, 86);
  assert.equal(instagram.engagement_rate_pct, 6.9355);
  assert.equal(instagram.engagement_rate_reach_pct, 10);
  assert.equal(instagram.avg_watch_time_ms, null);
  for (const [platform, total] of Object.entries({ threads: 45, bluesky: 17, mastodon: 15 })) {
    const row = getRow(snapshot, platform);
    assert.equal(row.total_interactions, total);
    assert.equal(row.reach, null);
    assert.equal(row.saves, null);
    assert.equal(row.engagement_rate_reach_pct, null);
  }
  for (const row of snapshot.rows) {
    assert.deepEqual(Object.keys(row).sort(), [...CSV_COLUMNS].sort());
    assert.equal(row.content_id, fixture.items[0].id);
  }
  assert.equal(fixture.api.calls.length, 7 + 2 + Object.keys(INSTAGRAM_METRICS).length);
  assert.deepEqual(fixture.items, original);
  const outputDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "all-real-adapters-"));
  t.after(() => fs.rmSync(outputDirectory, { recursive: true, force: true }));
  const files = writeAnalyticsExport(snapshot, { outputDirectory });
  assert.deepEqual(JSON.parse(fs.readFileSync(files.snapshotPath, "utf8")).rows, snapshot.rows);
  assert.equal(fs.readFileSync(files.csvPath, "utf8"), toCsv(snapshot.rows, CSV_COLUMNS));
});

test("Instagram rate limits preserve collected metrics and do not block the other three adapters", async () => {
  const fixture = createFourPlatformFixture({ rateLimitInstagram: true });
  const second = structuredClone(fixture.items[0]);
  second.id = "second-instagram-publication";
  second.platforms = { instagram: second.platforms.instagram };
  second.platforms.instagram.published_posts = [{ index: 0, id: "18000000000000002", posted_at: "2027-01-05T14:20:00Z" }];
  fixture.items.push(second);
  const snapshot = await fixture.run();
  const instagram = getRow(snapshot, "instagram");
  assert.equal(snapshot.rows.length, 5);
  assert.equal(instagram.collection_status, "partial");
  assert.equal(instagram.collection_error, "rate_limited");
  assert.equal(instagram.views, 1240);
  assert.equal(instagram.reach, 860);
  assert.equal(instagram.likes, null);
  const blocked = snapshot.rows.find(row => row.content_id === second.id);
  assert.equal(blocked.collection_status, "unavailable");
  assert.equal(blocked.collection_error, "rate_limited");
  for (const platform of ["threads", "bluesky", "mastodon"]) {
    assert.equal(getRow(snapshot, platform).collection_status, "success");
  }
  const calls = fixture.api.calls.filter(call => call.host === "graph.facebook.com");
  assert.equal(calls.length, 5); // identity + metadata + views + reach + rejected likes
  assert.equal(calls.at(-1).metric, "likes");
});

test("Instagram authentication failures leave other platforms' live observations intact", async () => {
  const fixture = createFourPlatformFixture({ failInstagramAuthentication: true });
  const snapshot = await fixture.run();
  assert.equal(snapshot.rows.length, 4);
  assert.equal(getRow(snapshot, "instagram").collection_error, "authentication_failed");
  assert.equal(getRow(snapshot, "instagram").total_interactions, null);
  for (const platform of ["threads", "bluesky", "mastodon"]) {
    assert.equal(getRow(snapshot, platform).collection_status, "success");
  }
  assert.equal(fixture.api.calls.filter(call => call.host === "graph.facebook.com").length, 1);
});

test("Instagram filtering and offline modes apply before the four-platform registry performs requests", async () => {
  const filtered = createFourPlatformFixture();
  const snapshot = await filtered.run({ platform: "instagram" });
  assert.equal(snapshot.rows.length, 1);
  assert.equal(snapshot.rows[0].platform, "instagram");
  assert.equal(snapshot.rows[0].collection_status, "success");
  assert.ok(filtered.api.calls.every(call => call.host === "graph.facebook.com"));
  for (const flag of ["preview", "offline"]) {
    const fixture = createFourPlatformFixture();
    const result = await fixture.run({ [flag]: true });
    assert.equal(result.rows.length, 4);
    assert.equal(fixture.api.calls.length, 0);
    assert.ok(result.rows.every(row => row.collection_status === "not_collected" && row.total_interactions === null));
    assert.equal(getRow(result, "instagram").media_format, "carousel");
  }
});
