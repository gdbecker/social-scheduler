
import test from "node:test";
import assert from "node:assert/strict";

import fs from "node:fs";
import path from "node:path";
import os from "node:os";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  getLocalDate,
  validateCalendarDate,
  addCalendarDays,
  createDateRange,
  isWithinDateRange,
} from "../scripts/analytics/date_range.mjs";

import {
  getRemoteReference,
  normalizeAnalyticsFilters,
  collectPublications,
} from "../scripts/analytics/collect_publications.mjs";

import {
  CSV_COLUMNS,
  normalizeMetric,
  normalizeMetrics,
  calculateEngagement,
  analyzeText,
  getLocalTimeInformation,
  buildAnalyticsRow,
} from "../scripts/analytics/metrics.mjs";

import {
  encodeCsvField,
  protectSpreadsheetText,
  toCsv,
} from "../scripts/analytics/csv.mjs";

import {
  parseArguments,
  createExportFilename,
  buildAnalyticsExport,
  writeAnalyticsExport,
} from "../scripts/analytics/export_insights.mjs";

// ==================================================
// FIXTURES
// ==================================================

const config = loadConfig();

const NOW = new Date(
  "2027-01-24T18:00:00Z"
);

const RANGE = createDateRange({
  from: "2027-01-04",
  to: "2027-01-24",
  now: NOW,
});

function createPost(overrides = {}) {
  return {
    id: "analytics-example-001",

    account:
      "garretts_dev_desk",

    theme:
      "practical_workflows",

    series:
      "example_campaign",

    scheduled_at:
      "2027-01-05T09:15:00-05:00",

    posts: [
      "What makes a useful dashboard?\n\n" +
      "Learn more: https://example.com",
    ],

    media: [],

    alt: [],

    platforms: {
      threads: {
        status: "posted",

        posted_at:
          "2027-01-05T14:18:00Z",

        published_posts: [
          {
            index: 0,

            id:
              "12345678901234567890",

            posted_at:
              "2027-01-05T14:17:00Z",
          },
        ],
      },

      bluesky: {
        status: "posted",

        posted_at:
          "2027-01-05T14:19:00Z",

        published_posts: [
          {
            index: 0,

            uri:
              "at://did:plc:example/" +
              "app.bsky.feed.post/example1",

            cid:
              "example-cid",

            posted_at:
              "2027-01-05T14:19:00Z",
          },
        ],
      },

      mastodon: {
        status: "posted",

        visibility: "public",

        posted_at:
          "2027-01-05T14:20:00Z",

        published_posts: [
          {
            index: 0,

            id:
              "98765432101234567890",

            posted_at:
              "2027-01-05T14:20:00Z",
          },
        ],
      },
    },

    ...overrides,
  };
}

function createDocuments(items) {
  return [
    {
      filePath:
        "posts/analytics-fixture.json",

      items,
    },
  ];
}

function discover(
  items = [createPost()],

  overrides = {}
) {
  return collectPublications({
    documents:
      createDocuments(items),

    config,

    range: RANGE,

    ...overrides,
  });
}

function getThreadsPublication() {
  return discover()
    .publications
    .find(
      (publication) =>
        publication.platform === "threads"
    );
}

function createQueueLoader(
  items = [createPost()]
) {
  return () => ({
    documents:
      createDocuments(items),

    errors: [],
  });
}

async function createSnapshot(
  overrides = {}
) {
  const {
    options: customOptions,
    ...remainingOverrides
  } = overrides;

  return buildAnalyticsExport({
    config,

    now: NOW,

    queueLoader:
      createQueueLoader(),

    ...remainingOverrides,

    options: {
      from: "2027-01-04",
      to: "2027-01-24",

      offline: true,

      ...customOptions,
    },
  });
}

// ==================================================
// DATE RANGE TESTS
// ==================================================

test("Winter timestamps resolve to the correct Eastern date", () => {
  assert.equal(
    getLocalDate(
      "2027-01-05T04:59:00Z"
    ),

    "2027-01-04"
  );
});

