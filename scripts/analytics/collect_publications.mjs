
import {
  SUPPORTED_PLATFORMS,
  isPlainObject,
} from "../shared/config.mjs";

import {
  resolveAccount,
} from "../shared/accounts.mjs";

import {
  parseScheduledAt,
} from "../shared/scheduling.mjs";

import {
  validateUniversalPost,
  validateUniquePostIds,
  resolvePlatformPost,
} from "../shared/validation.mjs";

import {
  isWithinDateRange,
} from "./date_range.mjs";

// ==================================================
// PUBLICATION REFERENCE UTILITIES
// ==================================================

function nonemptyString(value) {
  return (
    typeof value === "string" &&
    value.trim()
  )
    ? value.trim()
    : null;
}

function normalizeTimestamp(value) {
  try {
    return parseScheduledAt(
      value
    ).toISOString();

  } catch {
    return null;
  }
}

export function getRemoteReference(
  platform,
  record
) {
  if (!isPlainObject(record)) {
    return null;
  }

  switch (platform) {
    case "threads":
      return nonemptyString(
        record.id ??
        record.threads_post_id
      );

    case "bluesky": {
      const uri = nonemptyString(
        record.uri
      );

      return uri?.startsWith("at://")
        ? uri
        : null;
    }

    case "mastodon":
      return nonemptyString(
        record.id ??
        record.mastodon_post_id
      );

    case "instagram": {
      const id = nonemptyString(record.id ?? record.instagram_post_id);
      return id && /^\d+$/.test(id) ? id : null;
    }

    default:
      return null;
  }
}

// ==================================================
// PUBLICATION TIMESTAMP
// ==================================================

function resolvePublicationTimestamp(
  record,
  state,
  records
) {
  const exact = normalizeTimestamp(
    record.posted_at
  );

  if (exact) {
    return {
      timestamp: exact,
      source: "segment_history",
    };
  }

  // A platform-level completion timestamp is
  // a reasonable fallback for a single known
  // publication, but not for individual replies.

  if (
    records.length === 1 &&
    (record.index ?? 0) === 0 &&
    state.status === "posted"
  ) {
    const fallback = normalizeTimestamp(
      state.posted_at
    );

    if (fallback) {
      return {
        timestamp: fallback,
        source: "platform_completion",
      };
    }
  }

  return null;
}

// ==================================================
// CONTENT TEXT PROVENANCE
// ==================================================

function getTextInformation(
  post,
  record,
  segmentIndex
) {
  const sourceSegments = Array.isArray(
    post.posts
  )
    ? post.posts
    : [];

  const sourceText =
    sourceSegments.join("\n\n");

  // Some historical records preserve the
  // exact text sent to the remote platform.

  if (typeof record.text === "string") {
    return {
      sourceText,
      postText: record.text,
      textSource: "publication_history",
    };
  }

  // Without a remote API response, we cannot
  // reliably reconstruct automatically split
  // Bluesky and Mastodon segments.

  if (post.platform === "instagram" && segmentIndex === 0) {
    return {
      sourceText,
      postText: sourceText,
      textSource: "queue_estimate",
    };
  }

  if (
    post.platform === "threads" &&
    typeof sourceSegments[segmentIndex] ===
      "string"
  ) {
    return {
      sourceText,

      postText:
        sourceSegments[segmentIndex],

      textSource: "queue_estimate",
    };
  }

  return {
    sourceText,
    postText: null,
    textSource: "unavailable",
  };
}

// ==================================================
// ANALYTICS FILTERS
// ==================================================

export function normalizeAnalyticsFilters({
  config,

  platform = "all",

  account = "all",

  theme = null,

  series = null,
}) {
  if (
    platform !== "all" &&
    !SUPPORTED_PLATFORMS.includes(platform)
  ) {
    throw new Error(
      `Unknown analytics platform: ${platform}`
    );
  }

  const accountId =
    account === "all"
      ? "all"
      : resolveAccount(
          account,
          config
        ).id;

  function normalizeMetadataFilter(
    value,
    label
  ) {
    if (
      value === null ||
      value === undefined
    ) {
      return null;
    }

    if (
      typeof value !== "string" ||
      !value.trim()
    ) {
      throw new Error(
        `Invalid analytics ${label} filter.`
      );
    }

    return value
      .trim()
      .toLowerCase();
  }

  return {
    platform,

    account: accountId,

    theme:
      normalizeMetadataFilter(
        theme,
        "theme"
      ),

    series:
      normalizeMetadataFilter(
        series,
        "series"
      ),
  };
}

// ==================================================
// DISCOVER PUBLISHED CONTENT
// ==================================================

