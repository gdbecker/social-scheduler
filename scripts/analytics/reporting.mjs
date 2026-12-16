
import {
  METRIC_FIELDS,
} from "./metrics.mjs";


// ==================================================
// PLATFORM METRIC EXPECTATIONS
// ==================================================

export const EXPECTED_PLATFORM_METRICS =
  Object.freeze({
    threads: Object.freeze([
      "views",
      "likes",
      "replies",
      "reposts",
      "quotes",
      "shares",
    ]),

    bluesky: Object.freeze([
      "likes",
      "replies",
      "reposts",
      "quotes",
    ]),

    mastodon: Object.freeze([
      "likes",
      "replies",
      "reposts",
    ]),

    instagram: Object.freeze([
      "views",
      "reach",
      "likes",
      "comments",
      "shares",
      "saves",
    ]),
  });

export const REPORTING_FIELDS = Object.freeze([...new Set([
  ...METRIC_FIELDS,
  "total_interactions",
  "engagement_rate_pct",
  "engagement_rate_reach_pct",
])]);

// ==================================================
// REPORTING UTILITIES
// ==================================================

function isKnownMetric(value) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0
  );
}

function percentage(
  numerator,
  denominator
) {
  if (denominator === 0) {
    return null;
  }

  return Math.round(
    numerator /
      denominator *
      10000
  ) / 100;
}

// ==================================================
// METRIC COMPLETENESS
// ==================================================

export function summarizeMetricCompleteness(
  rows
) {
  const completeness = {};

  for (const field of REPORTING_FIELDS) {
    const available =
      rows.filter(
        (row) =>
          isKnownMetric(row[field])
      ).length;

    completeness[field] = {
      available,

      missing:
        rows.length - available,

      total:
        rows.length,

      coverage_pct:
        percentage(
          available,
          rows.length
        ),
    };
  }

  return completeness;
}

// ==================================================
// EXPECTED METRIC COVERAGE
// ==================================================

export function summarizeExpectedCoverage(
  rows
) {
  let expectedValues = 0;

  let availableValues = 0;

  for (const row of rows) {
    const expected =
      EXPECTED_PLATFORM_METRICS[
        row.platform
      ] ?? [];

    for (const field of expected) {
      expectedValues += 1;

      if (isKnownMetric(row[field])) {
        availableValues += 1;
      }
    }
  }

  return {
    expected_values:
      expectedValues,

    available_values:
      availableValues,

    missing_values:
      expectedValues -
      availableValues,

    coverage_pct:
      percentage(
        availableValues,
        expectedValues
      ),
  };
}

// ==================================================
// SUMMARIZE COLLECTION STATUS
// ==================================================

export function summarizeCollectionStatus(
  rows
) {
  const counts = {
    not_collected: 0,
    success: 0,
    partial: 0,
    unavailable: 0,
    error: 0,
  };

  for (const row of rows) {
    const status =
      row.collection_status;

    if (Object.hasOwn(counts, status)) {
      counts[status] += 1;
    } else {
      counts.error += 1;
    }
  }

  return counts;
}

// ==================================================
// CONTENT AND SEGMENT COUNTS
// ==================================================

function countUniqueContent(rows) {
  return new Set(
    rows.map(
      (row) =>
        JSON.stringify([
          row.account,
          row.content_id,
        ])
    )
  ).size;
}

// ==================================================
// PLATFORM SUMMARY
// ==================================================

export function summarizePlatform(
  rows
) {
  const rowsWithCoreInteractions =
    rows.filter(
      (row) =>
        isKnownMetric(
          row.total_interactions
        )
    );

  const rowsWithViews =
    rows.filter(
      (row) =>
        isKnownMetric(row.views)
    );

  const rowsWithRates =
    rows.filter(
      (row) =>
        isKnownMetric(
          row.engagement_rate_pct
        )
    );

  const rowsWithActualText =
    rows.filter(
      (row) =>
        typeof row.post_text ===
          "string" &&
        [
          "platform_api",
          "publication_history",
        ].includes(row.text_source)
    );

  const rowsWithRemoteText =
    rows.filter(
      (row) =>
        typeof row.post_text ===
          "string" &&
        row.text_source ===
          "platform_api"
    );

  return {
    rows:
      rows.length,

    unique_content:
      countUniqueContent(rows),

    root_segments:
      rows.filter(
        (row) =>
          row.segment_index === 0
      ).length,

    additional_segments:
      rows.filter(
        (row) =>
          row.segment_index > 0
      ).length,

    rows_with_core_interactions:
      rowsWithCoreInteractions.length,

    rows_with_views:
      rowsWithViews.length,

    rows_with_engagement_rate:
      rowsWithRates.length,

    rows_with_confirmed_text:
      rowsWithActualText.length,

    rows_with_remote_text:
      rowsWithRemoteText.length,

    collection_status:
      summarizeCollectionStatus(rows),

    expected_metric_coverage:
      summarizeExpectedCoverage(rows),

    metric_completeness:
      summarizeMetricCompleteness(rows),
  };
}

