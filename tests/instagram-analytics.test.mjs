
import test from "node:test";
import assert from "node:assert/strict";

import {
  createInstagramAnalyticsAdapter,
  extractInstagramInsight,
  classifyInstagramMedia,
  getInstagramMetricsForFormat,
  normalizeInstagramMetric,
} from "../scripts/analytics/platforms/instagram.mjs";

import { deriveInstagramMetrics } from "../scripts/analytics/metrics.mjs";

import {
  parseInstagramInspectArguments,
} from "../scripts/analytics/inspect_instagram.mjs";

// ==================================================
// FIXTURES
// ==================================================

const USER_ID =
  "17841400000000001";

const MEDIA_ID =
  "18000000000000001";

const TOKEN =
  "synthetic-analytics-token";

const env = {
  INSTAGRAM_AUTH_MODE:
    "unified_login",

  INSTAGRAM_API_VERSION:
    "v25.0",

  INSTAGRAM_GDD_USER_ID:
    USER_ID,

  INSTAGRAM_GDD_USERNAME:
    "gdd_example",

  INSTAGRAM_GDD_ANALYTICS_ACCESS_TOKEN:
    TOKEN,

  INSTAGRAM_GDD_ACCESS_TOKEN:
    "synthetic-publishing-token",
};

const values = {
  views: 1240,

  reach: 860,

  likes: 42,

  comments: 8,

  shares: 12,

  saved: 24,

  reposts: 2,

  total_interactions: 88,

  ig_reels_avg_watch_time: 3800,

  ig_reels_video_view_total_time:
    4712000,
};

function createMedia(format) {
  const types = {
    image: "IMAGE",

    carousel: "CAROUSEL_ALBUM",

    reel: "VIDEO",
  };

  return {
    id: MEDIA_ID,

    username: "gdd_example",

    owner: {
      id: USER_ID,
    },

    caption:
      "Actual published Instagram caption.",

    media_type:
      types[format],

    media_product_type:
      format === "reel"
        ? "REELS"
        : "FEED",

    permalink:
      format === "reel" ? "https://www.instagram.com/reel/example/" : "https://www.instagram.com/p/example/",

    timestamp:
      "2026-12-15T15:00:00Z",
  };
}

