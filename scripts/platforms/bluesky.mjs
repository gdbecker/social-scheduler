
import {
  BskyAgent,
  RichText,
} from "@atproto/api";

import {
  expandPosts,
  graphemeCount,
  utf8ByteCount,
} from "../shared/text.mjs";

import {
  readMediaFile,
  validatePlatformMedia,
} from "../shared/media.mjs";

// ==================================================
// DEFAULT CONFIGURATION
// ==================================================

const DEFAULT_IMAGE_LIMIT = 2_000_000;

const DEFAULT_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
];

// ==================================================
// BLUESKY CONFIGURATION
// ==================================================

function getBlueskySettings(config) {
  const settings =
    config.scheduler.platforms.bluesky;

  const timeoutMs =
    config.scheduler.scheduler.request_timeout_ms;

  const maxImageBytes =
    settings.max_image_bytes ??
    DEFAULT_IMAGE_LIMIT;

  const supportedMimeTypes =
    settings.supported_mime_types ??
    DEFAULT_IMAGE_MIME_TYPES;

  if (
    !Number.isSafeInteger(maxImageBytes) ||
    maxImageBytes <= 0 ||
    maxImageBytes > DEFAULT_IMAGE_LIMIT
  ) {
    throw new Error(
      "Invalid Bluesky image size limit."
    );
  }

  if (
    !Array.isArray(supportedMimeTypes) ||
    !supportedMimeTypes.length ||
    supportedMimeTypes.some(
      (type) =>
        !DEFAULT_IMAGE_MIME_TYPES.includes(type)
    )
  ) {
    throw new Error(
      "Invalid Bluesky MIME type configuration."
    );
  }

  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs <= 0 ||
    timeoutMs > 2_147_483_647
  ) {
    throw new Error(
      "Invalid Bluesky request timeout."
    );
  }

  let serviceUrl;

  try {
    serviceUrl = new URL(
      settings.service_url ??
      "https://bsky.social"
    );
  } catch {
    throw new Error(
      "Invalid Bluesky service URL."
    );
  }

  if (
    serviceUrl.protocol !== "https:" ||
    serviceUrl.username ||
    serviceUrl.password ||
    serviceUrl.search ||
    serviceUrl.hash
  ) {
    throw new Error(
      "Bluesky service URL must use HTTPS without credentials."
    );
  }

  return {
    ...settings,

    serviceUrl: serviceUrl.href,

    timeoutMs,

    maxImageBytes,

    supportedMimeTypes,
  };
}

// ==================================================
// REQUEST TIMEOUT SUPPORT
// ==================================================

export function createTimedFetch(
  timeoutMs,
  fetchImplementation = globalThis.fetch
) {
  return async function timedFetch(
    input,
    init = {}
  ) {
    const timeoutSignal =
      AbortSignal.timeout(timeoutMs);

    const existingSignal =
      init.signal ??
      (
        input instanceof Request
          ? input.signal
          : undefined
      );

    const signal = existingSignal
      ? AbortSignal.any([
          existingSignal,
          timeoutSignal,
        ])
      : timeoutSignal;

    return fetchImplementation(
      input,
      {
        ...init,
        signal,
      }
    );
  };
}

// ==================================================
// DEFAULT SDK FACTORIES
// ==================================================

function defaultAgentFactory({
  serviceUrl,
  timeoutMs,
}) {
  return new BskyAgent({
    service: serviceUrl,

    fetch: createTimedFetch(
      timeoutMs
    ),
  });
}

function defaultRichTextFactory(text) {
  return new RichText({ text });
}

// ==================================================
// TEXT PREPARATION
// ==================================================

export function prepareBlueskyText(
  posts,
  mediaCount,
  config
) {
  const settings =
    getBlueskySettings(config);

  const segments = expandPosts(
    posts,
    {
      maxLength:
        settings.max_graphemes,

      maxBytes:
        settings.max_text_bytes,

      countLength:
        graphemeCount,

      autoSplit:
        settings.auto_split_text,

      protectUrls: true,
    }
  );

  // Allow image-only root posts.

  if (!segments.length && mediaCount > 0) {
    segments.push("");
  }

  if (!segments.length) {
    throw new Error(
      "Bluesky requires text or images."
    );
  }

  for (const text of segments) {
    if (
      graphemeCount(text) >
        settings.max_graphemes ||
      utf8ByteCount(text) >
        settings.max_text_bytes
    ) {
      throw new Error(
        "Bluesky text exceeds configured limits."
      );
    }
  }

  return segments;
}

