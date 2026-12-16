
import {
  parseScheduledAt,
  getPublishingWindow,
} from "../shared/scheduling.mjs";

import {
  graphemeCount,
} from "../shared/text.mjs";

import {
  getLocalDate,
} from "./date_range.mjs";

// ==================================================
// METRIC DEFINITIONS
// ==================================================

export const METRIC_FIELDS = Object.freeze([
  "views",
  "likes",
  "replies",
  "reposts",
  "quotes",
  "shares",
  "reach",
  "comments",
  "saves",
  "platform_total_interactions",
  "avg_watch_time_ms",
  "total_watch_time_ms",
]);

export const CORE_INTERACTION_FIELDS =
  Object.freeze([
    "likes",
    "replies",
    "reposts",
  ]);

export const CSV_COLUMNS = Object.freeze([
  "content_id",
  "platform_post_id",
  "platform_cid",
  "segment_index",

  "account",
  "platform",
  "publication_status",

  "theme",
  "series",

  "scheduled_at",
  "published_at",
  "published_at_source",
  "collected_at",

  "post_age_hours",
  "publication_delay_minutes",

  "scheduled_local_date",
  "published_local_date",
  "published_local_time",
  "day_of_week",

  "scheduled_window",
  "posting_window",

  "source_text",
  "post_text",
  "text_source",
  "post_url",

  "character_count",
  "word_count",

  "has_link",
  "has_media",
  "media_count",
  "media_count_source",
  "source_media_count",

  "has_question",
  "hashtag_count",

  "views",
  "likes",
  "replies",
  "reposts",
  "quotes",
  "shares",

  "total_interactions",
  "engagement_rate_pct",

  "collection_status",
  "collection_error",
  "media_format",
  "reach",
  "comments",
  "saves",
  "platform_total_interactions",
  "avg_watch_time_ms",
  "total_watch_time_ms",
  "engagement_rate_reach_pct",
]);

// ==================================================
// METRIC NORMALIZATION
// ==================================================

export function normalizeMetric(value) {
  // Preserve confirmed zero counts.
  // Do not convert null or undefined to zero.

  if (
    value === null ||
    value === undefined
  ) {
    return null;
  }

  if (
    typeof value === "string" &&
    /^\d+$/.test(value)
  ) {
    value = Number(value);
  }

  if (
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    return null;
  }

  return value;
}

function normalizeDuration(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER
    ? value : null;
}

export function normalizeMetrics(
  rawMetrics = {}
) {
  return Object.fromEntries(
    METRIC_FIELDS.map((field) => [
      field,

      field.endsWith("_ms")
        ? normalizeDuration(rawMetrics?.[field])
        : normalizeMetric(rawMetrics?.[field]),
    ])
  );
}

// ==================================================
// ENGAGEMENT CALCULATIONS
// ==================================================

function round(value, decimals = 2) {
  if (!Number.isFinite(value)) {
    return null;
  }

  const multiplier =
    10 ** decimals;

  return (
    Math.round(value * multiplier) /
    multiplier
  );
}

export function calculateEngagement(
  rawMetrics = {},
  platform = null
) {
  if (platform === "instagram") return deriveInstagramMetrics(rawMetrics);
  const metrics =
    normalizeMetrics(rawMetrics);

  const coreMetrics =
    CORE_INTERACTION_FIELDS.map(
      (field) => metrics[field]
    );

  // Only calculate the core interaction total
  // when all three component metrics are known.

  const totalInteractions =
    coreMetrics.every(
      (value) => value !== null
    )
      ? coreMetrics.reduce(
          (total, value) =>
            total + value,
          0
        )
      : null;

  const engagementRate =
    totalInteractions !== null &&
    metrics.views !== null &&
    metrics.views > 0
      ? round(
          (
            totalInteractions /
            metrics.views
          ) * 100,
          4
        )
      : null;

  return {
    ...metrics,

    total_interactions:
      totalInteractions,

    engagement_rate_pct:
      engagementRate,

    engagement_rate_reach_pct: null,
  };
}

// ==================================================
// TEXT CHARACTERISTICS
// ==================================================