function createMockApi({
  format = "image",

  wrongIdentity = false,

  wrongOwner = false,

  rejectOwnerField = false,

  rejectMetadataField = null,
  rejectAllMetadata = false,
  ambiguousReelLink = false,
  reelFeedFlag = undefined,

  publicCounts = {},

  missingMetric = null,

  unsupportedMetric = null,

  rateLimitedMetric = null,

  invalidToken = false,

  metricValues = {},
} = {}) {
  const calls = [];

  async function fetchImpl(
    input,
    options
  ) {
    const url =
      new URL(input);

    assert.equal(
      url.origin,
      "https://graph.facebook.com"
    );

    assert.equal(
      options.method,
      "GET"
    );

    assert.equal(
      new Headers(options.headers)
        .get("Authorization"),

      `Bearer ${TOKEN}`
    );

    assert.equal(
      url.searchParams.has("access_token"),
      false
    );

    const endpoint =
      url.pathname.replace(
        /^\/v\d+\.\d+\//,
        ""
      );

    const metric =
      url.searchParams.get("metric");

    calls.push({
      endpoint,
      metric,
      fields: url.searchParams.get("fields"),
    });

    if (invalidToken) {
      return Response.json(
        {
          error: {
            code: 190,

            message:
              "Synthetic token failure.",
          },
        },

        { status: 401 }
      );
    }

    if (
      endpoint ===
        "me/assigned_instagram_accounts"
    ) {
      return Response.json({
        data: [
          {
            id:
              wrongIdentity
                ? "99999"
                : USER_ID,

            username:
              "gdd_example",
          },
        ],
      });
    }

    if (endpoint === MEDIA_ID) {
      const fields = url.searchParams.get("fields")?.split(",") ?? [];
      // Model Unified Login: Facebook Login-only fields are rejected,
      // not silently returned in a generous mock response.
      if (rejectAllMetadata || fields.some(field => ["caption", "media_product_type"].includes(field)) ||
          (rejectOwnerField && fields.includes("owner")) ||
          (rejectMetadataField && fields.includes(rejectMetadataField))) {
        return Response.json({ error: { code: 100 } }, { status: 400 });
      }
      const media = { ...createMedia(format), ...publicCounts };
      if (wrongOwner) media.owner.id = "99999";
      if (ambiguousReelLink) media.permalink = "https://www.instagram.com/p/example/";
      if (typeof reelFeedFlag === "boolean") media.is_shared_to_feed = reelFeedFlag;
      return Response.json(Object.fromEntries(Object.entries(media).filter(([key]) => fields.includes(key))));
    }

    if (
      endpoint ===
        `${MEDIA_ID}/insights`
    ) {
      if (
        metric === rateLimitedMetric
      ) {
        return Response.json(
          {
            error: {
              code: 4,

              message:
                "Synthetic rate limit.",
            },
          },

          { status: 429 }
        );
      }

      if (
        metric === unsupportedMetric
      ) {
        return Response.json(
          {
            error: {
              code: 100,

              message:
                "Synthetic unsupported metric.",
            },
          },

          { status: 400 }
        );
      }

      if (metric === missingMetric) {
        return Response.json({
          data: [],
        });
      }

      const value =
        Object.hasOwn(
          metricValues,
          metric
        )
          ? metricValues[metric]
          : values[metric];

      return Response.json({
        data: [
          {
            name: metric,

            period:
              "lifetime",

            values: [
              { value },
            ],
          },
        ],
      });
    }

    throw new Error(
      "Unexpected mock Instagram API request."
    );
  }

  return {
    calls,
    fetchImpl,
  };
}

function createFixture(
  apiOptions = {},

  envOverrides = {}
) {
  const api =
    createMockApi(apiOptions);

  const adapter =
    createInstagramAnalyticsAdapter({
      env: {
        ...env,
        ...envOverrides,
      },

      fetchImpl:
        api.fetchImpl,
    });

  return {
    calls: api.calls,

    adapter,
    collect() {
      return adapter.collectMedia({
        accountId:
          "garretts_dev_desk",

        mediaId:
          MEDIA_ID,
      });
    },
  };
}

// ==================================================
// METRIC NORMALIZATION
// ==================================================

test("A confirmed zero is preserved", () => {
  assert.equal(
    normalizeInstagramMetric(0),
    0
  );
});

test("Unavailable metrics are not converted to zero", () => {
  for (const value of [
    null,
    undefined,
    "",
    "0",
    -1,
    Infinity,
    NaN,
    {},
  ]) {
    assert.equal(
      normalizeInstagramMetric(value),
      null
    );
  }
});

test("Lifetime Insights values are extracted", () => {
  const result =
    extractInstagramInsight(
      {
        data: [
          {
            name: "reach",

            period: "lifetime",

            values: [
              { value: 100 },
            ],
          },
        ],
      },

      "reach"
    );

  assert.equal(result, 100);
});

test("Scalar total_value responses are supported", () => {
  const result =
    extractInstagramInsight(
      {
        data: [
          {
            name: "views",

            period: "lifetime",

            total_value: {
              value: 25,
            },
          },
        ],
      },

      "views"
    );

  assert.equal(result, 25);
});

test("Empty Insights responses remain unavailable", () => {
  assert.equal(
    extractInstagramInsight(
      { data: [] },
      "reach"
    ),

    null
  );
});

test("Daily measurements are not treated as lifetime metrics", () => {
  assert.equal(
    extractInstagramInsight(
      {
        data: [
          {
            name: "reach",

            period: "day",

            values: [
              { value: 100 },
            ],
          },
        ],
      },

      "reach"
    ),

    null
  );
});

