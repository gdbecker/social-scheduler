
import {
  getInstagramCredentials,
  verifyInstagramAccount,
  requestInstagramGraph,
  requestInstagramPublishing,
  normalizeInstagramId,
} from "../shared/instagram-api.mjs";

import {
  sleep,
} from "../shared/http.mjs";

import {
  validateInstagramCaption,
} from "../instagram/content.mjs";

import {
  inspectInstagramMedia,
  validateInstagramImage,
  validateInstagramReel,
  resolveInstagramMediaUrl,
  INSTAGRAM_MEDIA_LIMITS,
} from "../instagram/media.mjs";

// ==================================================
// PUBLISHING CONFIGURATION
// ==================================================

export function getInstagramSettings(config) {
  const settings =
    config.scheduler.platforms.instagram;

  if (!settings) {
    throw new Error(
      "Instagram publishing configuration is missing."
    );
  }

  return settings;
}

// ==================================================
// CONTENT PREPARATION
// ==================================================

export function prepareInstagramContent(
  post,

  {
    inspectImpl = inspectInstagramMedia,
  } = {}
) {
  const format =
    post.options?.format ??
    post.format;

  if (
    ![
      "image",
      "carousel",
      "reel",
    ].includes(format)
  ) {
    throw new Error(
      "Invalid Instagram publication format."
    );
  }

  const caption =
    validateInstagramCaption(
      post.posts
    );

  const media =
    post.media;

  if (!Array.isArray(media)) {
    throw new Error(
      "Instagram media must be an array."
    );
  }

  if (
    format !== "carousel" &&
    media.length !== 1
  ) {
    throw new Error(
      "Instagram images and reels require exactly one media item."
    );
  }

  if (
    format === "carousel" &&
    (
      media.length < 2 ||
      media.length > 10
    )
  ) {
    throw new Error(
      "Instagram carousels require 2–10 images."
    );
  }

  const validatedMedia =
    media.map((item) => {
      // Media has already passed shared
      // repository path normalization.

      if (
        !item.absolutePath ||
        item.url
      ) {
        throw new Error(
          "Instagram requires repository-local media."
        );
      }

      const inspection =
        inspectImpl(
          item.absolutePath
        );

      return format === "reel"
        ? validateInstagramReel(
            item,
            inspection
          )
        : validateInstagramImage(
            item,
            inspection
          );
    });

  const paths =
    new Set(
      validatedMedia.map(
        (item) => item.absolutePath
      )
    );

  if (
    paths.size !== validatedMedia.length
  ) {
    throw new Error(
      "Duplicate Instagram media paths."
    );
  }

  if (format === "carousel") {
    const firstRatio =
      validatedMedia[0].aspectRatio;

    for (const item of validatedMedia) {
      if (
        Math.abs(
          item.aspectRatio -
          firstRatio
        ) >
        INSTAGRAM_MEDIA_LIMITS
          .carouselRatioTolerance
      ) {
        throw new Error(
          "Instagram carousel aspect ratios must match."
        );
      }
    }
  }

  const shareToFeed =
    post.options?.shareToFeed ?? true;

  if (typeof shareToFeed !== "boolean") {
    throw new Error(
      "Invalid Instagram feed-sharing option."
    );
  }

  return {
    format,

    caption:
      caption.caption,

    media:
      validatedMedia,

    shareToFeed,

    warnings: [
      ...caption.warnings,

      ...validatedMedia.flatMap(
        (item) =>
          item.warnings ?? []
      ),
    ],
  };
}

// ==================================================
// BOUNDED CONTAINER PROCESSING
// ==================================================

