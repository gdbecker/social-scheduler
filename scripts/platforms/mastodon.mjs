
import path from "node:path";

import {
  createHash,
} from "node:crypto";

import {
  expandPosts,
  graphemeCount,
} from "../shared/text.mjs";

import {
  readMediaFile,
  validatePlatformMedia,
} from "../shared/media.mjs";

import {
  requestJson,
  createFormBody,
  sleep,
} from "../shared/http.mjs";

// ==================================================
// DEFAULT CONFIGURATION
// ==================================================

const DEFAULT_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
];

const VALID_VISIBILITIES = [
  "public",
  "unlisted",
  "private",
  "direct",
];

function positiveInteger(value, label) {
  if (
    !Number.isSafeInteger(value) ||
    value <= 0
  ) {
    throw new Error(
      `${label} must be a positive integer.`
    );
  }

  return value;
}

// ==================================================
// INSTANCE URL VALIDATION
// ==================================================

export function normalizeMastodonInstance(value) {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    throw new Error(
      "Mastodon instance URL is required."
    );
  }

  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error(
      "Invalid Mastodon instance URL."
    );
  }

  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  ) {
    throw new Error(
      "Mastodon instance must be an HTTPS server origin without credentials or additional paths."
    );
  }

  return url.origin;
}

// ==================================================
// FALLBACK CONFIGURATION
// ==================================================

export function getMastodonFallbackLimits(config) {
  const settings =
    config.scheduler.platforms.mastodon;

  const mimeTypes =
    settings.supported_mime_types ??
    DEFAULT_MIME_TYPES;

  if (
    !Array.isArray(mimeTypes) ||
    !mimeTypes.length ||
    mimeTypes.some(
      (type) => !DEFAULT_MIME_TYPES.includes(type)
    )
  ) {
    throw new Error(
      "Invalid Mastodon MIME type configuration."
    );
  }

  return {
    maxCharacters: positiveInteger(
      settings.fallback_max_text_length,
      "Mastodon text limit"
    ),

    maxMediaItems: positiveInteger(
      settings.fallback_max_media_items,
      "Mastodon media limit"
    ),

    charactersPerUrl: positiveInteger(
      settings.fallback_characters_reserved_per_url ?? 23,
      "Mastodon URL allowance"
    ),

    maxImageBytes: positiveInteger(
      settings.fallback_max_image_bytes ?? 8_000_000,
      "Mastodon image size limit"
    ),

    maxAltLength: positiveInteger(
      settings.fallback_alt_text_limit ?? 1500,
      "Mastodon alt text limit"
    ),

    mimeTypes: [...mimeTypes],
  };
}

// ==================================================
// DISCOVERED INSTANCE CONFIGURATION
// ==================================================

export function parseMastodonInstanceLimits(
  instance,
  config
) {
  const fallback =
    getMastodonFallbackLimits(config);

  const statuses =
    instance?.configuration?.statuses;

  const attachments =
    instance?.configuration?.media_attachments;

  function usePositive(value, defaultValue) {
    return (
      Number.isSafeInteger(value) &&
      value > 0
    )
      ? value
      : defaultValue;
  }

  const serverMimeTypes =
    attachments?.supported_mime_types;

  const mimeTypes =
    Array.isArray(serverMimeTypes)
      ? fallback.mimeTypes.filter(
          (type) =>
            serverMimeTypes.includes(type)
        )
      : fallback.mimeTypes;

  return {
    maxCharacters: usePositive(
      statuses?.max_characters,
      fallback.maxCharacters
    ),

    maxMediaItems: usePositive(
      statuses?.max_media_attachments,
      fallback.maxMediaItems
    ),

    charactersPerUrl: usePositive(
      statuses?.characters_reserved_per_url,
      fallback.charactersPerUrl
    ),

    maxImageBytes: usePositive(
      attachments?.image_size_limit,
      fallback.maxImageBytes
    ),

    maxAltLength: usePositive(
      attachments?.description_limit,
      fallback.maxAltLength
    ),

    mimeTypes,
  };
}