test("Summer timestamps respect daylight saving time", () => {
  assert.equal(
    getLocalDate(
      "2027-07-05T03:59:00Z"
    ),

    "2027-07-04"
  );

  assert.equal(
    getLocalDate(
      "2027-07-05T04:00:00Z"
    ),

    "2027-07-05"
  );
});

test("Calendar dates must use YYYY-MM-DD format", () => {
  assert.throws(
    () => validateCalendarDate(
      "01/05/2027"
    )
  );
});

test("Impossible calendar dates are rejected", () => {
  assert.throws(
    () => validateCalendarDate(
      "2027-02-30"
    )
  );
});

test("Valid leap dates are accepted", () => {
  assert.equal(
    validateCalendarDate(
      "2028-02-29"
    ),

    "2028-02-29"
  );
});

test("Calendar arithmetic handles year boundaries", () => {
  assert.equal(
    addCalendarDays(
      "2027-01-01",
      -1
    ),

    "2026-12-31"
  );
});

test("Rolling ranges include the current calendar date", () => {
  const range = createDateRange({
    days: 21,

    now: NOW,
  });

  assert.equal(
    range.from,
    "2027-01-04"
  );

  assert.equal(
    range.to,
    "2027-01-24"
  );
});

test("A one-day range includes only today", () => {
  const range = createDateRange({
    days: 1,
    now: NOW,
  });

  assert.equal(
    range.from,
    range.to
  );
});

test("Rolling ranges reject invalid day counts", () => {
  for (const days of [
    0,
    -1,
    1.5,
    4000,
  ]) {
    assert.throws(
      () => createDateRange({
        days,
        now: NOW,
      })
    );
  }
});

test("Explicit ranges require both endpoints", () => {
  assert.throws(
    () => createDateRange({
      from: "2027-01-04",
      now: NOW,
    })
  );
});

test("Reversed date ranges are rejected", () => {
  assert.throws(
    () => createDateRange({
      from: "2027-01-24",
      to: "2027-01-04",
      now: NOW,
    })
  );
});

test("Rolling and explicit filters cannot be combined", () => {
  assert.throws(
    () => createDateRange({
      days: 7,
      from: "2027-01-04",
      to: "2027-01-24",
      now: NOW,
    })
  );
});

test("Date range boundaries include complete Eastern dates", () => {
  assert.equal(
    isWithinDateRange(
      "2027-01-04T04:59:59Z",
      RANGE
    ),

    false
  );

  assert.equal(
    isWithinDateRange(
      "2027-01-04T05:00:00Z",
      RANGE
    ),

    true
  );

  assert.equal(
    isWithinDateRange(
      "2027-01-25T04:59:59Z",
      RANGE
    ),

    true
  );

  assert.equal(
    isWithinDateRange(
      "2027-01-25T05:00:00Z",
      RANGE
    ),

    false
  );
});

test("Date ranges remain correct across daylight saving changes", () => {
  const range = createDateRange({
    from: "2027-03-14",
    to: "2027-03-14",
    now: NOW,
  });

  assert.equal(
    isWithinDateRange(
      "2027-03-14T05:00:00Z",
      range
    ),

    true
  );

  assert.equal(
    isWithinDateRange(
      "2027-03-15T03:59:59Z",
      range
    ),

    true
  );

  assert.equal(
    isWithinDateRange(
      "2027-03-15T04:00:00Z",
      range
    ),

    false
  );
});

// ==================================================
// PUBLICATION DISCOVERY TESTS
// ==================================================

test("Remote identifiers are preserved as strings", () => {
  assert.equal(
    getRemoteReference(
      "threads",
      {
        id: "12345678901234567890",
      }
    ),

    "12345678901234567890"
  );
});

test("Threads creation containers alone are not publications", () => {
  assert.equal(
    getRemoteReference(
      "threads",
      {
        creation_id: "123456",
      }
    ),

    null
  );
});

