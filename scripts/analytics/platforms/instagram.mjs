import { deriveInstagramMetrics } from "../metrics.mjs";

import {
  getInstagramCredentials,
  verifyInstagramAccount,
  requestInstagramGraph,
  normalizeInstagramId,
} from "../../shared/instagram-api.mjs";


// ==================================================
// METRIC DEFINITIONS
// ==================================================

export const INSTAGRAM_CORE_METRICS =
  Object.freeze([
    "views",
    "reach",
    "likes",
    "comments",
    "shares",
    "saved",
    "reposts",
    "total_interactions",
  ]);

export const INSTAGRAM_REEL_METRICS =
  Object.freeze([
    "ig_reels_avg_watch_time",
    "ig_reels_video_view_total_time",
  ]);

export const INSTAGRAM_METRIC_MAP =
  Object.freeze({
    views: "views",

    reach: "reach",

    likes: "likes",

    comments: "comments",

    shares: "shares",

    saved: "saves",

    reposts: "reposts",

    total_interactions:
      "platform_total_interactions",

    ig_reels_avg_watch_time:
      "avg_watch_time_ms",

    ig_reels_video_view_total_time:
      "total_watch_time_ms",
  });

// ==================================================
// METRIC NORMALIZATION
// ==================================================

export function normalizeInstagramMetric(value) {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > Number.MAX_SAFE_INTEGER
  ) {
    return null;
  }

  return value;
}

export function createEmptyInstagramMetrics() {
  return deriveInstagramMetrics(Object.fromEntries(
    Object.values(INSTAGRAM_METRIC_MAP).map((name) => [name, null])
  ));
}

function normalizeInsightValue(value, metric) {
  const number = normalizeInstagramMetric(value);
  return number !== null && (INSTAGRAM_REEL_METRICS.includes(metric) || Number.isSafeInteger(number))
    ? number : null;
}

export function extractInstagramInsight(
  response,

  metric
) {
  if (!Array.isArray(response?.data)) {
    throw new Error(
      "Invalid Instagram Insights response."
    );
  }

  const matches =
    response.data.filter(
      (item) =>
        item.name === metric
    );

  if (matches.length === 0) {
    return null;
  }

  if (matches.length !== 1) {
    throw new Error(
      "Ambiguous Instagram metric response."
    );
  }

  const entry = matches[0];

  // Only accept lifetime observations.
  // Do not accidentally combine daily
  // or other period-specific values.

  if (
    entry.period &&
    entry.period !== "lifetime"
  ) {
    return null;
  }

  // Some Insights response formats expose
  // a scalar total_value object.

  if (
    entry.total_value &&
    Object.hasOwn(
      entry.total_value,
      "value"
    )
  ) {
    return normalizeInsightValue(entry.total_value.value, metric);
  }

  // Conventional media Insights response.

  if (
    Array.isArray(entry.values) &&
    entry.values.length === 1
  ) {
    return normalizeInsightValue(entry.values[0]?.value, metric);
  }

  // Do not sum multiple observations
  // or interpret missing data as zero.

  return null;
}

// ==================================================
// MEDIA FORMAT
// ==================================================

// Unified Login does not guarantee media_product_type. Use the actual
// media_type, and corroborate VIDEO as a Reel using available API evidence
// or the scheduler's explicitly recorded format. Never classify arbitrary
// videos as Reels merely because media_type is VIDEO.
export function classifyInstagramMedia(media, expectedFormat = null) {
  const product = media?.media_product_type;
  if (["STORY", "AD"].includes(product)) return null;
  let format = null;
  if (media?.media_type === "IMAGE") format = "image";
  if (media?.media_type === "CAROUSEL_ALBUM") format = "carousel";
  if (media?.media_type === "VIDEO") {
    let reelPermalink = false;
    try {
      const url = new URL(media.permalink);
      reelPermalink = url.protocol === "https:" &&
        ["www.instagram.com", "instagram.com"].includes(url.hostname) &&
        !url.username && !url.password && !url.port && /^\/reels?\//.test(url.pathname);
    } catch { /* Permalink not available. */ }
    // If the API explicitly identifies a non-Reel surface, do not override it.
    if (product === "REELS" || (!product && (
      typeof media.is_shared_to_feed === "boolean" || reelPermalink || expectedFormat === "reel"
    ))) format = "reel";
  }
  return expectedFormat && expectedFormat !== format ? null : format;
}