export async function waitForInstagramContainer({
  containerId,

  readGraph,

  assertAllowed = () => {},

  sleepImpl = sleep,

  clockMs = () => Date.now(),

  pollIntervalMs = 60000,

  timeoutMs = 300000,
}) {
  normalizeInstagramId(containerId);

  if (
    !Number.isSafeInteger(pollIntervalMs) ||
    pollIntervalMs < 1 ||
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs < 1
  ) {
    throw new Error(
      "Invalid Instagram polling configuration."
    );
  }

  const deadline =
    clockMs() + timeoutMs;

  const maxAttempts =
    Math.min(
      20,
      Math.ceil(
        timeoutMs /
        pollIntervalMs
      )
    );

  for (
    let attempt = 0;
    attempt < maxAttempts;
    attempt += 1
  ) {
    await assertAllowed();

    if (clockMs() >= deadline) {
      break;
    }

    const response =
      await readGraph(
        containerId,

        {
          fields: "status_code",
        }
      );

    switch (response.status_code) {
      case "FINISHED":
        return;

      case "IN_PROGRESS":
        break;

      case "ERROR":
        throw new Error(
          "Instagram media processing failed."
        );

      case "EXPIRED":
        throw new Error(
          "Instagram media container expired."
        );

      case "PUBLISHED":
        throw new Error(
          "Instagram container is already published. " +
          "Manual reconciliation is required."
        );

      default:
        throw new Error(
          "Unexpected Instagram container status."
        );
    }

    const remaining =
      deadline - clockMs();

    if (
      remaining <= 0 ||
      attempt + 1 >= maxAttempts
    ) {
      break;
    }

    await sleepImpl(
      Math.min(
        remaining,
        pollIntervalMs
      )
    );
  }

  throw new Error(
    "Instagram media processing timed out."
  );
}

// ==================================================
// INSTAGRAM ADAPTER FACTORY
// ==================================================