// ==================================================
// CHARACTER COUNTING
// ==================================================

export function mastodonCharacterCount(
  text,
  charactersPerUrl = 23
) {
  positiveInteger(
    charactersPerUrl,
    "Mastodon URL allowance"
  );

  // Approximate Mastodon's URL recognition.
  // Retain trailing punctuation outside the URL.

  const normalized = text.replace(
    /https?:\/\/[^\s<>"']+/gi,
    (match) => {
      const trailing =
        match.match(/[.,!?;:)\]]+$/)?.[0] ?? "";

      const placeholder =
        "x".repeat(charactersPerUrl);

      return placeholder + trailing;
    }
  );

  // Remote mention domains are deliberately
  // counted in this first implementation.
  // This is conservative for ordinary mentions.

  return graphemeCount(normalized);
}

// ==================================================
// PUBLICATION OPTIONS
// ==================================================

function resolveMastodonOptions(post, config) {
  const visibility =
    post.options?.visibility ??
    config.scheduler.platforms.mastodon.default_visibility ??
    "public";

  const spoilerText =
    post.options?.spoilerText ?? "";

  const sensitive =
    post.options?.sensitive ?? false;

  if (
    !VALID_VISIBILITIES.includes(visibility)
  ) {
    throw new Error(
      "Invalid Mastodon visibility."
    );
  }

  if (typeof spoilerText !== "string") {
    throw new Error(
      "Mastodon content warning must be a string."
    );
  }

  if (typeof sensitive !== "boolean") {
    throw new Error(
      "Mastodon sensitive setting must be a boolean."
    );
  }

  return {
    visibility,
    spoilerText,
    sensitive,
  };
}

// ==================================================
// TEXT PREPARATION
// ==================================================

export function prepareMastodonText(
  post,
  config,
  limits = getMastodonFallbackLimits(config)
) {
  const options =
    resolveMastodonOptions(post, config);

  // Reserve space for the content warning.

  const warningLength =
    graphemeCount(options.spoilerText);

  const maxLength =
    limits.maxCharacters - warningLength;

  if (maxLength <= 0) {
    throw new Error(
      "Mastodon content warning exceeds the available character limit."
    );
  }

  const countLength = (text) =>
    mastodonCharacterCount(
      text,
      limits.charactersPerUrl
    );

  const segments = expandPosts(
    post.posts,
    {
      maxLength,
      countLength,

      autoSplit:
        config.scheduler.platforms.mastodon.auto_split_text,

      protectUrls: true,
    }
  );

  if (
    !segments.length &&
    post.media.length
  ) {
    segments.push("");
  }

  if (!segments.length) {
    throw new Error(
      "Mastodon requires text or media."
    );
  }

  for (const text of segments) {
    if (countLength(text) > maxLength) {
      throw new Error(
        "Mastodon text exceeds the available character limit."
      );
    }
  }

  // Direct visibility requires an intended
  // recipient mention. Avoid accidental empty
  // recipient lists on split messages.

  if (
    options.visibility === "direct" &&
    segments.some(
      (text) =>
        !/(?:^|\s)@[A-Za-z0-9_]+(?:@[A-Za-z0-9.-]+)?\b/.test(text)
    )
  ) {
    throw new Error(
      "Each direct Mastodon segment requires a recipient mention."
    );
  }

  return segments;
}

// ==================================================
// MEDIA VALIDATION
// ==================================================