export function getInstagramMetricsForFormat(
  format
) {
  if (
    ![
      "image",
      "carousel",
      "reel",
    ].includes(format)
  ) {
    throw new Error(
      "Unsupported Instagram media format."
    );
  }

  return format === "reel"
    ? [
        ...INSTAGRAM_CORE_METRICS,
        ...INSTAGRAM_REEL_METRICS,
      ]
    : [
        ...INSTAGRAM_CORE_METRICS,
      ];
}

// ==================================================
// DERIVED METRICS
// ==================================================

// ==================================================
// ERROR CLASSIFICATION
// ==================================================

export function classifyInstagramAnalyticsError(
  error
) {
  const status =
    error?.status;

  const code =
    Number(error?.apiCode);

  if (
    status === 401 ||
    [102, 190].includes(code)
  ) {
    return "authentication_failed";
  }

  if (
    status === 429 ||
    [4, 17, 32, 613, 80002]
      .includes(code)
  ) {
    return "rate_limited";
  }

  if (
    status === 403 ||
    [10, 200].includes(code)
  ) {
    return "permission_denied";
  }

  if (status === 404) {
    return "media_not_found_or_inaccessible";
  }

  if (
    status === 400 &&
    code === 100
  ) {
    return "invalid_or_unsupported_request";
  }

  if (
    error?.kind === "timeout" ||
    error?.name === "TimeoutError"
  ) {
    return "request_timeout";
  }

  if (
    error?.kind === "network" ||
    error?.kind === "network_error"
  ) {
    return "network_error";
  }

  if (
    Number.isInteger(status) &&
    status >= 500
  ) {
    return "server_error";
  }

  return "collection_failed";
}

const STOP_ACCOUNT_REASONS =
  new Set([
    "authentication_failed",
    "permission_denied",
    "rate_limited",
  ]);

const STOP_OBSERVATION_REASONS =
  new Set([
    "request_timeout",
    "network_error",
    "server_error",
    "media_not_found_or_inaccessible",
    "collection_failed",
  ]);

// ==================================================
// MEDIA METADATA
// ==================================================

function normalizeMediaMetadata(
  media,

  expectedMediaId,

  credentials,
  expectedFormat = null
) {
  const mediaId =
    normalizeInstagramId(
      media?.id
    );

  if (
    mediaId !==
    expectedMediaId
  ) {
    throw new Error(
      "Instagram media ID mismatch."
    );
  }

  // Prefer the owner ID when provided.
  // Username also provides an independent
  // account identity check.

  const ownerId =
    media.owner?.id ?? null;

  const username =
    typeof media.username === "string"
      ? media.username
          .replace(/^@/, "")
          .toLowerCase()
      : null;

  if (
    ownerId &&
    ownerId !== credentials.userId
  ) {
    throw new Error(
      "Instagram media owner mismatch."
    );
  }

  if (
    username &&
    username !==
      credentials.username.toLowerCase()
  ) {
    throw new Error(
      "Instagram media username mismatch."
    );
  }

  if (!ownerId && !username) {
    throw new Error(
      "Instagram media ownership could not be verified."
    );
  }

  const format =
    classifyInstagramMedia(media, expectedFormat);

  if (!format) {
    throw new Error(
      "Unsupported or unverified Instagram publication type."
    );
  }

  let permalink = null;

  if (
    typeof media.permalink === "string"
  ) {
    try {
      const url =
        new URL(media.permalink);

      if (
        url.protocol === "https:" &&
        [
          "www.instagram.com",
          "instagram.com",
        ].includes(url.hostname) &&
        !url.username &&
        !url.password &&
        !url.port
      ) {
        permalink =
          url.origin +
          url.pathname;
      }

    } catch {
      // Leave malformed URLs unavailable.
    }
  }

  const timestamp =
    Date.parse(
      media.timestamp ?? ""
    );

  return {
    mediaId,

    format,

    // An absent caption is not the same
    // as a confirmed empty caption.

    text:
      typeof media.caption === "string"
        ? media.caption
        : null,

    permalink,

    publishedAt:
      Number.isFinite(timestamp)
        ? new Date(timestamp)
            .toISOString()
        : null,

    mediaCount:
      format === "carousel" ? null : 1,

    publicCounts: {
      likes: Number.isSafeInteger(media.like_count) && media.like_count >= 0 ? media.like_count : null,
      comments: Number.isSafeInteger(media.comments_count) && media.comments_count >= 0 ? media.comments_count : null,
    },
  };
}