test("Bluesky requires an AT URI", () => {
  assert.equal(
    getRemoteReference(
      "bluesky",
      {
        uri: "invalid-reference",
      }
    ),

    null
  );
});

test("Account aliases resolve to canonical identifiers", () => {
  const filters =
    normalizeAnalyticsFilters({
      config,

      account:
        "garrett_dev_desk",
    });

  assert.equal(
    filters.account,

    "garretts_dev_desk"
  );
});

test("Unknown platform filters are rejected", () => {
  assert.throws(
    () => normalizeAnalyticsFilters({
      config,
      platform: "unknown",
    })
  );
});

test("A shared entry produces three platform observations", () => {
  const result = discover();

  assert.equal(
    result.publications.length,
    3
  );

  assert.equal(
    result.stats.included,
    3
  );
});

test("Platform filters select only requested publications", () => {
  const result = discover(
    [createPost()],

    {
      platform: "bluesky",
    }
  );

  assert.equal(
    result.publications.length,
    1
  );

  assert.equal(
    result.publications[0].platform,

    "bluesky"
  );
});

test("Account filters exclude other configured accounts", () => {
  const result = discover(
    [createPost()],

    {
      account: "edge_studio",
    }
  );

  assert.equal(
    result.publications.length,
    0
  );
});

test("Disabled publishing platforms remain eligible for analytics", () => {
  const clonedConfig =
    structuredClone(config);

  clonedConfig.scheduler.platforms
    .threads.enabled = false;

  const result = discover(
    [createPost()],

    {
      config: clonedConfig,
      platform: "threads",
    }
  );

  assert.equal(
    result.publications.length,
    1
  );
});

test("Queued and missed entries are excluded", () => {
  const item = createPost({
    platforms: {
      threads: {
        status: "queued",
      },

      bluesky: {
        status: "missed",
      },
    },
  });

  assert.equal(
    discover([item])
      .publications.length,

    0
  );
});

test("Confirmed segments of partial publications are included", () => {
  const item = createPost();

  item.platforms.threads.status =
    "partial";

  const result = discover(
    [item],

    {
      platform: "threads",
    }
  );

  assert.equal(
    result.publications.length,
    1
  );

  assert.equal(
    result.publications[0]
      .publicationStatus,

    "partial"
  );
});

test("Confirmed segments of uncertain publications are included", () => {
  const item = createPost();

  item.platforms.threads.status =
    "uncertain";

  assert.equal(
    discover(
      [item],
      { platform: "threads" }
    ).publications.length,

    1
  );
});

test("Actual publication date is used instead of the planned date", () => {
  const item = createPost({
    scheduled_at:
      "2026-12-31T09:15:00-05:00",
  });

  assert.equal(
    discover([item])
      .publications.length,

    3
  );
});

test("Publications outside the selected range are excluded", () => {
  const item = createPost();

  item.platforms.threads
    .published_posts[0]
    .posted_at =
      "2026-12-20T14:17:00Z";

  const result = discover(
    [item],
    { platform: "threads" }
  );

  assert.equal(
    result.publications.length,
    0
  );

  assert.equal(
    result.stats.outsideDateRange,
    1
  );
});

test("Platform-specific scheduling overrides are preserved", () => {
  const item = createPost();

  item.platforms.threads
    .scheduled_at =
      "2027-01-05T09:16:00-05:00";

  const result = discover(
    [item],
    { platform: "threads" }
  );

  assert.equal(
    result.publications[0]
      .scheduledAt,

    "2027-01-05T14:16:00.000Z"
  );
});

test("Platform-specific text overrides are preserved", () => {
  const item = createPost();

  item.platforms.threads.posts = [
    "Threads-specific text.",
  ];

  const result = discover(
    [item],
    { platform: "threads" }
  );

  assert.equal(
    result.publications[0].sourceText,

    "Threads-specific text."
  );
});

test("Exact historical segment text takes precedence", () => {
  const item = createPost();

  item.platforms.bluesky
    .published_posts[0].text =
      "Actual published segment.";

  const result = discover(
    [item],
    { platform: "bluesky" }
  );

  assert.equal(
    result.publications[0].postText,

    "Actual published segment."
  );

  assert.equal(
    result.publications[0].textSource,

    "publication_history"
  );
});