test("Multiple observations are not summed automatically", () => {
  assert.equal(
    extractInstagramInsight(
      {
        data: [
          {
            name: "views",

            values: [
              { value: 10 },
              { value: 20 },
            ],
          },
        ],
      },

      "views"
    ),

    null
  );
});

// ==================================================
// MEDIA FORMAT
// ==================================================

for (const format of [
  "image",
  "carousel",
  "reel",
]) {
  test(`Instagram identifies ${format} media`, () => {
    assert.equal(
      classifyInstagramMedia(
        createMedia(format)
      ),

      format
    );
  });
}

test("Stories are outside the initial analytics contract", () => {
  assert.equal(
    classifyInstagramMedia({
      media_type: "IMAGE",

      media_product_type: "STORY",
    }),

    null
  );
});

test("Watch-time metrics are requested only for Reels", () => {
  assert.ok(
    getInstagramMetricsForFormat("reel")
      .includes(
        "ig_reels_avg_watch_time"
      )
  );

  assert.equal(
    getInstagramMetricsForFormat("image")
      .includes(
        "ig_reels_avg_watch_time"
      ),

    false
  );
});

// ==================================================
// DERIVED METRICS
// ==================================================

test("Instagram core interactions use four components", () => {
  const result =
    deriveInstagramMetrics({
      likes: 42,

      comments: 8,

      shares: 12,

      saves: 24,

      reposts: 2,

      replies: 8,

      views: 1240,

      reach: 860,

      platform_total_interactions: 88,
    });

  assert.equal(
    result.total_interactions,
    86
  );

  assert.equal(
    result.platform_total_interactions,
    88
  );

  assert.equal(
    result.engagement_rate_pct,
    6.9355
  );

  assert.equal(
    result.engagement_rate_reach_pct,
    10
  );
});

test("Missing interaction components prevent derived totals", () => {
  const result =
    deriveInstagramMetrics({
      likes: 42,

      comments: 8,

      shares: 12,

      saves: null,

      views: 1240,

      reach: 860,
    });

  assert.equal(
    result.total_interactions,
    null
  );

  assert.equal(
    result.engagement_rate_pct,
    null
  );

  assert.equal(
    result.engagement_rate_reach_pct,
    null
  );
});

test("Confirmed zero interactions remain zero", () => {
  const result =
    deriveInstagramMetrics({
      likes: 0,

      comments: 0,

      shares: 0,

      saves: 0,

      views: 10,

      reach: 5,
    });

  assert.equal(
    result.total_interactions,
    0
  );

  assert.equal(
    result.engagement_rate_pct,
    0
  );
});

test("Zero denominators do not produce invalid rates", () => {
  const result =
    deriveInstagramMetrics({
      likes: 1,

      comments: 0,

      shares: 0,

      saves: 0,

      views: 0,

      reach: 0,
    });

  assert.equal(
    result.engagement_rate_pct,
    null
  );

  assert.equal(
    result.engagement_rate_reach_pct,
    null
  );
});

// ==================================================
// LIVE COLLECTION BEHAVIOR — MOCKED
// ==================================================

test("Image analytics retain metadata and Insights", async () => {
  const fixture =
    createFixture();

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "success"
  );

  assert.equal(
    result.mediaFormat,
    "image"
  );

  assert.equal(
    result.metrics.views,
    1240
  );

  assert.equal(
    result.metrics.saves,
    24
  );

  assert.equal(
    result.metrics.total_interactions,
    86
  );

  assert.equal(
    result.metrics.avg_watch_time_ms,
    null
  );

  assert.equal(
    result.actualText,
    null
  );

  assert.equal(
    result.mediaCount,
    1
  );
});