// ==================================================
// COMPLETE EXPORT QUALITY REPORT
// ==================================================

export function buildQualityReport(rows) {
  if (!Array.isArray(rows)) {
    throw new Error(
      "Analytics quality report requires an array."
    );
  }

  const platformGroups =
    new Map();

  const accountGroups =
    new Map();

  for (const row of rows) {
    if (
      !platformGroups.has(row.platform)
    ) {
      platformGroups.set(
        row.platform,
        []
      );
    }

    platformGroups
      .get(row.platform)
      .push(row);

    if (
      !accountGroups.has(row.account)
    ) {
      accountGroups.set(
        row.account,
        []
      );
    }

    accountGroups
      .get(row.account)
      .push(row);
  }

  const byPlatform =
    Object.fromEntries(
      [...platformGroups.entries()]
        .map(
          ([platform, platformRows]) => [
            platform,

            summarizePlatform(
              platformRows
            ),
          ]
        )
    );

  const byAccount =
    Object.fromEntries(
      [...accountGroups.entries()]
        .map(
          ([account, accountRows]) => [
            account,

            summarizePlatform(
              accountRows
            ),
          ]
        )
    );

  return {
    overall:
      summarizePlatform(rows),

    by_platform:
      byPlatform,

    by_account:
      byAccount,
  };
}

// ==================================================
// PROGRESS REPORTER
// ==================================================

export function createProgressReporter({
  logger = console,

  interval = 10,
} = {}) {
  if (
    !Number.isSafeInteger(interval) ||
    interval < 1
  ) {
    throw new Error(
      "Progress interval must be a positive integer."
    );
  }

  return function reportProgress({
    completed,

    total,

    platform,

    status,
  }) {
    if (
      total === 0 ||
      completed < 1
    ) {
      return;
    }

    const shouldReport =
      completed === 1 ||
      completed === total ||
      completed % interval === 0;

    if (!shouldReport) {
      return;
    }

    const percent =
      percentage(
        completed,
        total
      );

    logger.log(
      `[Analytics] ${completed}/${total}` +
      ` (${percent}%)` +
      ` | ${platform}` +
      ` | ${status}`
    );
  };
}

// ==================================================
// TERMINAL QUALITY SUMMARY
// ==================================================

export function printQualityReport(
  report,

  logger = console
) {
  logger.log("");
  logger.log("Analytics data quality");
  logger.log("==============================");

  const overall = report.overall;

  logger.table({
    publicationRows:
      overall.rows,

    uniqueContentEntries:
      overall.unique_content,

    rootSegments:
      overall.root_segments,

    additionalSegments:
      overall.additional_segments,

    rowsWithInteractions:
      overall.rows_with_core_interactions,

    rowsWithViews:
      overall.rows_with_views,

    rowsWithEngagementRate:
      overall.rows_with_engagement_rate,

    rowsWithConfirmedText:
      overall.rows_with_confirmed_text,
  });

  logger.log("");
  logger.log("Completeness by platform:");

  const platformSummary =
    Object.entries(
      report.by_platform
    ).map(
      ([platform, summary]) => ({
        platform,

        rows:
          summary.rows,

        success:
          summary.collection_status
            .success,

        partial:
          summary.collection_status
            .partial,

        unavailable:
          summary.collection_status
            .unavailable,

        error:
          summary.collection_status
            .error,

        not_collected:
          summary.collection_status
            .not_collected,

        interaction_rows:
          summary.rows_with_core_interactions,

        view_rows:
          summary.rows_with_views,

        expected_metric_coverage:
          summary.expected_metric_coverage
            .coverage_pct === null
              ? "N/A"
              : (
                  summary
                    .expected_metric_coverage
                    .coverage_pct + "%"
                ),
      })
    );

  logger.table(platformSummary);

  logger.log("");
  logger.log(
    "Unavailable metrics are not counted as zero."
  );
}