export function collectPublications({
  documents,

  config,

  range,

  platform = "all",

  account = "all",

  theme = null,

  series = null,
}) {
  if (!Array.isArray(documents)) {
    throw new Error(
      "Analytics queue documents must be an array."
    );
  }

  // Universal content IDs must be unique.

  validateUniquePostIds(documents);

  const filters =
    normalizeAnalyticsFilters({
      config,
      platform,
      account,
      theme,
      series,
    });

  const publications = [];

  const warnings = [];

  const seenReferences = new Set();

  const stats = {
    contentEntriesScanned: 0,
    platformStatesScanned: 0,
    remoteRecordsScanned: 0,
    included: 0,
    outsideDateRange: 0,
    missingReference: 0,
    missingTimestamp: 0,
    missingHistory: 0,
    duplicateReference: 0,
    invalidEntries: 0,
    invalidRecords: 0,
    excludedByMetadataFilter: 0,
  };

  for (const document of documents) {
    for (const item of document.items) {
      stats.contentEntriesScanned += 1;

      let validated;

      try {
        validated = validateUniversalPost(
          item,
          config
        );

      } catch (error) {
        stats.invalidEntries += 1;

        warnings.push({
          contentId:
            item?.id ?? null,

          platform: null,

          reason:
            "invalid_content_entry",

          message:
            error.message,
        });

        continue;
      }

      const accountId =
        validated.accountId;

      if (
        filters.account !== "all" &&
        accountId !== filters.account
      ) {
        continue;
      }

      // Apply campaign metadata filters before
      // processing individual platform states.

      const itemTheme =
        typeof item.theme === "string"
          ? item.theme.trim().toLowerCase()
          : null;

      const itemSeries =
        typeof item.series === "string"
          ? item.series.trim().toLowerCase()
          : null;

      const themeMatches =
        filters.theme === null ||
        itemTheme === filters.theme;

      const seriesMatches =
        filters.series === null ||
        itemSeries === filters.series;

      if (
        !themeMatches ||
        !seriesMatches
      ) {
        stats.excludedByMetadataFilter += 1;

        continue;
      }

      for (const platformName of
        validated.platforms
      ) {
        if (
          filters.platform !== "all" &&
          filters.platform !== platformName
        ) {
          continue;
        }

        stats.platformStatesScanned += 1;

        const state =
          item.platforms[platformName];

        if (
          state.status === "queued" ||
          state.status === "missed"
        ) {
          continue;
        }

        let post;

        try {
          post = resolvePlatformPost(
            item,
            platformName,
            config
          );

        } catch (error) {
          stats.invalidEntries += 1;

          warnings.push({
            contentId: item.id,
            platform: platformName,

            reason:
              "invalid_platform_entry",

            message:
              error.message,
          });

          continue;
        }

        const records =
          state.published_posts ?? [];

        if (records.length === 0) {
          if (
            state.status === "posted" ||
            state.status === "partial"
          ) {
            stats.missingHistory += 1;

            warnings.push({
              contentId: item.id,

              platform: platformName,

              reason:
                "missing_publication_history",
            });
          }

          continue;
        }

        for (
          const [position, record]
          of records.entries()
        ) {
          stats.remoteRecordsScanned += 1;

          if (!isPlainObject(record)) {
            stats.invalidRecords += 1;

            warnings.push({
              contentId: item.id,

              platform: platformName,

              reason:
                "invalid_publication_record",
            });

            continue;
          }

          const reference =
            getRemoteReference(
              platformName,
              record
            );

          if (!reference) {
            stats.missingReference += 1;

            warnings.push({
              contentId: item.id,

              platform: platformName,

              reason:
                "missing_remote_reference",
            });

            continue;
          }

          const segmentIndex =
            record.index ?? position;

          if (
            !Number.isSafeInteger(segmentIndex) ||
            segmentIndex < 0 ||
            (platformName === "instagram" && segmentIndex !== 0)
          ) {
            stats.invalidRecords += 1;

            warnings.push({
              contentId: item.id,

              platform: platformName,

              reason:
                "invalid_segment_index",
            });

            continue;
          }

          const publicationTime =
            resolvePublicationTimestamp(
              record,
              state,
              records
            );

          if (!publicationTime) {
            stats.missingTimestamp += 1;

            warnings.push({
              contentId: item.id,

              platform: platformName,

              remoteReference: reference,

              reason:
                "missing_publication_timestamp",
            });

            continue;
          }

          if (
            !isWithinDateRange(
              publicationTime.timestamp,
              range
            )
          ) {
            stats.outsideDateRange += 1;
            continue;
          }

          // Mastodon IDs are instance-local.
          // Include the configured account in
          // the provisional deduplication key.

          const referenceKey =
            JSON.stringify([
              platformName,

              platformName === "mastodon"
                ? accountId
                : null,

              reference,
            ]);

          if (
            seenReferences.has(referenceKey)
          ) {
            stats.duplicateReference += 1;

            warnings.push({
              contentId: item.id,

              platform: platformName,

              remoteReference: reference,

              reason:
                "duplicate_remote_reference",
            });

            continue;
          }

          seenReferences.add(referenceKey);

          const textInformation =
            getTextInformation(
              post,
              record,
              segmentIndex
            );

          const sourceMedia =
            Array.isArray(post.media)
              ? post.media
              : [];

          publications.push({
            contentId: item.id,

            account: accountId,

            platform: platformName,

            ...(platformName === "instagram" ? {
              mediaFormat: ["image", "carousel", "reel"].includes(state.format) ? state.format : null,
            } : {}),

            publicationStatus:
              state.status,

            remoteReference:
              reference,

            cid:
              nonemptyString(record.cid),

            creationId:
              nonemptyString(
                record.creation_id
              ),

            segmentIndex,

            theme:
              post.theme ?? null,

            series:
              post.series ?? null,

            scheduledAt:
              post.scheduledAt.toISOString(),

            publishedAt:
              publicationTime.timestamp,

            publishedAtSource:
              publicationTime.source,

            ...textInformation,

            sourceMediaCount:
              sourceMedia.length,

            mediaCount:
              segmentIndex === 0
                ? sourceMedia.length
                : 0,

            mediaCountSource:
              "queue_estimate",
          });
        }
      }
    }
  }

  publications.sort(
    (a, b) =>
      Date.parse(a.publishedAt) -
        Date.parse(b.publishedAt) ||

      a.contentId.localeCompare(
        b.contentId
      ) ||

      a.platform.localeCompare(
        b.platform
      ) ||

      a.segmentIndex - b.segmentIndex
  );

  stats.included = publications.length;

  return {
    publications,
    warnings,
    stats,
    filters,
    range,
  };
}