test("Automatically split text is not falsely reconstructed", () => {
  const result = discover(
    [createPost()],
    { platform: "bluesky" }
  );

  assert.equal(
    result.publications[0].postText,
    null
  );

  assert.equal(
    result.publications[0].textSource,

    "unavailable"
  );

  assert.ok(
    result.publications[0].sourceText
  );
});

test("Missing remote identifiers are reported", () => {
  const item = createPost();

  delete item.platforms.threads
    .published_posts[0].id;

  const result = discover(
    [item],
    { platform: "threads" }
  );

  assert.equal(
    result.stats.missingReference,
    1
  );

  assert.equal(
    result.publications.length,
    0
  );
});

test("Missing history on posted entries is reported", () => {
  const item = createPost();

  delete item.platforms.threads
    .published_posts;

  const result = discover(
    [item],
    { platform: "threads" }
  );

  assert.equal(
    result.stats.missingHistory,
    1
  );
});

test("Single-segment completion timestamps can be used as a labeled fallback", () => {
  const item = createPost();

  delete item.platforms.threads
    .published_posts[0].posted_at;

  const result = discover(
    [item],
    { platform: "threads" }
  );

  assert.equal(
    result.publications[0]
      .publishedAtSource,

    "platform_completion"
  );
});

test("Missing publication timestamps are not invented", () => {
  const item = createPost();

  delete item.platforms.threads
    .published_posts[0].posted_at;

  delete item.platforms.threads
    .posted_at;

  const result = discover(
    [item],
    { platform: "threads" }
  );

  assert.equal(
    result.stats.missingTimestamp,
    1
  );

  assert.equal(
    result.publications.length,
    0
  );
});

test("Duplicate remote publication references are excluded", () => {
  const first = createPost();

  const second = createPost({
    id: "analytics-example-002",
  });

  const result = discover(
    [first, second],

    {
      platform: "threads",
    }
  );

  assert.equal(
    result.publications.length,
    1
  );

  assert.equal(
    result.stats.duplicateReference,
    1
  );
});

test("Duplicate universal content IDs block analytics discovery", () => {
  assert.throws(
    () => discover([
      createPost(),
      createPost(),
    ])
  );
});

test("Connected reply segments are collected individually", () => {
  const item = createPost();

  item.platforms.bluesky
    .published_posts.push({
      index: 1,

      uri:
        "at://did:plc:example/" +
        "app.bsky.feed.post/example2",

      cid: "reply-cid",

      posted_at:
        "2027-01-05T14:19:10Z",
    });

  const result = discover(
    [item],
    { platform: "bluesky" }
  );

  assert.deepEqual(
    result.publications.map(
      (publication) =>
        publication.segmentIndex
    ),

    [0, 1]
  );
});

// ==================================================
// METRIC NORMALIZATION TESTS
// ==================================================

test("Unavailable metrics remain null", () => {
  assert.equal(
    normalizeMetric(undefined),
    null
  );

  assert.equal(
    normalizeMetric(null),
    null
  );
});

test("Confirmed zero metrics are preserved", () => {
  assert.equal(
    normalizeMetric(0),
    0
  );

  assert.equal(
    normalizeMetric("0"),
    0
  );
});

test("Numeric string metrics are supported", () => {
  assert.equal(
    normalizeMetric("42"),
    42
  );
});

test("Invalid metric values are rejected", () => {
  for (const value of [
    -1,
    1.5,
    NaN,
    Infinity,
    true,
    "",
    "unknown",
  ]) {
    assert.equal(
      normalizeMetric(value),
      null
    );
  }
});

test("Metrics normalization includes every supported field", () => {
  const metrics =
    normalizeMetrics({
      likes: 3,
    });

  assert.equal(
    metrics.likes,
    3
  );

  assert.equal(
    metrics.views,
    null
  );

  assert.equal(
    metrics.replies,
    null
  );
});

