
import {
  resolveAccount,
} from "../shared/accounts.mjs";

import {
  parseScheduledAt,
} from "../shared/scheduling.mjs";

import {
  isPlainObject,
} from "../shared/config.mjs";

import {
  validateInstagramMedia,
} from "./media.mjs";

// ==================================================
// INSTAGRAM CONTENT PROFILE
// ==================================================

export const INSTAGRAM_CONTENT_LIMITS =
  Object.freeze({
    maxCaptionLength: 2200,

    maxHashtags: 5,
  });

export const INSTAGRAM_FORMATS =
  Object.freeze([
    "image",
    "carousel",
    "reel",
  ]);

// ==================================================
// SHARED FIELD RESOLUTION
// ==================================================

function resolveField(
  item,
  state,
  field,
  fallback
) {
  if (Object.hasOwn(state, field)) {
    return state[field];
  }

  if (Object.hasOwn(item, field)) {
    return item[field];
  }

  return fallback;
}

// ==================================================
// HASHTAG DETECTION
// ==================================================

export function countInstagramHashtags(
  caption
) {
  if (typeof caption !== "string") {
    return 0;
  }

  // Exclude URL fragments from the
  // hashtag count.

  const text =
    caption.replace(
      /https?:\/\/[^\s]+/giu,
      ""
    );

  const matches =
    text.matchAll(
      /(?<![\p{L}\p{N}_#])#[\p{L}\p{M}\p{N}_]+/gu
    );

  return [...matches].length;
}

// ==================================================
// CAPTION VALIDATION
// ==================================================

export function validateInstagramCaption(
  posts
) {
  if (
    !Array.isArray(posts) ||
    posts.length > 1
  ) {
    throw new Error(
      "Instagram requires zero or one caption, not multiple post segments."
    );
  }

  const caption =
    posts.length === 0
      ? ""
      : posts[0];

  if (typeof caption !== "string") {
    throw new Error(
      "Instagram caption must be a string."
    );
  }

  // UTF-16 length is intentionally
  // conservative for emoji-heavy text.

  if (
    caption.length >
      INSTAGRAM_CONTENT_LIMITS.maxCaptionLength
  ) {
    throw new Error(
      "Instagram caption exceeds 2200 characters."
    );
  }

  if (caption.includes("\u0000")) {
    throw new Error(
      "Instagram caption contains invalid control characters."
    );
  }

  const hashtagCount =
    countInstagramHashtags(caption);

  if (
    hashtagCount >
      INSTAGRAM_CONTENT_LIMITS.maxHashtags
  ) {
    throw new Error(
      "Instagram caption exceeds the initial five-hashtag limit."
    );
  }

  return {
    caption,

    characterCount:
      Array.from(caption).length,

    hashtagCount,

    warnings:
      caption.trim()
        ? []
        : ["Instagram publication has no caption."],
  };
}

// ==================================================
// PUBLICATION HISTORY PROTECTION
// ==================================================

function assertNewPublication(state) {
  if (state.status !== "queued") {
    throw new Error(
      "Instagram preview requires a queued publication."
    );
  }

  const historyFields = [
    "posted_at",

    "posted_account",

    "publishing_started_at",

    "pending_publication",

    "published_posts",

    "error_at",

    "error",

    "missed_at",

    "partial_at",

    "uncertain_at",
  ];

  for (const field of historyFields) {
    if (Object.hasOwn(state, field)) {
      throw new Error(
        "Queued Instagram publication contains existing publication history."
      );
    }
  }
}

// ==================================================
// RESOLVE INSTAGRAM CONTENT
// ==================================================

export function resolveInstagramContent(
  item,
  config
) {
  if (!isPlainObject(item)) {
    throw new Error(
      "Invalid Instagram content entry."
    );
  }

  if (
    typeof item.id !== "string" ||
    !item.id.trim()
  ) {
    throw new Error(
      "Instagram content requires an ID."
    );
  }

  if (Object.hasOwn(item, "status")) {
    throw new Error(
      "Publication status must be defined per platform."
    );
  }

  if (!isPlainObject(item.platforms)) {
    throw new Error(
      "Content requires a platforms object."
    );
  }

  const state =
    item.platforms.instagram;

  if (!isPlainObject(state)) {
    throw new Error(
      "Content does not contain an Instagram platform state."
    );
  }

  assertNewPublication(state);

  const account =
    resolveAccount(
      item.account,
      config
    );

  if (
    !INSTAGRAM_FORMATS.includes(
      state.format
    )
  ) {
    throw new Error(
      "Instagram format must be image, carousel or reel."
    );
  }

  const scheduledAt =
    parseScheduledAt(
      resolveField(
        item,
        state,
        "scheduled_at",
        undefined
      )
    );

  const posts =
    resolveField(
      item,
      state,
      "posts",
      []
    );

  const media =
    resolveField(
      item,
      state,
      "media",
      []
    );

  // If Instagram overrides the shared
  // media array, do not inherit unrelated
  // shared legacy alt text.

  const alt =
    Object.hasOwn(state, "alt")
      ? state.alt
      : Object.hasOwn(state, "media")
        ? []
        : item.alt ?? [];

  if (!Array.isArray(media)) {
    throw new Error(
      "Instagram media must be an array."
    );
  }

  if (!Array.isArray(alt)) {
    throw new Error(
      "Instagram alt text must be an array."
    );
  }

  const shareToFeed =
    state.share_to_feed ?? true;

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
      "share_to_feed is a Boolean option for reels only."
    );
  }

  return {
    id: item.id,

    accountId: account.id,

    platform: "instagram",

    theme: item.theme ?? null,

    series: item.series ?? null,

    scheduledAt,

    status: state.status,

    format: state.format,

    posts,

    media,

    alt,

    options: {
      shareToFeed:
        state.format === "reel"
          ? shareToFeed
          : null,
    },
  };
}

// ==================================================
// COMPLETE INSTAGRAM VALIDATION
// ==================================================

export function validateInstagramContent(
  item,

  config,

  {
    inspectImpl,

    mediaValidator =
      validateInstagramMedia,
  } = {}
) {
  const resolved =
    resolveInstagramContent(
      item,
      config
    );

  const caption =
    validateInstagramCaption(
      resolved.posts
    );

  const media =
    mediaValidator({
      format: resolved.format,

      media: resolved.media,

      alt: resolved.alt,

      config,

      inspectImpl,
    });

  const warnings = [
    ...caption.warnings,

    ...media.flatMap(
      (item, index) =>
        (item.warnings ?? [])
          .map(
            (warning) =>
              `Media ${index + 1}: ${warning}`
          )
    ),
  ];

  return {
    ...resolved,

    caption: caption.caption,

    characterCount:
      caption.characterCount,

    hashtagCount:
      caption.hashtagCount,

    media,

    warnings,
  };
}