export function analyzeText(text) {
  if (typeof text !== "string") {
    return {
      character_count: null,
      word_count: null,
      has_link: null,
      has_question: null,
      hashtag_count: null,
    };
  }

  const trimmed = text.trim();

  const urls =
    text.match(
      /https?:\/\/[^\s]+/giu
    ) ?? [];

  // Remove URLs before detecting questions
  // and hashtags so URL parameters do not
  // create false positive classifications.

  const nonUrlText =
    text.replace(
      /https?:\/\/[^\s]+/giu,
      ""
    );

  const hashtags =
    nonUrlText.match(
      /(?:^|[^\p{L}\p{N}_#])#[\p{L}\p{N}_]+/gu
    ) ?? [];

  return {
    character_count:
      graphemeCount(text),

    word_count:
      trimmed
        ? trimmed.split(/\s+/u).length
        : 0,

    has_link:
      urls.length > 0,

    has_question:
      /[?？]/u.test(nonUrlText),

    hashtag_count:
      hashtags.length,
  };
}

// ==================================================
// LOCAL TIME CHARACTERISTICS
// ==================================================

export function getLocalTimeInformation(
  timestamp,
  schedulerSettings
) {
  const date =
    parseScheduledAt(timestamp);

  const timeZone =
    schedulerSettings.timezone;

  const weekday =
    new Intl.DateTimeFormat(
      "en-US",
      {
        timeZone,
        weekday: "long",
      }
    ).format(date);

  const localTime =
    new Intl.DateTimeFormat(
      "en-GB",
      {
        timeZone,

        hour: "2-digit",

        minute: "2-digit",

        second: "2-digit",

        hourCycle: "h23",
      }
    ).format(date);

  const window =
    getPublishingWindow(
      schedulerSettings,
      date
    );

  return {
    date:
      getLocalDate(date, timeZone),

    time: localTime,

    dayOfWeek: weekday,

    window:
      window?.name ??
      "outside_window",
  };
}

// ==================================================
// PLATFORM ANALYTICS RESULT
// ==================================================

export function createEmptyObservation() {
  return {
    metrics: {},

    postText: null,

    postUrl: null,

    mediaCount: null,

    status:
      "not_collected",

    error: null,
  };
}

export function normalizeCollectionStatus(
  status
) {
  const valid = [
    "not_collected",
    "success",
    "partial",
    "unavailable",
    "error",
  ];

  return valid.includes(status)
    ? status
    : "error";
}

// ==================================================
// BUILD A COMPLETE ANALYTICS ROW
// ==================================================

export function normalizeCollectionError(
  error
) {
  if (!error) {
    return null;
  }

  const allowed = new Set([
    "rate_limited",
    "authentication_failed",
    "permission_denied",
    "publication_unavailable",
    "publication_identity_mismatch",
    "invalid_parameter",
    "request_timeout",
    "server_error",
    "request_failed",
    "account_verification_failed",
    "missing_metrics",
    "missing_metadata",
    "adapter_not_implemented",
    "credential_not_configured",
    "unsupported_auth_mode",
    "invalid_media_id",
    "media_not_found_or_inaccessible",
    "invalid_or_unsupported_request",
    "network_error",
    "collection_failed",
    "metrics_incomplete",
  ]);

  if (
    typeof error === "string" &&
    error.length <= 500
  ) {
    const categories =
      error.split(";");

    const valid =
      categories.every(
        (category) => {
          const base =
            category.replace(
              /^(metadata_|insights_|source_)/,
              ""
            );

          return allowed.has(base);
        }
      );

    if (valid) {
      return error;
    }
  }

  return "Platform analytics collection requires review.";
}

export function buildAnalyticsRow({
  publication,

  observation =
    createEmptyObservation(),

  config,

  collectedAt =
    new Date().toISOString(),
}) {
  const schedulerSettings =
    config.scheduler.scheduler;

  const publishedDate =
    parseScheduledAt(
      publication.publishedAt
    );

  const scheduledDate =
    parseScheduledAt(
      publication.scheduledAt
    );

  const collectionDate =
    parseScheduledAt(collectedAt);

  const scheduledLocal =
    getLocalTimeInformation(
      publication.scheduledAt,
      schedulerSettings
    );

  const publishedLocal =
    getLocalTimeInformation(
      publication.publishedAt,
      schedulerSettings
    );

  // Prefer the actual text returned by the
  // platform API once it becomes available.

  const hasRemoteText =
    typeof observation.postText ===
      "string";

  const postText =
    hasRemoteText
      ? observation.postText
      : publication.postText ?? null;

  const textSource =
    hasRemoteText
      ? "platform_api"
      : publication.textSource;

  const hasRemoteMediaCount =
    Number.isSafeInteger(
      observation.mediaCount
    ) &&
    observation.mediaCount >= 0;

  const mediaCount =
    hasRemoteMediaCount
      ? observation.mediaCount
      : publication.mediaCount ?? null;

  const ageHours =
    (
      collectionDate.getTime() -
      publishedDate.getTime()
    ) / 3_600_000;

  const delayMinutes =
    (
      publishedDate.getTime() -
      scheduledDate.getTime()
    ) / 60_000;

  const mediaFormat = publication.platform === "instagram"
    ? [observation.mediaFormat, publication.mediaFormat].find(value => ["image", "carousel", "reel"].includes(value)) ?? null
    : null;
  const rawMetrics = { ...observation.metrics };
  if (publication.platform === "instagram") {
    rawMetrics.replies = null;
    rawMetrics.quotes = null;
    if (mediaFormat !== "reel") {
      rawMetrics.avg_watch_time_ms = null;
      rawMetrics.total_watch_time_ms = null;
    }
  }

  return {
    content_id:
      publication.contentId,

    platform_post_id:
      publication.remoteReference,

    platform_cid:
      publication.cid ?? null,

    segment_index:
      publication.segmentIndex,

    account:
      publication.account,

    platform:
      publication.platform,

    publication_status:
      publication.publicationStatus,

    theme:
      publication.theme,

    series:
      publication.series,

    scheduled_at:
      publication.scheduledAt,

    published_at:
      publication.publishedAt,

    published_at_source:
      publication.publishedAtSource,

    collected_at:
      collectionDate.toISOString(),

    post_age_hours:
      ageHours >= 0
        ? round(ageHours)
        : null,

    publication_delay_minutes:
      round(delayMinutes),

    scheduled_local_date:
      scheduledLocal.date,

    published_local_date:
      publishedLocal.date,

    published_local_time:
      publishedLocal.time,

    day_of_week:
      publishedLocal.dayOfWeek,

    scheduled_window:
      scheduledLocal.window,

    posting_window:
      publishedLocal.window,

    source_text:
      publication.sourceText,

    post_text:
      postText,

    text_source:
      textSource,

    post_url:
      typeof observation.postUrl ===
        "string"
        ? observation.postUrl
        : null,

    ...analyzeText(postText),

    has_media:
      mediaCount === null
        ? null
        : mediaCount > 0,

    media_count:
      mediaCount,

    media_count_source:
      hasRemoteMediaCount
        ? "platform_api"
        : publication.mediaCountSource,

    source_media_count:
      publication.sourceMediaCount,

    ...calculateEngagement(rawMetrics, publication.platform),

    media_format: mediaFormat,

    collection_status:
      normalizeCollectionStatus(
        observation.status
      ),

    collection_error:
      normalizeCollectionError(
        observation.error
      ),
  };
}


export function deriveInstagramMetrics(rawMetrics = {}) {
  const metrics = normalizeMetrics(rawMetrics);
  function validCount(value) {
    return (
      Number.isSafeInteger(value) &&
      value >= 0
    );
  }

  function calculateRate(
    numerator,
    denominator
  ) {
    if (
      !validCount(numerator) ||
      !validCount(denominator) ||
      denominator === 0
    ) {
      return null;
    }

    return Number(
      (
        numerator /
        denominator *
        100
      ).toFixed(4)
    );
  }

  const components = [
    metrics.likes,

    metrics.comments,

    metrics.shares,

    metrics.saves,
  ];

  let interactions = null;

  if (components.every(validCount)) {
    const total =
      components.reduce(
        (sum, value) =>
          sum + value,
        0
      );

    if (Number.isSafeInteger(total)) {
      interactions = total;
    }
  }

  return {
    ...metrics,

    total_interactions:
      interactions,

    engagement_rate_pct:
      calculateRate(
        interactions,
        metrics.views
      ),

    engagement_rate_reach_pct:
      calculateRate(
        interactions,
        metrics.reach
      ),
  };
}