export function validateMastodonMedia(
  media,
  config,
  limits = getMastodonFallbackLimits(config)
) {
  validatePlatformMedia(
    media,
    "mastodon",
    config,
    {
      maxMediaItems: limits.maxMediaItems,
      supportedTypes: ["image"],
    }
  );

  for (const item of media) {
    if (
      !item.absolutePath ||
      !limits.mimeTypes.includes(item.mimeType)
    ) {
      throw new Error(
        "Unsupported Mastodon image format."
      );
    }

    if (
      !Number.isSafeInteger(item.sizeBytes) ||
      item.sizeBytes <= 0 ||
      item.sizeBytes > limits.maxImageBytes
    ) {
      throw new Error(
        `Mastodon image must be between 1 and ${limits.maxImageBytes} bytes.`
      );
    }

    if (
      typeof item.alt !== "string" ||
      graphemeCount(item.alt) > limits.maxAltLength
    ) {
      throw new Error(
        "Mastodon image alt text exceeds the allowed length or is invalid."
      );
    }
  }

  return media;
}

// ==================================================
// PUBLICATION IDENTIFIERS
// ==================================================

function requireId(value, label) {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 200
  ) {
    throw new Error(
      `Invalid Mastodon ${label}.`
    );
  }

  return value;
}

export function createMastodonIdempotencyKey({
  instance,
  userId,
  postId,
  index,
}) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        "social-scheduler",
        "mastodon",
        instance,
        userId,
        postId,
        index,
      ])
    )
    .digest("hex");
}

// ==================================================
// ACCOUNT VERIFICATION
// ==================================================

export async function verifyMastodonCredentials({
  instanceUrl,
  accessToken,
  timeoutMs = 30_000,
  fetchImpl = globalThis.fetch,
}) {
  const instance =
    normalizeMastodonInstance(instanceUrl);

  if (
    typeof accessToken !== "string" ||
    !accessToken.trim()
  ) {
    throw new Error(
      "Mastodon access token is required."
    );
  }

  const account = await requestJson(
    `${instance}/api/v1/accounts/verify_credentials`,
    {
      headers: {
        Authorization:
          `Bearer ${accessToken}`,
      },

      timeoutMs,
      fetchImpl,
    }
  );

  const id = requireId(
    account.id,
    "account ID"
  );

  if (
    typeof account.username !== "string" ||
    !account.username.trim()
  ) {
    throw new Error(
      "Invalid Mastodon account identity."
    );
  }

  return {
    id,
    username: account.username,
    acct: account.acct ?? account.username,
    instance,
  };
}

// ==================================================
// CREATE MASTODON ADAPTER
// ==================================================