test("Core engagement uses likes replies and reposts", () => {
  const metrics =
    calculateEngagement({
      views: 1000,
      likes: 30,
      replies: 10,
      reposts: 5,
      quotes: 2,
      shares: 3,
    });

  assert.equal(
    metrics.total_interactions,
    45
  );

  assert.equal(
    metrics.engagement_rate_pct,
    4.5
  );
});

test("Unavailable views do not prevent core interaction totals", () => {
  const metrics =
    calculateEngagement({
      likes: 2,
      replies: 1,
      reposts: 0,
    });

  assert.equal(
    metrics.total_interactions,
    3
  );

  assert.equal(
    metrics.engagement_rate_pct,
    null
  );
});

test("Missing interaction components prevent misleading totals", () => {
  const metrics =
    calculateEngagement({
      views: 100,
      likes: 5,
    });

  assert.equal(
    metrics.total_interactions,
    null
  );

  assert.equal(
    metrics.engagement_rate_pct,
    null
  );
});

test("Zero views do not produce infinite engagement rates", () => {
  const metrics =
    calculateEngagement({
      views: 0,
      likes: 0,
      replies: 0,
      reposts: 0,
    });

  assert.equal(
    metrics.total_interactions,
    0
  );

  assert.equal(
    metrics.engagement_rate_pct,
    null
  );
});

// ==================================================
// CONTENT CHARACTERISTIC TESTS
// ==================================================

test("Text analysis identifies links and questions", () => {
  const result = analyzeText(
    "What do you think? https://example.com"
  );

  assert.equal(
    result.has_link,
    true
  );

  assert.equal(
    result.has_question,
    true
  );
});

test("URL query parameters are not treated as discussion questions", () => {
  const result = analyzeText(
    "Visit https://example.com?a=1"
  );

  assert.equal(
    result.has_question,
    false
  );
});

test("Hashtags are counted independently of URL fragments", () => {
  const result = analyzeText(
    "#PowerBI #DataAnalytics " +
    "https://example.com/#section"
  );

  assert.equal(
    result.hashtag_count,
    2
  );
});

test("Unicode graphemes are counted consistently", () => {
  const result =
    analyzeText("👨‍👩‍👧‍👦");

  assert.equal(
    result.character_count,
    1
  );
});

test("Unavailable text does not generate false characteristics", () => {
  const result = analyzeText(null);

  assert.equal(
    result.character_count,
    null
  );

  assert.equal(
    result.has_question,
    null
  );

  assert.equal(
    result.has_link,
    null
  );
});

test("Publication windows use the existing scheduler configuration", () => {
  const result =
    getLocalTimeInformation(
      "2027-01-05T14:17:00Z",

      config.scheduler.scheduler
    );

  assert.equal(
    result.window,
    "morning"
  );

  assert.equal(
    result.dayOfWeek,
    "Tuesday"
  );

  assert.equal(
    result.time,
    "09:17:00"
  );
});

test("Analytics rows calculate publication delay", () => {
  const row =
    buildAnalyticsRow({
      publication:
        getThreadsPublication(),

      config,

      collectedAt:
        NOW.toISOString(),
    });

  assert.equal(
    row.publication_delay_minutes,
    2
  );

  assert.ok(
    row.post_age_hours > 0
  );
});

test("API text and media values override queue estimates", () => {
  const row =
    buildAnalyticsRow({
      publication:
        getThreadsPublication(),

      config,

      collectedAt:
        NOW.toISOString(),

      observation: {
        metrics: {
          views: 100,
          likes: 5,
          replies: 2,
          reposts: 1,
        },

        postText:
          "Actual API text.",

        mediaCount: 2,

        postUrl:
          "https://example.com/post/1",

        status: "success",
      },
    });

  assert.equal(
    row.post_text,
    "Actual API text."
  );

  assert.equal(
    row.text_source,
    "platform_api"
  );

  assert.equal(
    row.media_count,
    2
  );

  assert.equal(
    row.engagement_rate_pct,
    8
  );
});

