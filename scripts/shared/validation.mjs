
import {
  isPlainObject,
  SUPPORTED_PLATFORMS,
  PUBLICATION_STATUSES,
} from "./config.mjs";

import {
  resolveAccount,
  validatePlatform,
  getAccountPlatform,
} from "./accounts.mjs";

import {
  parseScheduledAt,
} from "./scheduling.mjs";

import {
  normalizeMedia,
  validatePlatformMedia,
} from "./media.mjs";

import {
  INSTAGRAM_FORMATS,
  validateInstagramCaption,
} from "../instagram/content.mjs";

// ==================================================
// BASIC CONTENT VALIDATION
// ==================================================

function validateTextArray(posts) {
  if (!Array.isArray(posts)) {
    throw new Error(
      "posts must be an array."
    );
  }

  for (const text of posts) {
    if (
      typeof text !== "string" ||
      !text.trim()
    ) {
      throw new Error(
        "posts must contain nonempty strings."
      );
    }
  }
}

function validateMediaArrays(media, alt) {
  if (
    !Array.isArray(media) ||
    !Array.isArray(alt)
  ) {
    throw new Error(
      "media and alt must be arrays."
    );
  }

  if (
    alt.length &&
    alt.length !== media.length
  ) {
    throw new Error(
      "alt must match the media array length."
    );
  }

  for (const value of alt) {
    if (typeof value !== "string") {
      throw new Error(
        "Alt text must be a string."
      );
    }
  }
}

// ==================================================
// PLATFORM STATUS VALIDATION
// ==================================================

export function validatePublicationStatus(status) {
  if (!PUBLICATION_STATUSES.includes(status)) {
    throw new Error(
      `Invalid publication status: ${status}`
    );
  }

  return status;
}

export function hasPublicationHistory(state) {
  return Boolean(
    state.posted_at ||
    state.publishing_started_at ||
    state.pending_publication ||
    (
      Array.isArray(state.published_posts) &&
      state.published_posts.length > 0
    )
  );
}

// ==================================================
// PLATFORM-SPECIFIC OPTIONS
// ==================================================

function validatePlatformOptions(
  platform,
  state
) {
  if (platform === "mastodon") {
    if (
      Object.hasOwn(state, "visibility") &&
      ![
        "public",
        "unlisted",
        "private",
        "direct",
      ].includes(state.visibility)
    ) {
      throw new Error(
        "Invalid Mastodon visibility."
      );
    }

    if (
      Object.hasOwn(state, "spoiler_text") &&
      typeof state.spoiler_text !== "string"
    ) {
      throw new Error(
        "Mastodon spoiler_text must be a string."
      );
    }

    if (
      Object.hasOwn(state, "sensitive") &&
      typeof state.sensitive !== "boolean"
    ) {
      throw new Error(
        "Mastodon sensitive must be a boolean."
      );
    }
  }
}

// ==================================================
// UNIVERSAL POST VALIDATION
// ==================================================

export function validateUniversalPost(
  item,
  config
) {
  if (!isPlainObject(item)) {
    throw new Error(
      "Post entry must be an object."
    );
  }

  if (
    typeof item.id !== "string" ||
    !item.id.trim()
  ) {
    throw new Error(
      "Post requires a nonempty ID."
    );
  }

  if (Object.hasOwn(item, "status")) {
    throw new Error(
      "Top-level status is unsupported. Use per-platform statuses."
    );
  }

  const account = resolveAccount(
    item.account,
    config
  );

  parseScheduledAt(item.scheduled_at);

  validateTextArray(item.posts);

  validateMediaArrays(
    item.media ?? [],
    item.alt ?? []
  );

  if (
    !isPlainObject(item.platforms) ||
    Object.keys(item.platforms).length === 0
  ) {
    throw new Error(
      "Post must target at least one platform."
    );
  }

  for (
    const [platform, state]
    of Object.entries(item.platforms)
  ) {
    validatePlatform(platform);

    if (!isPlainObject(state)) {
      throw new Error(
        `Invalid platform state: ${platform}`
      );
    }

    validatePublicationStatus(state.status);

    if (
      state.published_posts !== undefined &&
      !Array.isArray(state.published_posts)
    ) {
      throw new Error(
        "published_posts must be an array."
      );
    }
  }

  return {
    id: item.id,
    accountId: account.id,
    platforms: Object.keys(item.platforms),
  };
}

// ==================================================
// RESOLVE PLATFORM OVERRIDES
// ==================================================

function inherit(
  state,
  shared,
  field,
  fallback
) {
  if (Object.hasOwn(state, field)) {
    return state[field];
  }

  if (Object.hasOwn(shared, field)) {
    return shared[field];
  }

  return fallback;
}