// ==================================================
// IMAGE VALIDATION
// ==================================================

export function validateBlueskyMedia(
  media,
  config
) {
  const settings =
    getBlueskySettings(config);

  validatePlatformMedia(
    media,
    "bluesky",
    config
  );

  for (const item of media) {
    if (item.type !== "image") {
      throw new Error(
        "Bluesky adapter currently supports images only."
      );
    }

    if (
      !settings.supportedMimeTypes.includes(
        item.mimeType
      )
    ) {
      throw new Error(
        "Unsupported Bluesky image format."
      );
    }

    if (
      !Number.isSafeInteger(item.sizeBytes) ||
      item.sizeBytes <= 0
    ) {
      throw new Error(
        "Invalid Bluesky image file size."
      );
    }

    if (
      item.sizeBytes >
      settings.maxImageBytes
    ) {
      throw new Error(
        `Image exceeds the Bluesky limit of ` +
        `${settings.maxImageBytes} bytes.`
      );
    }

    if (
      typeof item.alt !== "string"
    ) {
      throw new Error(
        "Bluesky image alt text must be a string."
      );
    }
  }

  return media;
}

// ==================================================
// PUBLICATION REFERENCES
// ==================================================

function normalizeStrongRef(reference) {
  if (
    !reference ||
    typeof reference.uri !== "string" ||
    !reference.uri.startsWith("at://") ||
    typeof reference.cid !== "string" ||
    !reference.cid.trim()
  ) {
    throw new Error(
      "Invalid Bluesky publication reference."
    );
  }

  return {
    uri: reference.uri,
    cid: reference.cid,
  };
}

// ==================================================
// CREATE BLUESKY ADAPTER
// ==================================================