export function createInstagramAdapter({
  env = process.env,

  fetchImpl = globalThis.fetch,

  inspectImpl = inspectInstagramMedia,

  sleepImpl = sleep,

  clockMs = () => Date.now(),
} = {}) {
  const verifiedAccounts =
    new Map();

  function createClient(
    credentials,
    config
  ) {
    const timeoutMs =
      config.scheduler.scheduler
        .request_timeout_ms;

    const base = {
      accessToken:
        credentials.accessToken,

      apiVersion:
        credentials.apiVersion,

      authMode:
        credentials.authMode,

      fetchImpl,
    };

    return {
      readGraph(
        endpoint,
        params = {}
      ) {
        return requestInstagramGraph({
          ...base,
          endpoint,
          params,
        });
      },

      writeGraph(
        endpoint,
        params = {}
      ) {
        return requestInstagramPublishing({
          ...base,
          endpoint,
          params,
          timeoutMs,
        });
      },
    };
  }

  function assertEnabled() {
    if (
      env.INSTAGRAM_PUBLISHING_ENABLED !==
      "true"
    ) {
      throw new Error(
        "Instagram publishing is disabled."
      );
    }
  }

  // ==================================================
  // PREPARE PUBLICATION
  // ==================================================

  async function prepare({
    post,

    config,

    logger,

    assertAllowed = () => {},
  }) {
    assertEnabled();

    const settings =
      getInstagramSettings(config);
    
    const preparationDeadline =
      clockMs() +
      settings.media_poll_timeout_ms;

    async function assertPreparationAllowed() {
      await assertAllowed();

      if (
        clockMs() >= preparationDeadline
      ) {
        throw new Error(
          "Instagram publication preparation exceeded its time budget."
        );
      }
    }

    const content =
      prepareInstagramContent(
        post,
        { inspectImpl }
      );

    const credentials =
      getInstagramCredentials(
        post.accountId,

        {
          purpose: "publishing",
          env,
        }
      );

    if (
      credentials.authMode !==
      "unified_login"
    ) {
      throw new Error(
        "This production adapter requires Unified Login."
      );
    }

    const client =
      createClient(
        credentials,
        config
      );

    const accountKey =
      JSON.stringify([
        post.accountId,
        credentials.userId,
        credentials.username,
      ]);

    if (
      !verifiedAccounts.has(accountKey)
    ) {
      await assertAllowed();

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
        accountKey,
        identity
      );
    }

    const media =
      content.media.map(
        (item) => ({
          ...item,

          publicUrl:
            resolveInstagramMediaUrl(
              item,

              {
                repository:
                  env.GITHUB_REPOSITORY,

                ref:
                  env.MEDIA_COMMIT_SHA,
              }
            ),
        })
      );

    for (const warning of content.warnings) {
      logger?.warn?.(
        `Instagram preparation: ${warning}`
      );
    }

    async function createContainer(params) {
      await assertAllowed();

      const response =
        await client.writeGraph(
          `${credentials.userId}/media`,

          params
        );

      return normalizeInstagramId(
        response.id
      );
    }

    async function waitUntilReady(
      containerId
    ) {
      await assertAllowed();

      const remaining =
        preparationDeadline -
        clockMs();

      await waitForInstagramContainer({
        containerId,

        readGraph:
          client.readGraph,

        assertAllowed:
          assertPreparationAllowed,

        sleepImpl,

        clockMs,

        pollIntervalMs:
          settings.media_poll_interval_ms,

        timeoutMs:
          Math.max(
            1,

            Math.min(
              remaining,

              settings.media_poll_timeout_ms
            )
          ),
      });
    }

    let creationId;

    // ----------------------------------------
    // Single image
    // ----------------------------------------

    if (content.format === "image") {
      creationId =
        await createContainer({
          image_url:
            media[0].publicUrl,

          caption:
            content.caption,

          alt_text:
            media[0].alt || undefined,
        });

      await waitUntilReady(
        creationId
      );
    }

    // ----------------------------------------
    // Image carousel
    // ----------------------------------------

    if (content.format === "carousel") {
      const children = [];

      for (const item of media) {
        const childId =
          await createContainer({
            image_url:
              item.publicUrl,

            is_carousel_item:
              true,

            alt_text:
              item.alt || undefined,
          });

        children.push(childId);
      }

      for (const childId of children) {
        await waitUntilReady(
          childId
        );
      }

      creationId =
        await createContainer({
          media_type:
            "CAROUSEL",

          children:
            children.join(","),

          caption:
            content.caption,
        });

      await waitUntilReady(
        creationId
      );
    }

    // ----------------------------------------
    // Reel
    // ----------------------------------------

    if (content.format === "reel") {
      creationId =
        await createContainer({
          media_type:
            "REELS",

          video_url:
            media[0].publicUrl,

          caption:
            content.caption,

          share_to_feed:
            content.shareToFeed,
        });

      await waitUntilReady(
        creationId
      );
    }

    await assertAllowed();

    logger?.info?.(
      `Instagram ${content.format} container prepared.`
    );

    // A carousel is one publication segment.
    // No social media publication has occurred.

    return [
      {
        text: content.caption,
        creationId,
        format: content.format,
      },
    ];
  }

  // ==================================================
  // PUBLISH THE PREPARED CONTAINER
  // ==================================================

  async function publishSegment({
    post,

    config,

    segment,

    index,

    logger,

    assertAllowed = () => {},
  }) {
    assertEnabled();

    if (index !== 0) {
      throw new Error(
        "Instagram supports only one publication segment."
      );
    }

    const credentials =
      getInstagramCredentials(
        post.accountId,

        {
          purpose: "publishing",
          env,
        }
      );

    const creationId =
      normalizeInstagramId(
        segment.creationId
      );

    const client =
      createClient(
        credentials,
        config
      );

    // Final guard immediately before the
    // externally visible write operation.

    await assertAllowed();

    const response =
      await client.writeGraph(
        `${credentials.userId}/media_publish`,

        {
          creation_id:
            creationId,
        }
      );

    const id =
      normalizeInstagramId(
        response.id
      );

    logger?.info?.(
      "Instagram media publication accepted."
    );

    return {
      id,
    };
  }

  return {
    prepare,

    publishSegment,
  };
}