export function resolvePlatformPost(
  item,
  platform,
  config
) {
  validatePlatform(platform);

  if (
    !isPlainObject(item.platforms) ||
    !Object.hasOwn(item.platforms, platform)
  ) {
    throw new Error(
      `Post does not target ${platform}.`
    );
  }

  if (
    typeof item.id !== "string" ||
    !item.id.trim()
  ) {
    throw new Error(
      "Post requires a valid ID."
    );
  }

  if (Object.hasOwn(item, "status")) {
    throw new Error(
      "Legacy top-level status must be migrated."
    );
  }

  const state = item.platforms[platform];

  if (!isPlainObject(state)) {
    throw new Error(
      `Invalid platform state: ${platform}`
    );
  }

  validatePublicationStatus(state.status);

  if (
    state.published_posts !== undefined &&
    !Array.isArray(state.published_posts)
  ) {
    throw new Error(
      "published_posts must be an array."
    );
  }

  const account = getAccountPlatform(
    item.account,
    platform,
    config
  );

  const posts = inherit(
    state,
    item,
    "posts",
    []
  );

  const media = inherit(
    state,
    item,
    "media",
    []
  );

  // If media is overridden, shared legacy alt
  // text should not be inherited automatically.

  const alt = Object.hasOwn(state, "alt")
    ? state.alt
    : Object.hasOwn(state, "media")
      ? []
      : item.alt ?? [];

  const scheduledAt = inherit(
    state,
    item,
    "scheduled_at",
    null
  );

  const platformSettings =
    config.scheduler.platforms[platform];

  return {
    id: item.id,
    accountId: account.accountId,
    displayName: account.displayName,

    platform,
    theme: item.theme ?? null,
    series: item.series ?? null,

    scheduledAt: parseScheduledAt(
      scheduledAt
    ),

    posts,
    media,
    alt,

    status: state.status,

    options: {
      visibility:
        platform === "mastodon"
          ? state.visibility ??
            platformSettings.default_visibility
          : undefined,

      spoilerText:
        platform === "mastodon"
          ? state.spoiler_text ?? ""
          : undefined,

      sensitive:
        platform === "mastodon"
          ? state.sensitive ?? false
          : undefined,

      ...(platform === "instagram"
    ? {
        format: state.format,

        shareToFeed:
          state.share_to_feed ?? true,
      }
    : {}),
    },
  };
}

// ==================================================
// COMPLETE PLATFORM VALIDATION
// ==================================================

export function validatePlatformPost(
  item,
  platform,
  config,
  {
    mediaLimits,
  } = {}
) {
  const resolved = resolvePlatformPost(
    item,
    platform,
    config
  );

  const state = item.platforms[platform];

  validatePlatformOptions(
    platform,
    state
  );

  if (
    state.status === "queued" &&
    hasPublicationHistory(state)
  ) {
    throw new Error(
      "Existing publication history detected. Verify the previous publication before requeuing."
    );
  }

  validateTextArray(resolved.posts);

  validateMediaArrays(
    resolved.media,
    resolved.alt
  );

  const normalizedMedia = normalizeMedia(
    resolved.media,
    resolved.alt,
    config
  );

  if (platform === "instagram") {
    const format = state.format;

    const expectedType =
      format === "reel"
        ? "video"
        : "image";

    const expectedMime =
      format === "reel"
        ? "video/mp4"
        : "image/jpeg";

    if (
      format === "carousel"
        ? normalizedMedia.length < 2 ||
          normalizedMedia.length > 10
        : normalizedMedia.length !== 1
    ) {
      throw new Error(
        "Invalid Instagram media count."
      );
    }

    for (const item of normalizedMedia) {
      if (
        item.type !== expectedType ||
        item.mimeType !== expectedMime ||
        !item.absolutePath ||
        item.url
      ) {
        throw new Error(
          "Instagram media does not match the selected format."
        );
      }
    }
  }

  validatePlatformMedia(
    normalizedMedia,
    platform,
    config,
    mediaLimits
  );

  if (
    !resolved.posts.length &&
    !normalizedMedia.length
  ) {
    throw new Error(
      "Post must contain text or media."
    );
  }

  if (platform === "instagram") {
    if (
      !INSTAGRAM_FORMATS.includes(
        state.format
      )
    ) {
      throw new Error(
        "Instagram requires image, carousel or reel format."
      );
    }

    if (
      Object.hasOwn(
        state,
        "share_to_feed"
      ) &&
      (
        state.format !== "reel" ||
        typeof state.share_to_feed !== "boolean"
      )
    ) {
      throw new Error(
        "share_to_feed must be Boolean and applies only to reels."
      );
    }

    validateInstagramCaption(
      resolved.posts
    );
  }

  return {
    ...resolved,
    posts: [...resolved.posts],
    media: normalizedMedia,
    alt: [...resolved.alt],
  };
}

// ==================================================
// QUEUE IDENTIFIER VALIDATION
// ==================================================

export function validateUniquePostIds(documents) {
  const seen = new Map();

  for (const document of documents) {
    for (const item of document.items) {
      if (
        !isPlainObject(item) ||
        typeof item.id !== "string" ||
        !item.id.trim()
      ) {
        continue;
      }

      if (seen.has(item.id)) {
        throw new Error(
          `Duplicate post ID "${item.id}" in ${document.filePath} and ${seen.get(item.id)}.`
        );
      }

      seen.set(
        item.id,
        document.filePath
      );
    }
  }

  return true;
}