// ==================================================
// CSV TESTS
// ==================================================

test("CSV preserves zero separately from missing values", () => {
  assert.equal(
    encodeCsvField(0),
    "0"
  );

  assert.equal(
    encodeCsvField(null),
    ""
  );
});

test("CSV escapes quotation marks", () => {
  assert.equal(
    encodeCsvField(
      'He said "hello".'
    ),

    '"He said ""hello""."'
  );
});

test("CSV retains commas and multiline text", () => {
  assert.equal(
    encodeCsvField(
      "First, second.\n\nNext paragraph."
    ),

    '"First, second.\n\nNext paragraph."'
  );
});

test("CSV protects formula-like text", () => {
  assert.equal(
    protectSpreadsheetText(
      "=SUM(A1:A2)"
    ),

    "'=SUM(A1:A2)"
  );

  assert.equal(
    protectSpreadsheetText(
      "  +123"
    ),

    "'  +123"
  );
});

test("Negative numeric values remain numeric", () => {
  assert.equal(
    encodeCsvField(-2),
    "-2"
  );
});

test("CSV uses a consistent explicit column order", () => {
  const csv = toCsv(
    [
      {
        likes: 2,
        content_id: "example-001",
      },
    ],

    [
      "content_id",
      "likes",
      "views",
    ]
  );

  assert.equal(
    csv,

    '"content_id","likes","views"\r\n' +
    '"example-001",2,\r\n'
  );
});

test("Empty datasets still generate CSV headers", () => {
  assert.equal(
    toCsv(
      [],
      ["content_id", "views"]
    ),

    '"content_id","views"\r\n'
  );
});

test("Duplicate CSV columns are rejected", () => {
  assert.throws(
    () => toCsv(
      [],
      ["views", "views"]
    )
  );
});

// ==================================================
// CLI ARGUMENT TESTS
// ==================================================

test("Analytics CLI accepts date and platform filters", () => {
  const options =
    parseArguments([
      "--days=21",
      "--platform=threads",
      "--account=garretts_dev_desk",
      "--preview",
    ]);

  assert.equal(
    options.days,
    21
  );

  assert.equal(
    options.platform,
    "threads"
  );

  assert.equal(
    options.preview,
    true
  );
});

test("Analytics CLI rejects unsupported options", () => {
  assert.throws(
    () => parseArguments([
      "--unknown",
    ])
  );
});

test("Analytics CLI rejects duplicate options", () => {
  assert.throws(
    () => parseArguments([
      "--days=7",
      "--days=21",
    ])
  );
});

test("Analytics CLI accepts offline mode", () => {
  assert.equal(
    parseArguments([
      "--offline",
    ]).offline,

    true
  );
});

// ==================================================
// EXPORT INTEGRATION TESTS
// ==================================================

test("Offline exports contain publications without fabricated metrics", async () => {
  const snapshot =
    await createSnapshot();

  assert.equal(
    snapshot.rows.length,
    3
  );

  for (const row of snapshot.rows) {
    assert.equal(
      row.views,
      null
    );

    assert.equal(
      row.likes,
      null
    );

    assert.equal(
      row.collection_status,
      "not_collected"
    );
  }
});

test("Export rows follow the defined analytics schema", async () => {
  const snapshot =
    await createSnapshot();

  for (const row of snapshot.rows) {
    assert.deepEqual(
      Object.keys(row).sort(),

      [...CSV_COLUMNS].sort()
    );
  }
});

test("Analytics export does not modify source queue objects", async () => {
  const items = [createPost()];

  const original =
    structuredClone(items);

  await createSnapshot({
    queueLoader:
      createQueueLoader(items),
  });

  assert.deepEqual(
    items,
    original
  );
});

test("Unreadable queue files block an export", async () => {
  await assert.rejects(
    () => createSnapshot({
      queueLoader() {
        return {
          documents: [],

          errors: [
            {
              filePath:
                "posts/broken.json",

              message:
                "Invalid JSON.",
            },
          ],
        };
      },
    }),

    /queue file/
  );
});