export function createBlueskyAdapter({
  agentFactory = defaultAgentFactory,

  richTextFactory = defaultRichTextFactory,

  mediaReader = readMediaFile,

  now = () => new Date(),
} = {}) {
  // One authenticated session per account,
  // retained only within this adapter instance.

  const agentCache = new Map();

  // ------------------------------------------
  // Authenticate selected account
  // ------------------------------------------

  async function getAgent({
    post,
    credentials,
    config,
    logger,
    assertAllowed,
  }) {
    const settings =
      getBlueskySettings(config);

    const identifier =
      credentials.identifier;

    const appPassword =
      credentials.app_password;

    if (
      typeof identifier !== "string" ||
      !identifier.trim() ||
      typeof appPassword !== "string" ||
      !appPassword.trim()
    ) {
      throw new Error(
        "Missing Bluesky account credentials."
      );
    }

    const cacheKey = [
      post.accountId,
      settings.serviceUrl,
      identifier,
    ].join("|");

    if (agentCache.has(cacheKey)) {
      return agentCache.get(cacheKey);
    }

    assertAllowed();

    let agent;

    try {
      agent = agentFactory({
        serviceUrl:
          settings.serviceUrl,

        timeoutMs:
          settings.timeoutMs,
      });

      await agent.login({
        identifier,
        password: appPassword,
      });

    } catch {
      throw new Error(
        "Bluesky authentication failed."
      );
    }

    agentCache.set(
      cacheKey,
      agent
    );

    logger.info(
      `Bluesky session established for ${post.accountId}.`
    );

    return agent;
  }

  // ------------------------------------------
  // Upload images
  // ------------------------------------------

  async function uploadImages({
    agent,
    media,
    config,
    logger,
    assertAllowed,
  }) {
    if (!media.length) {
      return undefined;
    }

    const settings =
      getBlueskySettings(config);

    const images = [];

    for (const item of media) {
      assertAllowed();

      const bytes = mediaReader(item);

      // Recheck the actual bytes read,
      // not just the earlier filesystem size.

      if (
        !(bytes instanceof Uint8Array) ||
        bytes.byteLength <= 0 ||
        bytes.byteLength >
          settings.maxImageBytes
      ) {
        throw new Error(
          "Bluesky image data exceeds configured limits or is invalid."
        );
      }

      let result;

      try {
        result = await agent.uploadBlob(
          bytes,
          {
            encoding: item.mimeType,
          }
        );

      } catch {
        throw new Error(
          "Bluesky image upload failed."
        );
      }

      const blob = result?.data?.blob;

      if (!blob) {
        throw new Error(
          "Bluesky did not return an uploaded image blob."
        );
      }

      images.push({
        image: blob,
        alt: item.alt,
      });

      logger.info(
        `Uploaded Bluesky image ${images.length}/${media.length}.`
      );
    }

    return {
      $type: "app.bsky.embed.images",
      images,
    };
  }

  // ------------------------------------------
  // Prepare rich-text content
  // ------------------------------------------

  async function prepareRichText({
    agent,
    text,
    config,
    assertAllowed,
  }) {
    const settings =
      getBlueskySettings(config);

    assertAllowed();

    let rt;

    try {
      rt = richTextFactory(text);

      if (text) {
        await rt.detectFacets(agent);
      }

    } catch {
      throw new Error(
        "Unable to prepare Bluesky rich text."
      );
    }

    if (
      typeof rt.text !== "string" ||
      graphemeCount(rt.text) >
        settings.max_graphemes ||
      utf8ByteCount(rt.text) >
        settings.max_text_bytes
    ) {
      throw new Error(
        "Prepared Bluesky text exceeds configured limits."
      );
    }

    return {
      text: rt.text,

      facets:
        Array.isArray(rt.facets) &&
        rt.facets.length
          ? rt.facets
          : undefined,
    };
  }

  // ==================================================
  // PUBLIC ADAPTER INTERFACE
  // ==================================================

  return {
    // ----------------------------------------
    // Prepare a complete Bluesky publication
    // ----------------------------------------

    async prepare({
      post,
      credentials,
      config,
      logger,
      assertAllowed,
    }) {
      // Validate content before authentication.

      const segments = prepareBlueskyText(
        post.posts,
        post.media.length,
        config
      );

      validateBlueskyMedia(
        post.media,
        config
      );

      const agent = await getAgent({
        post,
        credentials,
        config,
        logger,
        assertAllowed,
      });

      // Prepare every text segment before
      // publishing any visible posts.

      const preparedText = [];

      for (const text of segments) {
        preparedText.push(
          await prepareRichText({
            agent,
            text,
            config,
            assertAllowed,
          })
        );
      }

      // Upload images once. Attach them to
      // the root post only.

      const embed = await uploadImages({
        agent,
        media: post.media,
        config,
        logger,
        assertAllowed,
      });

      assertAllowed();

      logger.info(
        `Prepared ${preparedText.length} Bluesky segment(s).`
      );

      return preparedText.map(
        (segment, index) => ({
          text: segment.text,

          facets: segment.facets,

          embed:
            index === 0
              ? embed
              : undefined,
        })
      );
    },

    // ----------------------------------------
    // Publish a root post or connected reply
    // ----------------------------------------

    async publishSegment({
      post,
      credentials,
      config,
      logger,

      segment,
      index,
      root,
      previous,

      assertAllowed,
    }) {
      const agent = await getAgent({
        post,
        credentials,
        config,
        logger,
        assertAllowed,
      });

      const record = {
        $type: "app.bsky.feed.post",

        text: segment.text,

        createdAt:
          now().toISOString(),
      };

      if (segment.facets) {
        record.facets =
          segment.facets;
      }

      if (index === 0 && segment.embed) {
        record.embed =
          segment.embed;
      }

      if (index > 0) {
        // Each reply references the original
        // root and immediately preceding post.

        record.reply = {
          root:
            normalizeStrongRef(root),

          parent:
            normalizeStrongRef(previous),
        };
      }

      // Final scheduling check before
      // creating a visible social media post.

      assertAllowed();

      let result;

      try {
        result = await agent.post(record);

      } catch {
        // Do not automatically retry.
        //
        // The central engine will mark the
        // attempted publication as uncertain.

        throw new Error(
          "Bluesky publication request failed."
        );
      }

      return normalizeStrongRef(result);
    },
  };
}
