
import {
  requestJson,
} from "../../shared/http.mjs";

import {
  normalizeMetrics,
  createEmptyObservation,
} from "../metrics.mjs";

// ==================================================
// BLUESKY ANALYTICS CONFIGURATION
// ==================================================

const API_ENDPOINT =
  "https://public.api.bsky.app/xrpc/" +
  "app.bsky.feed.getPosts";

// ==================================================
// PUBLICATION REFERENCE VALIDATION
// ==================================================

export function parseBlueskyReference(uri) {
  if (typeof uri !== "string") {
    throw new Error(
      "Invalid Bluesky publication reference."
    );
  }

  const match = uri.match(
    /^at:\/\/(did:[a-z0-9]+:[A-Za-z0-9._:%-]+)\/app\.bsky\.feed\.post\/([A-Za-z0-9._~:-]+)$/
  );

  if (
    !match ||
    match[2] === "." ||
    match[2] === ".."
  ) {
    throw new Error(
      "Invalid Bluesky publication reference."
    );
  }

  return {
    uri,

    did: match[1],

    recordKey: match[2],
  };
}

// ==================================================
// PUBLICATION URL
// ==================================================

export function createBlueskyPostUrl(uri) {
  const reference =
    parseBlueskyReference(uri);

  return (
    "https://bsky.app/profile/" +
    reference.did +
    "/post/" +
    encodeURIComponent(
      reference.recordKey
    )
  );
}

// ==================================================
// MEDIA INFORMATION
// ==================================================

export function getBlueskyMediaCount(
  record
) {
  if (
    !record ||
    typeof record !== "object" ||
    record.$type !== "app.bsky.feed.post"
  ) {
    return null;
  }

  function countEmbed(embed) {
    if (!embed) {
      return 0;
    }

    switch (embed.$type) {
      case "app.bsky.embed.images":
        return Array.isArray(embed.images)
          ? embed.images.length
          : null;

      case "app.bsky.embed.video":
        return 1;

      case "app.bsky.embed.external":
      case "app.bsky.embed.record":
        return 0;

      case "app.bsky.embed.recordWithMedia":
        return embed.media
          ? countEmbed(embed.media)
          : null;

      default:
        return null;
    }
  }

  return countEmbed(record.embed);
}

// ==================================================
// ERROR CLASSIFICATION
// ==================================================

export function classifyBlueskyAnalyticsError(
  error
) {
  const status = error?.status;

  if (status === 429) {
    return "rate_limited";
  }

  if (status === 401) {
    return "authentication_failed";
  }

  if (status === 403) {
    return "permission_denied";
  }

  if (status === 404) {
    return "publication_unavailable";
  }

  if (status === 400) {
    return "invalid_parameter";
  }

  if (error?.kind === "timeout") {
    return "request_timeout";
  }

  if (
    typeof status === "number" &&
    status >= 500
  ) {
    return "server_error";
  }

  return "request_failed";
}

// ==================================================
// NORMALIZE POST DATA
// ==================================================

export function parseBlueskyPost(
  response,
  publication
) {
  const reference =
    parseBlueskyReference(
      publication.remoteReference
    );

  if (!Array.isArray(response?.posts)) {
    throw new Error(
      "Invalid Bluesky post response."
    );
  }

  const matches = response.posts.filter(
    (post) =>
      post?.uri === reference.uri
  );

  if (matches.length === 0) {
    return {
      ...createEmptyObservation(),

      status: "unavailable",

      error:
        "publication_unavailable",
    };
  }

  if (matches.length !== 1) {
    throw new Error(
      "Ambiguous Bluesky post response."
    );
  }

  const post = matches[0];

  if (
    post.author?.did !== reference.did
  ) {
    return {
      ...createEmptyObservation(),

      status: "unavailable",

      error:
        "publication_identity_mismatch",
    };
  }

  // When historical CID information exists,
  // verify the returned record version.

  if (
    publication.cid &&
    post.cid !== publication.cid
  ) {
    return {
      ...createEmptyObservation(),

      status: "unavailable",

      error:
        "publication_identity_mismatch",
    };
  }

  const metrics = normalizeMetrics({
    likes: post.likeCount,

    replies: post.replyCount,

    reposts: post.repostCount,

    quotes: post.quoteCount,

    // Bluesky does not expose post views
    // through this endpoint.

    views: null,

    shares: null,
  });

  const validRecord =
    post.record?.$type ===
    "app.bsky.feed.post";

  const postText =
    validRecord &&
    typeof post.record.text === "string"
      ? post.record.text
      : null;

  const mediaCount =
    getBlueskyMediaCount(
      post.record
    );

  const postUrl =
    createBlueskyPostUrl(
      reference.uri
    );

  const expectedMetrics = [
    "likes",
    "replies",
    "reposts",
    "quotes",
  ];

  const completeMetrics =
    expectedMetrics.every(
      (field) =>
        metrics[field] !== null
    );

  const completeMetadata =
    postText !== null &&
    mediaCount !== null;

  const errors = [];

  if (!completeMetrics) {
    errors.push(
      "missing_metrics"
    );
  }

  if (!completeMetadata) {
    errors.push(
      "missing_metadata"
    );
  }

  return {
    metrics,

    postText,

    postUrl,

    mediaCount,

    status:
      errors.length === 0
        ? "success"
        : "partial",

    error:
      errors.length > 0
        ? errors.join(";")
        : null,
  };
}

// ==================================================
// FETCH PUBLIC POST DATA
// ==================================================

export async function fetchBlueskyPost({
  publication,

  config,

  fetchImpl = globalThis.fetch,
}) {
  const reference =
    parseBlueskyReference(
      publication.remoteReference
    );

  const url = new URL(
    API_ENDPOINT
  );

  url.searchParams.append(
    "uris",

    reference.uri
  );

  const response =
    await requestJson(
      url.toString(),
      {
        method: "GET",

        timeoutMs:
          config.scheduler.scheduler
            .request_timeout_ms,

        fetchImpl,
      }
    );

  return parseBlueskyPost(
    response,

    publication
  );
}

// ==================================================
// BLUESKY ANALYTICS ADAPTER
// ==================================================

export function createBlueskyAnalyticsAdapter({
  fetchImpl = globalThis.fetch,
} = {}) {
  let rateLimited = false;

  async function collect(
    publication,

    context
  ) {
    if (
      publication.platform !==
        "bluesky"
    ) {
      throw new Error(
        "Bluesky analytics adapter received another platform."
      );
    }

    if (rateLimited) {
      return {
        ...createEmptyObservation(),

        status: "unavailable",

        error: "rate_limited",
      };
    }

    try {
      return await fetchBlueskyPost({
        publication,

        config: context.config,

        fetchImpl,
      });

    } catch (error) {
      const category =
        classifyBlueskyAnalyticsError(
          error
        );

      if (
        category === "rate_limited"
      ) {
        rateLimited = true;
      }

      const unavailable = [
        "rate_limited",
        "authentication_failed",
        "permission_denied",
        "publication_unavailable",
      ].includes(category);

      return {
        ...createEmptyObservation(),

        status:
          unavailable
            ? "unavailable"
            : "error",

        error: category,
      };
    }
  }

  return {
    collect,
  };
}