test("Collection failures remain separate from zero engagement", async () => {
  const snapshot =
    await createSnapshot({
      // Exercise the live collection path with the injected mock.
      options: { offline: false },
      async observationCollector(
        publication
      ) {
        if (
          publication.platform ===
          "threads"
        ) {
          throw new Error(
            "Simulated API failure."
          );
        }

        return {
          metrics: {
            likes: 0,
            replies: 0,
            reposts: 0,
          },

          status: "success",
        };
      },
    });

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
    "error"
  );

  assert.equal(
    threads.likes,
    null
  );

  assert.equal(
    bluesky.likes,
    0
  );
});

test("Export filenames include date range and collection timestamp", () => {
  const filename =
    createExportFilename({
      range: RANGE,

      filters: {
        platform: "threads",
        account: "garretts_dev_desk",
      },

      collectedAt:
        NOW.toISOString(),

      uniqueId: "test-id",
    });

  assert.ok(
    filename.includes(
      "2027-01-04_to_2027-01-24"
    )
  );

  assert.ok(
    filename.includes(
      "2027-01-24T18-00-00-000Z"
    )
  );
});

test("CSV exports and JSON snapshots are written separately", async (t) => {
  const directory =
    fs.mkdtempSync(
      path.join(
        os.tmpdir(),
        "scheduler-analytics-"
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
    await createSnapshot();

  const files =
    writeAnalyticsExport(
      snapshot,

      {
        outputDirectory:
          directory,
      }
    );

  assert.ok(
    fs.existsSync(files.csvPath)
  );

  assert.ok(
    fs.existsSync(files.snapshotPath)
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
    saved.schema_version,
    1
  );

  const csv =
    fs.readFileSync(
      files.csvPath,
      "utf8"
    );

  assert.ok(
    csv.includes(
      '"content_id"'
    )
  );

  assert.ok(
    csv.includes(
      "12345678901234567890"
    )
  );
});

test("Repeated observations do not overwrite earlier exports", async (t) => {
  const directory =
    fs.mkdtempSync(
      path.join(
        os.tmpdir(),
        "scheduler-analytics-"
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
    await createSnapshot();

  const first =
    writeAnalyticsExport(
      snapshot,
      { outputDirectory: directory }
    );

  const second =
    writeAnalyticsExport(
      snapshot,
      { outputDirectory: directory }
    );

  assert.notEqual(
    first.csvPath,
    second.csvPath
  );

  assert.notEqual(
    first.snapshotPath,
    second.snapshotPath
  );

  assert.ok(
    fs.existsSync(first.csvPath)
  );

  assert.ok(
    fs.existsSync(second.csvPath)
  );
});

test("Analytics filters normalize theme and series metadata", () => {
  const filters =
    normalizeAnalyticsFilters({
      config,

      theme:
        " Practical_Workflows ",

      series:
        " EXAMPLE_CAMPAIGN ",
    });

  assert.equal(
    filters.theme,
    "practical_workflows"
  );

  assert.equal(
    filters.series,
    "example_campaign"
  );
});

test("Analytics rejects blank metadata filters", () => {
  assert.throws(
    () =>
      normalizeAnalyticsFilters({
        config,
        theme: " ",
      })
  );

  assert.throws(
    () =>
      normalizeAnalyticsFilters({
        config,
        series: "",
      })
  );
});

test("Theme filters select matching content", () => {
  const first =
    createPost();

  const second =
    createPost({
      id: "other-theme-post",

      theme:
        "unrelated_theme",
    });

  const result =
    discover(
      [first, second],

      {
        theme:
          "practical_workflows",
      }
    );

  assert.equal(
    result.publications.length,
    3
  );

  assert.equal(
    result.stats
      .excludedByMetadataFilter,
    1
  );
});

test("Series filters select matching content", () => {
  const first =
    createPost();

  const second =
    createPost({
      id: "other-series-post",

      series:
        "unrelated_series",
    });

  const result =
    discover(
      [first, second],

      {
        series:
          "example_campaign",
      }
    );

  assert.equal(
    result.publications.length,
    3
  );
});

test("Metadata filters ignore capitalization", () => {
  const result =
    discover(
      [createPost()],

      {
        theme:
          "PRACTICAL_WORKFLOWS",

        series:
          "EXAMPLE_CAMPAIGN",
      }
    );

  assert.equal(
    result.publications.length,
    3
  );
});

test("Theme and series filters use AND matching", () => {
  const result =
    discover(
      [createPost()],

      {
        theme:
          "practical_workflows",

        series:
          "unrelated_series",
      }
    );

  assert.equal(
    result.publications.length,
    0
  );
});

test("Metadata filters do not use partial matches", () => {
  const result =
    discover(
      [createPost()],

      {
        series: "example",
      }
    );

  assert.equal(
    result.publications.length,
    0
  );
});

test("Unfiltered exports include entries without campaign metadata", () => {
  const item =
    createPost({
      theme: null,
      series: null,
    });

  assert.equal(
    discover([item])
      .publications.length,
    3
  );

  assert.equal(
    discover(
      [item],

      {
        series: "example_campaign",
      }
    ).publications.length,

    0
  );
});

test("Analytics CLI accepts campaign and quiet options", () => {
  const options =
    parseArguments([
      "--days=21",

      "--theme=practical_workflows",

      "--series=example_campaign",

      "--quiet",
    ]);

  assert.equal(
    options.theme,
    "practical_workflows"
  );

  assert.equal(
    options.series,
    "example_campaign"
  );

  assert.equal(
    options.quiet,
    true
  );
});

test("Analytics CLI rejects empty campaign options", () => {
  assert.throws(
    () => parseArguments([
      "--series=",
    ])
  );

  assert.throws(
    () => parseArguments([
      "--theme",
    ])
  );
});

test("Filtered export filenames include campaign metadata", () => {
  const filename =
    createExportFilename({
      range: RANGE,

      filters: {
        platform: "all",

        account:
          "garretts_dev_desk",

        theme:
          "practical_workflows",

        series:
          "example_campaign",
      },

      collectedAt:
        NOW.toISOString(),

      uniqueId:
        "test-id",
    });

  assert.ok(
    filename.includes(
      "theme_practical_workflows"
    )
  );

  assert.ok(
    filename.includes(
      "series_example_campaign"
    )
  );
});

test("Exporter passes series filters into publication discovery", async () => {
  const snapshot =
    await createSnapshot({
      options: {
        series:
          "example_campaign",
      },
    });

  assert.equal(
    snapshot.rows.length,
    3
  );

  assert.equal(
    snapshot.filters.series,
    "example_campaign"
  );
});

test("Unmatched campaign filters produce empty exports", async () => {
  const snapshot =
    await createSnapshot({
      options: {
        series:
          "unrelated_campaign",
      },
    });

  assert.equal(
    snapshot.rows.length,
    0
  );

  assert.equal(
    snapshot.quality_report
      .overall.rows,
    0
  );
});

test("Progress callbacks report each completed observation", async () => {
  const progress = [];

  await createSnapshot({
    onProgress(event) {
      progress.push(event);
    },
  });

  assert.deepEqual(
    progress.map(
      (event) =>
        event.completed
    ),

    [1, 2, 3]
  );

  assert.ok(
    progress.every(
      (event) =>
        event.total === 3
    )
  );
});

test("Offline exports contain a quality report", async () => {
  const snapshot =
    await createSnapshot();

  assert.equal(
    snapshot.quality_report
      .overall.rows,
    3
  );

  assert.equal(
    snapshot.quality_report
      .overall.unique_content,
    1
  );

  assert.equal(
    snapshot.quality_report
      .overall.rows_with_core_interactions,
    0
  );

  assert.equal(
    snapshot.quality_report
      .overall.collection_status
      .not_collected,
    3
  );
});