test("Carousel analytics collect the parent media object", async () => {
  const fixture =
    createFixture({
      format: "carousel",
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "success"
  );

  assert.equal(
    result.mediaFormat,
    "carousel"
  );

  assert.equal(
    result.mediaCount,
    null
  );

  assert.equal(
    fixture.calls.some(
      (call) =>
        call.endpoint.includes(
          "/children"
        )
    ),

    false
  );
});

test("Reels collect additional watch-time metrics", async () => {
  const fixture =
    createFixture({
      format: "reel",
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "success"
  );

  assert.equal(
    result.mediaFormat,
    "reel"
  );

  assert.equal(
    result.metrics.avg_watch_time_ms,
    3800
  );

  assert.equal(
    result.metrics.total_watch_time_ms,
    4712000
  );
});

test("Unavailable required metrics produce partial observations", async () => {
  const fixture =
    createFixture({
      missingMetric: "saved",
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "partial"
  );

  assert.equal(
    result.metrics.saves,
    null
  );

  assert.equal(
    result.metrics.total_interactions,
    null
  );

  assert.equal(
    result.metrics.likes,
    42
  );
});

test("Unavailable optional metrics do not invalidate core results", async () => {
  const fixture =
    createFixture({
      unsupportedMetric:
        "reposts",
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "success"
  );

  assert.equal(
    result.metrics.reposts,
    null
  );

  assert.equal(
    result.metrics.total_interactions,
    86
  );

  assert.equal(
    result.metricIssues.reposts,
    "invalid_or_unsupported_request"
  );
});

test("Zero API values survive collection", async () => {
  const fixture =
    createFixture({
      metricValues: {
        likes: 0,

        comments: 0,

        shares: 0,

        saved: 0,
      },
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.metrics.total_interactions,
    0
  );

  assert.equal(
    result.metrics.engagement_rate_pct,
    0
  );
});

// ==================================================
// SECURITY AND FAILURE ISOLATION
// ==================================================

test("An incorrect assigned account prevents media collection", async () => {
  const fixture =
    createFixture({
      wrongIdentity: true,
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "error"
  );

  assert.equal(
    fixture.calls.length,
    1
  );
});

test("Incorrect media ownership prevents Insights collection", async () => {
  const fixture =
    createFixture({
      wrongOwner: true,
    });

  const result =
    await fixture.collect();

  assert.equal(
    result.status,
    "error"
  );

  assert.equal(
    fixture.calls.some(
      (call) =>
        call.endpoint.endsWith(
          "/insights"
        )
    ),

    false
  );
});

test("Analytics never fall back to publishing credentials", async () => {
  const fixture =
    createFixture(
      {},

      {
        INSTAGRAM_GDD_ANALYTICS_ACCESS_TOKEN:
          "",
      }
    );

  const result =
    await fixture.collect();

  assert.equal(
    result.error,
    "credential_not_configured"
  );

  assert.equal(
    fixture.calls.length,
    0
  );
});

test("Authentication failure blocks repeated account requests", async () => {
  const fixture =
    createFixture({
      invalidToken: true,
    });

  const first =
    await fixture.collect();

  assert.equal(
    first.error,
    "authentication_failed"
  );

  const callCount =
    fixture.calls.length;

  const second =
    await fixture.collect();

  assert.equal(
    second.status,
    "unavailable"
  );

  assert.equal(
    fixture.calls.length,
    callCount
  );
});

test("Rate limits stop the remaining Instagram requests", async () => {
  const fixture =
    createFixture({
      rateLimitedMetric: "likes",
    });

  const first =
    await fixture.collect();

  assert.equal(
    first.error,
    "rate_limited"
  );

  assert.equal(
    first.metrics.views,
    1240
  );

  assert.equal(
    first.metrics.likes,
    null
  );

  const callCount =
    fixture.calls.length;

  const second =
    await fixture.collect();

  assert.equal(
    second.error,
    "rate_limited"
  );

  assert.equal(
    fixture.calls.length,
    callCount
  );
});

test("Successful account identity verification is reused", async () => {
  const fixture =
    createFixture();

  await fixture.collect();
  await fixture.collect();

  const identityRequests =
    fixture.calls.filter(
      (call) =>
        call.endpoint ===
          "me/assigned_instagram_accounts"
    );

  assert.equal(
    identityRequests.length,
    1
  );
});

test("Collection results exclude credential values", async () => {
  const fixture =
    createFixture();

  const result =
    await fixture.collect();

  assert.equal(
    JSON.stringify(result)
      .includes(TOKEN),

    false
  );
});

// ==================================================
// DIAGNOSTIC CLI
// ==================================================

test("Diagnostic defaults to the GDD account", () => {
  const options =
    parseInstagramInspectArguments([
      `--media-id=${MEDIA_ID}`,
    ]);

  assert.equal(
    options.account,
    "garretts_dev_desk"
  );

  assert.equal(
    options.mediaId,
    MEDIA_ID
  );
});

test("Diagnostic media identifiers remain strings", () => {
  assert.equal(
    parseInstagramInspectArguments([
      `--media-id=${MEDIA_ID}`,
    ]).mediaId,

    MEDIA_ID
  );
});

test("Diagnostic rejects publication commands", () => {
  assert.throws(
    () =>
      parseInstagramInspectArguments([
        `--media-id=${MEDIA_ID}`,

        "--publish",
      ])
  );
});

// Regression for the real publication descriptor used by collectPublications.
test("Common collector accepts account and remoteReference", async () => {
  const fixture = createFixture();
  const result = await fixture.adapter.collect({
    account: "garretts_dev_desk", platform: "instagram", remoteReference: MEDIA_ID,
  }, { options: {} });
  assert.equal(result.status, "success");
  assert.equal(result.metrics.total_interactions, 86);
  assert.equal(result.postText, null);
  assert.equal(result.textSource, null);
});

test("Common collector does not contact Meta in offline or preview mode", async () => {
  const fixture = createFixture();
  for (const options of [{ offline: true }, { preview: true }]) {
    const result = await fixture.adapter.collect({ account: "garretts_dev_desk", remoteReference: MEDIA_ID }, { options });
    assert.equal(result.status, "not_collected");
  }
  assert.equal(fixture.calls.length, 0);
});

test("Fractional counts are not accepted as interaction counts", () => {
  assert.equal(extractInstagramInsight({ data: [{ name: "likes", period: "lifetime", values: [{ value: 1.5 }] }] }, "likes"), null);
});


test("Unsupported owner field falls back to username ownership verification", async () => {
  const fixture = createFixture({ rejectOwnerField: true });
  const result = await fixture.collect();
  assert.equal(result.status, "success");
  assert.equal(fixture.calls.filter(call => call.endpoint === MEDIA_ID).length, 2);
});

test("Unsupported likes metric can use the media counter without inventing zero", async () => {
  const fixture = createFixture({ unsupportedMetric: "likes", publicCounts: { like_count: 0 } });
  const result = await fixture.collect();
  assert.equal(result.metrics.likes, 0);
  assert.equal(result.metrics.total_interactions, 44);
  assert.equal(result.status, "success");
});


// These tests exercise the actual shared metrics module, queue discovery and
// exporter in the installed repository. No credentials or API calls are needed.
test("CSV extension preserves existing columns and numeric zero values", async () => {
  const { toCsv } = await import("../scripts/analytics/csv.mjs");
  const { CSV_COLUMNS: columns } = await import("../scripts/analytics/metrics.mjs");
  assert.equal(columns[0], "content_id");
  assert.equal(columns.filter(field => field === "reach").length, 1);
  assert.equal(toCsv([{ reach: 0, saves: null, media_format: "reel" }],
    ["reach", "saves", "media_format"]),
    '"reach","saves","media_format"\r\n0,,"reel"\r\n');
});

function createExportFixture() {
  return {
    id: "instagram-export-regression-001",
    account: "garretts_dev_desk",
    theme: "integration_test",
    series: "instagram_regression",
    scheduled_at: "2026-12-15T09:15:00-05:00",
    posts: [],
    media: [],
    alt: [],
    platforms: {
      instagram: {
        status: "posted",
        format: "carousel",
        posts: ["Queue caption."],
        media: [
          { type: "image", path: "media/instagram/example-slide-01.jpg", alt: "Slide one." },
          { type: "image", path: "media/instagram/example-slide-02.jpg", alt: "Slide two." },
        ],
        posted_at: "2026-12-15T14:20:00Z",
        posted_account: "garretts_dev_desk",
        published_posts: [{ index: 0, id: MEDIA_ID, posted_at: "2026-12-15T14:20:00Z" }],
      },
    },
  };
}

test("Unified exporter retains Instagram metrics, caption provenance and carousel grain", async () => {
  const { buildAnalyticsExport, writeAnalyticsExport, ANALYTICS_EXPORT_COLUMNS } = await import("../scripts/analytics/export_insights.mjs");
  const { loadConfig } = await import("../scripts/shared/config.mjs");
  const { default: fs } = await import("node:fs");
  const { default: os } = await import("node:os");
  const { default: path } = await import("node:path");
  const item = createExportFixture();
  const original = structuredClone(item);
  const config = loadConfig();
  const now = new Date("2026-12-15T18:00:00Z");
  const queueLoader = () => ({ documents: [{ filePath: "synthetic.json", items: [item] }], errors: [] });
  const fixture = createFixture({ format: "carousel" });
  const snapshot = await buildAnalyticsExport({
    config, now, queueLoader,
    options: { days: 7, platform: "instagram", account: "garretts_dev_desk" },
    observationCollector: (publication, context) => fixture.adapter.collect(publication, context),
  });
  assert.equal(snapshot.rows.length, 1);
  const row = snapshot.rows[0];
  assert.equal(row.platform_post_id, MEDIA_ID);
  assert.equal(row.media_format, "carousel");
  assert.equal(row.media_count, 2);
  assert.equal(row.media_count_source, "queue_estimate");
  assert.equal(row.post_text, "Queue caption.");
  assert.equal(row.text_source, "queue_estimate");
  assert.equal(row.reach, 860);
  assert.equal(row.saves, 24);
  assert.equal(row.comments, 8);
  assert.equal(row.total_interactions, 86);
  assert.equal(row.engagement_rate_reach_pct, 10);
  assert.equal(row.avg_watch_time_ms, null);
  assert.equal(row.collection_status, "success");
  assert.equal(snapshot.quality_report.by_platform.instagram.expected_metric_coverage.coverage_pct, 100);
  assert.deepEqual(item, original);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "instagram-export-test-"));
  try {
    const files = writeAnalyticsExport(snapshot, { outputDirectory: temp });
    const csv = fs.readFileSync(files.csvPath, "utf8");
    const json = JSON.parse(fs.readFileSync(files.snapshotPath, "utf8"));
    assert.equal(csv.split("\r\n")[0], ANALYTICS_EXPORT_COLUMNS.map(field => `"${field}"`).join(","));
    assert.equal(json.rows[0].saves, 24);
    assert.equal(json.rows[0].avg_watch_time_ms, null);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test("Unified exporter bypasses even injected collectors in offline and preview modes", async () => {
  const { buildAnalyticsExport } = await import("../scripts/analytics/export_insights.mjs");
  const { loadConfig } = await import("../scripts/shared/config.mjs");
  const item = createExportFixture();
  const config = loadConfig();
  for (const flag of ["offline", "preview"]) {
    let calls = 0;
    const snapshot = await buildAnalyticsExport({
      config, now: new Date("2026-12-15T18:00:00Z"),
      options: { days: 7, platform: "instagram", [flag]: true },
      queueLoader: () => ({ documents: [{ filePath: "synthetic.json", items: [item] }], errors: [] }),
      observationCollector: async () => { calls++; throw Error("Unexpected collection"); },
    });
    assert.equal(calls, 0);
    assert.equal(snapshot.rows.length, 1);
    assert.equal(snapshot.rows[0].media_format, "carousel");
    assert.equal(snapshot.rows[0].reach, null);
    assert.equal(snapshot.rows[0].total_interactions, null);
    assert.equal(snapshot.rows[0].collection_status, "not_collected");
  }
});

test("Four platforms consolidate into one report without changing original engagement definitions", async () => {
  const { buildAnalyticsExport, writeAnalyticsExport, createObservationCollector } = await import("../scripts/analytics/export_insights.mjs");
  const { CSV_COLUMNS } = await import("../scripts/analytics/metrics.mjs");
  const { loadConfig } = await import("../scripts/shared/config.mjs");
  const fs = await import("node:fs");
  const os = await import("node:os");
  const path = await import("node:path");
  const item = createExportFixture();
  item.posts = ["Shared text."];
  const posted_at = "2026-12-15T14:20:00Z";
  for (const platform of ["threads", "bluesky", "mastodon"]) {
    item.platforms[platform] = {
      status: "posted", posted_at, posted_account: item.account,
      published_posts: [{ index: 0, posted_at, ...(platform === "bluesky" ? { uri: "at://did:plc:example/app.bsky.feed.post/example", cid: "bafyexample" } : { id: platform === "threads" ? "123456" : "789012" }) }],
    };
  }
  const original = structuredClone(item);
  const fixture = createFixture({ format: "carousel" });
  const config = loadConfig();
  const queueLoader = () => ({ documents: [{ filePath: "synthetic.json", items: [item] }], errors: [] });
  const snapshot = await buildAnalyticsExport({ config, queueLoader, now: new Date("2026-12-15T18:00:00Z"), options: { days: 7, platform: "all" },
    observationCollector: (publication, context) => publication.platform === "instagram"
      ? fixture.adapter.collect(publication, context)
      : { status: "success", metrics: { likes: 3, replies: 2, reposts: 1, views: publication.platform === "threads" ? 100 : null }, postText: "Shared text." },
  });
  assert.equal(snapshot.rows.length, 4);
  assert.deepEqual(snapshot.rows.map(row => row.platform).sort(), ["bluesky", "instagram", "mastodon", "threads"]);
  for (const row of snapshot.rows) {
    assert.equal(row.content_id, item.id);
    assert.deepEqual(Object.keys(row).sort(), [...CSV_COLUMNS].sort());
    if (row.platform === "instagram") {
      assert.equal(row.total_interactions, 86);
      assert.equal(row.engagement_rate_reach_pct, 10);
      assert.equal(row.replies, null);
    } else {
      assert.equal(row.total_interactions, 6);
      assert.equal(row.engagement_rate_pct, row.platform === "threads" ? 6 : null);
      assert.equal(row.media_format, null);
      assert.equal(row.saves, null);
      assert.equal(row.engagement_rate_reach_pct, null);
    }
    assert.equal(snapshot.summary.byPlatform[row.platform], 1);
  }
  assert.deepEqual(item, original);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "four-platform-export-"));
  try {
    const files = writeAnalyticsExport(snapshot, { outputDirectory: temp });
    assert.equal(JSON.parse(fs.readFileSync(files.snapshotPath, "utf8")).rows.length, 4);
    assert.equal(fs.readFileSync(files.csvPath, "utf8").split("\r\n")[0], CSV_COLUMNS.map(field => `"${field}"`).join(","));
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
});

test("Shared normalization retains fractional watch time and derives fractional reach rates", () => {
  const result = deriveInstagramMetrics({ likes: 1, comments: 0, shares: 0, saves: 0, views: 10, reach: 3, avg_watch_time_ms: 1250.5 });
  assert.equal(result.avg_watch_time_ms, 1250.5);
  assert.equal(result.engagement_rate_reach_pct, 33.3333);
});


test("Unified Login collection never requests Facebook Login-only metadata fields", async () => {
  for (const format of ["image", "carousel", "reel"]) {
    const fixture = createFixture({ format });
    const result = await fixture.collect();
    assert.equal(result.status, "success");
    assert.equal(result.mediaFormat, format);
    assert.equal(result.actualText, null);
    const request = fixture.calls.find(call => call.endpoint === MEDIA_ID);
    assert.ok(request.fields.includes("media_type"));
    assert.ok(!request.fields.split(",").includes("caption"));
    assert.ok(!request.fields.split(",").includes("media_product_type"));
  }
});

test("A verified queue Reel can use its recorded format when the permalink is ambiguous", async () => {
  const fixture = createFixture({ format: "reel", ambiguousReelLink: true });
  const result = await fixture.adapter.collect({ account: "garretts_dev_desk", remoteReference: MEDIA_ID, mediaFormat: "reel" });
  assert.equal(result.status, "success");
  assert.equal(result.mediaFormat, "reel");
  assert.equal(result.metrics.avg_watch_time_ms, 3800);
  assert.equal(fixture.calls.filter(call => call.endpoint === MEDIA_ID).length, 1);
});

test("An ambiguous standalone video is classified as a Reel only when the Reel-only field is returned", async () => {
  const fixture = createFixture({ format: "reel", ambiguousReelLink: true, reelFeedFlag: false });
  const result = await fixture.collect();
  assert.equal(result.status, "success");
  assert.equal(result.mediaFormat, "reel");
  assert.ok(fixture.calls.some(call => call.fields === "id,is_shared_to_feed"));
  const unknown = createFixture({ format: "reel", ambiguousReelLink: true });
  const failure = await unknown.collect();
  assert.equal(failure.status, "error");
  assert.equal(failure.diagnostic.stage, "media_metadata");
  assert.ok(!unknown.calls.some(call => call.endpoint.endsWith("/insights")));
});

test("Recorded Reel format cannot override incompatible remote image metadata", async () => {
  const fixture = createFixture({ format: "image" });
  const result = await fixture.adapter.collect({ account: "garretts_dev_desk", remoteReference: MEDIA_ID, mediaFormat: "reel" });
  assert.equal(result.status, "error");
  assert.ok(!fixture.calls.some(call => call.endpoint.endsWith("/insights")));
});

test("Unsupported optional metadata falls back to minimal fields while retaining ownership checks", async () => {
  const fixture = createFixture({ rejectMetadataField: "permalink" });
  const result = await fixture.collect();
  assert.equal(result.status, "success");
  assert.equal(result.postUrl, null);
  assert.equal(result.metrics.reach, 860);
  assert.equal(fixture.calls.filter(call => call.endpoint === MEDIA_ID).length, 3);
  const wrong = createFixture({ rejectMetadataField: "permalink", wrongOwner: true });
  assert.equal((await wrong.collect()).status, "error");
  assert.ok(!wrong.calls.some(call => call.endpoint.endsWith("/insights")));
});

test("Metadata failures report bounded safe HTTP diagnostics without Insights requests", async () => {
  const fixture = createFixture({ rejectAllMetadata: true });
  const result = await fixture.collect();
  assert.equal(result.error, "invalid_or_unsupported_request");
  assert.deepEqual(result.diagnostic, { stage: "media_metadata", httpStatus: 400, apiCode: 100 });
  assert.equal(fixture.calls.filter(call => call.endpoint === MEDIA_ID).length, 5);
  assert.ok(!fixture.calls.some(call => call.endpoint.endsWith("/insights")));
});

test("Diagnostic format hint is validated", () => {
  assert.equal(parseInstagramInspectArguments([`--media-id=${MEDIA_ID}`, "--format=reel"]).format, "reel");
  assert.throws(() => parseInstagramInspectArguments([`--media-id=${MEDIA_ID}`, "--format=story"]));
});