// ==================================================
// ADAPTER FACTORY
// ==================================================

export function createInstagramAnalyticsAdapter({
  env = process.env,

  fetchImpl = globalThis.fetch,
} = {}) {
  const verifiedAccounts =
    new Map();

  const blockedAccounts =
    new Map();

  // Once Meta rate-limits this adapter,
  // stop further requests for this export.

  let platformBlock = null;

  function emptyResult(
    reason,

    status = "error",
    diagnostic = null
  ) {
    return {
      metrics:
        createEmptyInstagramMetrics(),

      mediaFormat: null,

      actualText: null,

      postUrl: null,

      publishedAt: null,

      mediaCount: null,

      status,

      error: reason,

      metricIssues: {},

      diagnostic,
    };
  }

  // ==================================================
  // COLLECT ONE PUBLISHED MEDIA OBJECT
  // ==================================================

  async function collectMedia({
    accountId,

    mediaId,

    expectedFormat = null,
  }) {
    if (platformBlock) {
      return emptyResult(
        platformBlock,

        "unavailable"
      );
    }

    if (
      blockedAccounts.has(accountId)
    ) {
      return emptyResult(
        blockedAccounts.get(accountId),

        "unavailable"
      );
    }

    let credentials;

    // Require an explicitly configured analytics credential even when
    // the underlying shared resolver offers a publishing-token fallback.
    const analyticsTokenName = {
      garretts_dev_desk: "INSTAGRAM_GDD_ANALYTICS_ACCESS_TOKEN",
      edge_studio: "INSTAGRAM_EDGE_ANALYTICS_ACCESS_TOKEN",
    }[accountId];
    if (analyticsTokenName && !env[analyticsTokenName]?.trim()) {
      return emptyResult("credential_not_configured");
    }

    try {
      credentials =
        getInstagramCredentials(
          accountId,

          {
            purpose: "analytics",
            env,
          }
        );

    } catch {
      return emptyResult(
        "credential_not_configured"
      );
    }

    if (
      credentials.authMode !==
      "unified_login"
    ) {
      return emptyResult(
        "unsupported_auth_mode"
      );
    }

    try {
      normalizeInstagramId(mediaId);

    } catch {
      return emptyResult(
        "invalid_media_id"
      );
    }

    function failureDiagnostic(stage, error) {
      return {
        stage,
        httpStatus: Number.isInteger(error?.status) ? error.status : null,
        apiCode: Number.isInteger(error?.apiCode) ? error.apiCode : null,
      };
    }

    function registerFailure(reason) {
      if (reason === "rate_limited") {
        platformBlock = reason;

      } else if (
        STOP_ACCOUNT_REASONS.has(reason)
      ) {
        blockedAccounts.set(
          accountId,
          reason
        );
      }
    }

    const graph = (
      endpoint,
      params = {}
    ) =>
      requestInstagramGraph({
        endpoint,

        params,

        accessToken:
          credentials.accessToken,

        apiVersion:
          credentials.apiVersion,

        authMode:
          credentials.authMode,

        fetchImpl,
      });

    // --------------------------------------
    // Authenticate and verify account
    // --------------------------------------

    try {
      if (
        !verifiedAccounts.has(accountId)
      ) {
        const identity =
          await verifyInstagramAccount({
            accessToken:
              credentials.accessToken,

            apiVersion:
              credentials.apiVersion,

            authMode:
              credentials.authMode,

            expectedUserId:
              credentials.userId,

            expectedUsername:
              credentials.username,

            fetchImpl,
          });

        verifiedAccounts.set(
          accountId,
          identity
        );
      }

    } catch (error) {
      const reason =
        classifyInstagramAnalyticsError(
          error
        );

      registerFailure(reason);

      // A failed identity check must
      // not permit collection for this
      // account during this export.

      blockedAccounts.set(
        accountId,
        reason
      );

      return emptyResult(reason, "error", failureDiagnostic("account_verification", error));
    }

    // --------------------------------------
    // Retrieve media metadata
    // --------------------------------------

    let metadata;

    try {
      // Meta's IG Media reference marks caption and media_product_type
      // as Facebook Login-only. Unified Login must not request them in
      // a mandatory metadata query. See docs/instagram-analytics.md.
      const fields = ["id", "media_type", "permalink", "timestamp", "username", "like_count", "comments_count"];
      const fieldProfiles = [
        [...fields, "owner"],
        fields,
        ["id", "media_type", "username", "owner"],
        ["id", "media_type", "username"],
        ["id", "media_type", "owner"],
      ];
      let media;
      for (const [index, profile] of fieldProfiles.entries()) {
        try {
          media = await graph(mediaId, { fields: profile.join(",") });
          break;
        } catch (error) {
          // Only fall back for invalid parameters; never retry authentication,
          // permission, rate-limit or network failures with reduced fields.
          if (classifyInstagramAnalyticsError(error) !== "invalid_or_unsupported_request" ||
              index === fieldProfiles.length - 1) throw error;
        }
      }

      // An unlabelled VIDEO from a manually inspected post may be a Reel.
      // Probe the documented Reel-only field only if necessary; queue-linked
      // Reels already have the explicit expected format available.
      if (media?.media_type === "VIDEO" && !classifyInstagramMedia(media, expectedFormat) &&
          !expectedFormat && !media.media_product_type) {
        try {
          const extra = await graph(mediaId, { fields: "id,is_shared_to_feed" });
          if (extra.id === mediaId && typeof extra.is_shared_to_feed === "boolean") {
            media = { ...media, is_shared_to_feed: extra.is_shared_to_feed };
          }
        } catch (error) {
          if (classifyInstagramAnalyticsError(error) !== "invalid_or_unsupported_request") throw error;
        }
      }

      metadata =
        normalizeMediaMetadata(
          media,
          mediaId,
          credentials,
          expectedFormat
        );

    } catch (error) {
      const reason =
        classifyInstagramAnalyticsError(
          error
        );

      registerFailure(reason);

      return emptyResult(reason, "error", failureDiagnostic("media_metadata", error));
    }

    // --------------------------------------
    // Retrieve applicable metrics
    // --------------------------------------

    const metrics =
      createEmptyInstagramMetrics();

    const metricIssues = {};
    let diagnostic = null;

    const requested =
      getInstagramMetricsForFormat(
        metadata.format
      );

    for (
      let index = 0;
      index < requested.length;
      index += 1
    ) {
      const metric =
        requested[index];

      const field =
        INSTAGRAM_METRIC_MAP[
          metric
        ];

      try {
        const response =
          await graph(
            `${mediaId}/insights`,

            {
              metric,
            }
          );

        metrics[field] =
          extractInstagramInsight(
            response,
            metric
          );

        if (metrics[field] === null) {
          metricIssues[field] =
            "metric_unavailable";
        }

      } catch (error) {
        const reason =
          classifyInstagramAnalyticsError(
            error
          );

        metricIssues[field] =
          reason;

        if (!diagnostic || STOP_ACCOUNT_REASONS.has(reason) || STOP_OBSERVATION_REASONS.has(reason)) {
          diagnostic = { ...failureDiagnostic("insights", error), metric: field };
        }
        registerFailure(reason);

        if (
          STOP_ACCOUNT_REASONS.has(reason) ||
          STOP_OBSERVATION_REASONS.has(reason)
        ) {
          for (
            const remainingMetric
            of requested.slice(index + 1)
          ) {
            const remainingField =
              INSTAGRAM_METRIC_MAP[
                remainingMetric
              ];

            metricIssues[
              remainingField
            ] =
              "not_collected_after_failure";
          }

          break;
        }
      }
    }

    // --------------------------------------
    // Derive comparable interaction totals
    // --------------------------------------

    // Use media-object counters only when Insights does not expose those
    // counters. Never replace a confirmed zero or mask a transport/auth failure.
    for (const field of ["likes", "comments"]) {
      if (metrics[field] === null && metadata.publicCounts[field] !== null &&
          ["metric_unavailable", "invalid_or_unsupported_request"].includes(metricIssues[field])) {
        metrics[field] = metadata.publicCounts[field];
        delete metricIssues[field];
      }
    }
    const derivedMetrics = deriveInstagramMetrics(metrics);

    // --------------------------------------
    // Observation quality
    // --------------------------------------

    const availableCount =
      requested.filter(
        (metric) =>
          metrics[
            INSTAGRAM_METRIC_MAP[metric]
          ] !== null
      ).length;

    const requiredFields = [
      "views",
      "reach",
      "likes",
      "comments",
      "shares",
      "saves",
    ];

    const missingCore =
      requiredFields.some(
        (field) =>
          metrics[field] === null
      );

    let status;

    if (availableCount === 0) {
      status = "unavailable";

    } else if (
      missingCore ||
      Object.values(metricIssues).some(
        (reason) =>
          STOP_ACCOUNT_REASONS.has(reason) ||
          STOP_OBSERVATION_REASONS.has(reason)
      )
    ) {
      status = "partial";

    } else {
      status = "success";
    }

    const issueReasons =
      Object.values(metricIssues);

    const primaryError =
      issueReasons.find(
        (reason) =>
          STOP_ACCOUNT_REASONS.has(reason) ||
          STOP_OBSERVATION_REASONS.has(reason)
      ) ??
      (
        status === "partial" ||
        status === "unavailable"
          ? "metrics_incomplete"
          : null
      );

    return {
      metrics:
        derivedMetrics,

      mediaFormat:
        metadata.format,

      actualText:
        metadata.text,

      postUrl:
        metadata.permalink,

      publishedAt:
        metadata.publishedAt,

      mediaCount:
        metadata.mediaCount,

      status,

      error:
        primaryError,

      metricIssues,
      diagnostic: primaryError ? diagnostic : null,
    };
  }

  async function collect(publication, context = {}) {
    if (context.options?.offline || context.options?.preview) {
      return emptyResult(null, "not_collected");
    }
    const result = await collectMedia({
      accountId: publication.account,
      mediaId: publication.remoteReference,
      expectedFormat: publication.mediaFormat ?? null,
    });
    return {
      ...result,
      // Common observation metadata aliases. The exporter preserves provenance.
      postText: result.actualText,
      textSource: result.actualText !== null ? "platform_api" : null,
      mediaCountSource: result.mediaCount !== null ? "platform_api" : null,
    };
  }

  return { collectMedia, collect };
}