export function createMastodonAdapter({
  fetchImpl = globalThis.fetch,

  mediaReader = readMediaFile,

  sleepImpl = sleep,

  clockMs = () => Date.now(),
} = {}) {
  const instanceCache = new Map();

  const accountCache = new Map();

  // ------------------------------------------
  // Discover instance limits
  // ------------------------------------------

  async function getInstanceLimits({
    instance,
    config,
    logger,
    assertAllowed,
  }) {
    const settings =
      config.scheduler.platforms.mastodon;

    const fallback =
      getMastodonFallbackLimits(config);

    if (!settings.discover_instance_limits) {
      return fallback;
    }

    if (instanceCache.has(instance)) {
      return instanceCache.get(instance);
    }

    assertAllowed();

    let result;

    try {
      result = await requestJson(
        `${instance}/api/v2/instance`,
        {
          timeoutMs:
            config.scheduler.scheduler.request_timeout_ms,

          fetchImpl,
        }
      );

    } catch (error) {
      // Fall back to the older instance endpoint
      // only when the newer endpoint is missing.

      if (error?.status !== 404) {
        throw error;
      }

      assertAllowed();

      result = await requestJson(
        `${instance}/api/v1/instance`,
        {
          timeoutMs:
            config.scheduler.scheduler.request_timeout_ms,

          fetchImpl,
        }
      );
    }

    const limits =
      parseMastodonInstanceLimits(
        result,
        config
      );

    instanceCache.set(
      instance,
      limits
    );

    logger.info(
      `Mastodon instance limits: ${limits.maxCharacters} characters, ${limits.maxMediaItems} attachments.`
    );

    return limits;
  }

  // ------------------------------------------
  // Resolve authenticated account
  // ------------------------------------------

  async function getAccount({
    post,
    credentials,
    config,
    logger,
    assertAllowed,
  }) {
    const instance =
      normalizeMastodonInstance(
        credentials.instance_url
      );

    if (
      typeof credentials.access_token !== "string" ||
      !credentials.access_token.trim()
    ) {
      throw new Error(
        "Missing Mastodon access token."
      );
    }

    // Use a credential fingerprint in the cache
    // key rather than retaining the raw token.

    const tokenFingerprint =
      createHash("sha256")
        .update(credentials.access_token)
        .digest("hex");

    const key = JSON.stringify([
      post.accountId,
      instance,
      tokenFingerprint,
    ]);

    if (accountCache.has(key)) {
      return accountCache.get(key);
    }

    assertAllowed();

    const account =
      await verifyMastodonCredentials({
        instanceUrl: instance,

        accessToken:
          credentials.access_token,

        timeoutMs:
          config.scheduler.scheduler.request_timeout_ms,

        fetchImpl,
      });

    accountCache.set(key, account);

    logger.info(
      `Mastodon account verified: @${account.username}@${new URL(instance).host}`
    );

    return account;
  }

  // ------------------------------------------
  // Authenticated API request
  // ------------------------------------------

  async function apiRequest({
    instance,
    endpoint,
    credentials,
    config,
    method = "GET",
    headers = {},
    body,
    timeoutMs =
      config.scheduler.scheduler.request_timeout_ms,
  }) {
    return requestJson(
      `${instance}${endpoint}`,
      {
        method,

        headers: {
          ...headers,

          Authorization:
            `Bearer ${credentials.access_token}`,
        },

        body,
        timeoutMs,
        fetchImpl,
      }
    );
  }

  // ------------------------------------------
  // Poll media processing status
  // ------------------------------------------

  async function waitForMedia({
    instance,
    mediaId,
    credentials,
    config,
    logger,
    assertAllowed,
  }) {
    const settings =
      config.scheduler.platforms.mastodon;

    const intervalMs = positiveInteger(
      settings.media_poll_interval_ms ?? 3000,
      "Mastodon polling interval"
    );

    const timeoutMs = positiveInteger(
      settings.media_poll_timeout_ms ?? 120000,
      "Mastodon media polling timeout"
    );

    if (intervalMs > timeoutMs) {
      throw new Error(
        "Mastodon polling interval exceeds timeout."
      );
    }

    const deadline =
      clockMs() + timeoutMs;

    const maxChecks =
      Math.ceil(timeoutMs / intervalMs) + 1;

    for (
      let check = 0;
      check < maxChecks;
      check += 1
    ) {
      assertAllowed();

      const remainingMs =
        deadline - clockMs();

      if (remainingMs <= 0) {
        break;
      }

      let result;

      try {
        result = await apiRequest({
          instance,

          endpoint:
            `/api/v1/media/${encodeURIComponent(mediaId)}`,

          credentials,
          config,

          timeoutMs: Math.min(
            config.scheduler.scheduler.request_timeout_ms,
            remainingMs
          ),
        });

      } catch (error) {
        // Some servers return HTTP 206 without
        // a JSON body while processing media.

        if (error?.status !== 206) {
          throw error;
        }
      }

      if (
        typeof result?.url === "string" &&
        result.url
      ) {
        logger.info(
          "Mastodon media processing completed."
        );

        return mediaId;
      }

      const delay = Math.min(
        intervalMs,
        deadline - clockMs()
      );

      if (delay <= 0) {
        break;
      }

      await sleepImpl(delay);
    }

    throw new Error(
      "Mastodon media processing timed out."
    );
  }

  // ------------------------------------------
  // Upload images
  // ------------------------------------------

  async function uploadImages({
    post,
    instance,
    credentials,
    config,
    limits,
    logger,
    assertAllowed,
  }) {
    const mediaIds = [];

    for (const item of post.media) {
      assertAllowed();

      const bytes = mediaReader(item);

      if (
        !(bytes instanceof Uint8Array) ||
        bytes.byteLength <= 0 ||
        bytes.byteLength > limits.maxImageBytes
      ) {
        throw new Error(
          "Mastodon image data exceeds the configured limit or is invalid."
        );
      }

      const form = new FormData();

      form.append(
        "file",

        new Blob(
          [bytes],
          {
            type: item.mimeType,
          }
        ),

        path.basename(
          item.path ??
          item.absolutePath
        )
      );

      form.append(
        "description",
        item.alt
      );

      const result = await apiRequest({
        instance,

        endpoint: "/api/v2/media",

        credentials,
        config,

        method: "POST",

        body: form,
      });

      const mediaId = requireId(
        result.id,
        "media ID"
      );

      if (!result.url) {
        await waitForMedia({
          instance,
          mediaId,
          credentials,
          config,
          logger,
          assertAllowed,
        });
      }

      mediaIds.push(mediaId);

      logger.info(
        `Uploaded Mastodon image ${mediaIds.length}/${post.media.length}.`
      );
    }

    return mediaIds;
  }

  // ==================================================
  // PUBLIC ADAPTER INTERFACE
  // ==================================================

  return {
    // ----------------------------------------
    // Prepare publication
    // ----------------------------------------

    async prepare({
      post,
      credentials,
      config,
      logger,
      assertAllowed,
    }) {
      logger.info(
        "Mastodon: resolving instance configuration."
      );

      const instance =
        normalizeMastodonInstance(
          credentials.instance_url
        );

      const limits =
        await getInstanceLimits({
          instance,
          config,
          logger,
          assertAllowed,
        });

      const options =
        resolveMastodonOptions(
          post,
          config
        );

      const segments =
        prepareMastodonText(
          post,
          config,
          limits
        );

      validateMastodonMedia(
        post.media,
        config,
        limits
      );

      const account = await getAccount({
        post,
        credentials,
        config,
        logger,
        assertAllowed,
      });

      const mediaIds = await uploadImages({
        post,
        instance,
        credentials,
        config,
        limits,
        logger,
        assertAllowed,
      });

      assertAllowed();

      return segments.map(
        (text, index) => ({
          text,

          mediaIds:
            index === 0
              ? mediaIds
              : [],

          visibility:
            options.visibility,

          spoilerText:
            options.spoilerText,

          sensitive:
            options.sensitive,

          idempotencyKey:
            createMastodonIdempotencyKey({
              instance,
              userId: account.id,
              postId: post.id,
              index,
            }),
        })
      );
    },

    // ----------------------------------------
    // Publish one status or reply
    // ----------------------------------------

    async publishSegment({
      post,
      credentials,
      config,
      logger,
      segment,
      index,
      previous,
      assertAllowed,
    }) {
      const account = await getAccount({
        post,
        credentials,
        config,
        logger,
        assertAllowed,
      });

      const instance =
        account.instance;

      const form = createFormBody({
        status: segment.text,

        visibility:
          segment.visibility,

        spoiler_text:
          segment.spoilerText,

        sensitive:
          segment.sensitive,

        in_reply_to_id:
          index > 0
            ? requireId(
                previous?.id,
                "parent status ID"
              )
            : undefined,
      });

      for (const mediaId of segment.mediaIds) {
        form.append(
          "media_ids[]",
          requireId(mediaId, "media ID")
        );
      }

      const idempotencyKey =
        createMastodonIdempotencyKey({
          instance,
          userId: account.id,
          postId: post.id,
          index,
        });

      assertAllowed();

      // Do not retry automatically.
      // A timeout may still mean the status
      // was successfully published remotely.

      const result = await apiRequest({
        instance,

        endpoint: "/api/v1/statuses",

        credentials,
        config,

        method: "POST",

        headers: {
          "Content-Type":
            "application/x-www-form-urlencoded",

          "Idempotency-Key":
            idempotencyKey,
        },

        body: form,
      });

      return {
        id: requireId(
          result.id,
          "published status ID"
        ),

        url:
          typeof result.url === "string"
            ? result.url
            : undefined,
      };
    },
  };
}
