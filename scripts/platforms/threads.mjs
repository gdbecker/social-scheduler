
import {
  expandPosts,
} from "../shared/text.mjs";

import {
  validatePlatformMedia,
  validateExternalMediaUrl,
} from "../shared/media.mjs";

import {
  requestJson,
  createFormBody,
  sleep,
} from "../shared/http.mjs";

// ==================================================
// THREADS CONFIGURATION
// ==================================================

const GRAPH_HOST = "https://graph.threads.net";

const DEFAULT_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "video/mp4",
  "video/quicktime",
];

function getThreadsSettings(config) {
  const settings =
    config.scheduler.platforms.threads;

  const apiVersion =
    settings.api_version ?? "v1.0";

  if (!/^v\d+\.\d+$/.test(apiVersion)) {
    throw new Error(
      "Invalid Threads API version."
    );
  }

  const pollIntervalMs =
    settings.media_poll_interval_ms ?? 5000;

  const pollTimeoutMs =
    settings.media_poll_timeout_ms ?? 180000;

  const timeoutMs =
    config.scheduler.scheduler.request_timeout_ms;

  for (const value of [
    pollIntervalMs,
    pollTimeoutMs,
    timeoutMs,
  ]) {
    if (
      !Number.isSafeInteger(value) ||
      value <= 0 ||
      value > 2_147_483_647
    ) {
      throw new Error(
        "Invalid Threads timeout configuration."
      );
    }
  }

  if (pollIntervalMs > pollTimeoutMs) {
    throw new Error(
      "Threads polling interval exceeds timeout."
    );
  }

  const supportedMimeTypes =
    settings.supported_mime_types ??
    DEFAULT_MIME_TYPES;

  if (
    !Array.isArray(supportedMimeTypes) ||
    !supportedMimeTypes.length ||
    supportedMimeTypes.some(
      (type) => !DEFAULT_MIME_TYPES.includes(type)
    )
  ) {
    throw new Error(
      "Invalid Threads MIME configuration."
    );
  }

  return {
    ...settings,
    apiVersion,
    timeoutMs,
    pollIntervalMs,
    pollTimeoutMs,
    supportedMimeTypes,
  };
}

// ==================================================
// CONTENT VALIDATION
// ==================================================

export function prepareThreadsText(
  posts,
  mediaCount,
  config
) {
  const settings =
    getThreadsSettings(config);

  const segments = expandPosts(
    posts,
    {
      maxLength:
        settings.max_text_length,

      countLength:
        (text) => text.length,

      autoSplit:
        settings.auto_split_text,

      protectUrls: true,
    }
  );

  if (!segments.length && mediaCount > 0) {
    segments.push("");
  }

  if (!segments.length) {
    throw new Error(
      "Threads requires text or media."
    );
  }

  if (
    mediaCount > 0 &&
    segments.length > 1
  ) {
    throw new Error(
      "Threads media entries require a single text segment."
    );
  }

  return segments;
}

export function validateThreadsMedia(
  media,
  config
) {
  const settings =
    getThreadsSettings(config);

  validatePlatformMedia(
    media,
    "threads",
    config
  );

  for (const item of media) {
    if (
      item.absolutePath &&
      !settings.supportedMimeTypes.includes(
        item.mimeType
      )
    ) {
      throw new Error(
        "Unsupported Threads media format."
      );
    }

    if (!item.path && !item.url) {
      throw new Error(
        "Threads media requires a path or URL."
      );
    }

    if (
      typeof item.alt !== "string"
    ) {
      throw new Error(
        "Invalid Threads alt text."
      );
    }
  }

  return media;
}

// ==================================================
// PUBLIC MEDIA URL RESOLUTION
// ==================================================

export function resolveThreadsMediaUrl(
  item,
  {
    repository,
    ref,
  } = {}
) {
  // Prefer an explicitly supplied external URL.

  if (item.url) {
    return validateExternalMediaUrl(
      item.url
    );
  }

  if (
    typeof repository !== "string" ||
    !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(
      repository
    )
  ) {
    throw new Error(
      "GITHUB_REPOSITORY is required for repository media."
    );
  }

  if (
    typeof ref !== "string" ||
    !ref.trim() ||
    ref.split("/").some(
      (part) =>
        !part ||
        part === "." ||
        part === ".."
    )
  ) {
    throw new Error(
      "Invalid GitHub media reference."
    );
  }

  if (
    typeof item.path !== "string" ||
    item.path.startsWith("/") ||
    item.path.includes("\\") ||
    item.path.split("/").some(
      (part) =>
        !part ||
        part === "." ||
        part === ".."
    )
  ) {
    throw new Error(
      "Invalid repository media path."
    );
  }

  const encodedRef = ref
    .split("/")
    .map(encodeURIComponent)
    .join("/");

  const encodedPath = item.path
    .split("/")
    .map(encodeURIComponent)
    .join("/");

  return (
    `https://raw.githubusercontent.com/` +
    `${repository}/${encodedRef}/${encodedPath}`
  );
}

// ==================================================
// IDENTIFIER VALIDATION
// ==================================================

function requireId(value, label) {
  if (
    typeof value !== "string" ||
    !/^\d+$/.test(value)
  ) {
    throw new Error(
      `Invalid Threads ${label}.`
    );
  }

  return value;
}

// ==================================================
// CREATE THREADS ADAPTER
// ==================================================

export function createThreadsAdapter({
  fetchImpl = globalThis.fetch,

  sleepImpl = sleep,

  clockMs = () => Date.now(),

  env = process.env,
} = {}) {

  // ------------------------------------------
  // Authenticated Graph API requests
  // ------------------------------------------

  async function graphRequest({
    endpoint,
    credentials,
    settings,
    method = "GET",
    params = {},
    timeoutMs = settings.timeoutMs,
  }) {
    const token =
      credentials.access_token;

    if (
      typeof token !== "string" ||
      !token.trim()
    ) {
      throw new Error(
        "Missing Threads access token."
      );
    }

    const url = new URL(
      `${GRAPH_HOST}/${settings.apiVersion}/${endpoint}`
    );

    const headers = {
      Authorization: `Bearer ${token}`,
    };

    let body;

    if (method === "GET") {
      url.search =
        createFormBody(params).toString();

    } else {
      headers["Content-Type"] =
        "application/x-www-form-urlencoded";

      body = createFormBody(params);
    }

    return requestJson(
      url,
      {
        method,
        headers,
        body,
        timeoutMs,
        fetchImpl,
      }
    );
  }

  // ------------------------------------------
  // Create an unpublished container
  // ------------------------------------------

  async function createContainer({
    credentials,
    settings,
    params,
    assertAllowed,
  }) {
    assertAllowed();

    const userId = requireId(
      credentials.user_id,
      "user ID"
    );

    const result = await graphRequest({
      endpoint: `${userId}/threads`,

      credentials,
      settings,

      method: "POST",

      params,
    });

    return requireId(
      result.id,
      "creation ID"
    );
  }

  // ------------------------------------------
  // Wait until a container is ready
  // ------------------------------------------

  async function waitForContainer({
    creationId,
    credentials,
    settings,
    logger,
    assertAllowed,
  }) {
    const deadline =
      clockMs() + settings.pollTimeoutMs;

    let checks = 0;

    // Bound the number of checks in addition
    // to enforcing elapsed time.

    const maxChecks =
      Math.ceil(
        settings.pollTimeoutMs /
        settings.pollIntervalMs
      ) + 1;

    while (
      clockMs() < deadline &&
      checks < maxChecks
    ) {
      assertAllowed();

      const remainingMs =
        deadline - clockMs();

      if (remainingMs <= 0) {
        break;
      }

      const result = await graphRequest({
        endpoint: creationId,

        credentials,
        settings,

        params: {
          fields: "id,status,error_message",
        },

        timeoutMs: Math.min(
          settings.timeoutMs,
          remainingMs
        ),
      });

      checks += 1;

      logger.info(
        `Threads: container status: ${
          result.status ?? "missing"
        } (check ${checks})`
      );

      switch (result.status) {
        case "FINISHED":
          logger.info(
            `Threads container ready after ${checks} check(s).`
          );

          return;

        case "IN_PROGRESS":
          break;

        case "ERROR":
          throw new Error(
            "Threads container processing failed."
          );

        case "EXPIRED":
          throw new Error(
            "Threads container expired."
          );

        case "PUBLISHED":
          throw new Error(
            "Unexpected already-published Threads container."
          );

        default:
          throw new Error(
            "Unrecognized Threads container status."
          );
      }

      const delay = Math.min(
        settings.pollIntervalMs,
        deadline - clockMs()
      );

      if (delay <= 0) {
        break;
      }

      logger.info(
        "Threads container processing; waiting."
      );

      await sleepImpl(delay);
    }

    throw new Error(
      "Threads container readiness timed out."
    );
  }

  // ------------------------------------------
  // Construct image or video parameters
  // ------------------------------------------

  function mediaParameters(
    item,
    mediaUrl,
    {
      carouselChild = false,
      text,
    } = {}
  ) {
    return {
      media_type:
        item.type === "video"
          ? "VIDEO"
          : "IMAGE",

      image_url:
        item.type === "image"
          ? mediaUrl
          : undefined,

      video_url:
        item.type === "video"
          ? mediaUrl
          : undefined,

      is_carousel_item:
        carouselChild
          ? true
          : undefined,

      text:
        carouselChild
          ? undefined
          : text || undefined,

      alt_text:
        item.alt || undefined,
    };
  }

  // ------------------------------------------
  // Prepare one single-media container
  // ------------------------------------------

  async function prepareSingleMedia({
    item,
    mediaUrl,
    text,
    credentials,
    settings,
    logger,
    assertAllowed,
    carouselChild = false,
  }) {
    const creationId =
      await createContainer({
        credentials,
        settings,

        params: mediaParameters(
          item,
          mediaUrl,
          {
            text,
            carouselChild,
          }
        ),

        assertAllowed,
      });

    logger.info(
      `Threads: container created successfully: ${creationId}`
    );

    logger.info(
      "Threads: checking container readiness."
    );

    await waitForContainer({
      creationId,
      credentials,
      settings,
      logger,
      assertAllowed,
    });

    return creationId;
  }

  // ==================================================
  // ADAPTER INTERFACE
  // ==================================================

  return {
    // ----------------------------------------
    // Prepare unpublished containers
    // ----------------------------------------

    async prepare({
      post,
      credentials,
      config,
      logger,
      assertAllowed,
    }) {
      logger.info(
        "Threads: validating adapter configuration."
      );
      
      const settings =
        getThreadsSettings(config);

      const textSegments =
        prepareThreadsText(
          post.posts,
          post.media.length,
          config
        );

      validateThreadsMedia(
        post.media,
        config
      );

      requireId(
        credentials.user_id,
        "user ID"
      );

      // Use the explicitly supplied checkout SHA
      // when running inside GitHub Actions.

      const repository =
        env.GITHUB_REPOSITORY;

      const ref =
        env.MEDIA_COMMIT_SHA ||
        settings.repository_branch ||
        "main";

      // Resolve all URLs before making
      // any remote API requests.

      const mediaUrls = post.media.map(
        (item) =>
          resolveThreadsMediaUrl(
            item,
            {
              repository,
              ref,
            }
          )
      );

      const prepared = [];

      // --------------------------------------
      // Text-only publication
      // --------------------------------------

      if (!post.media.length) {
        logger.info(
          `Threads: preparing ${textSegments.length} text container(s).`
        );

        for (const text of textSegments) {
          logger.info(
            "Threads: creating unpublished TEXT container."
          );
          const creationId =
            await createContainer({
              credentials,
              settings,

              params: {
                media_type: "TEXT",
                text,

                // Never auto-publish during
                // the preparation stage.

                auto_publish_text: false,
              },

              assertAllowed,
            });

          await waitForContainer({
            creationId,
            credentials,
            settings,
            logger,
            assertAllowed,
          });

          prepared.push({
            text,
            creationId,
          });
        }

        return prepared;
      }

      const text =
        textSegments[0] ?? "";

      // --------------------------------------
      // Single image or video
      // --------------------------------------

      if (post.media.length === 1) {
        const creationId =
          await prepareSingleMedia({
            item: post.media[0],
            mediaUrl: mediaUrls[0],
            text,
            credentials,
            settings,
            logger,
            assertAllowed,
          });

        return [
          {
            text,
            creationId,
          },
        ];
      }

      // --------------------------------------
      // Carousel child containers
      // --------------------------------------

      const children = [];

      for (
        const [index, item]
        of post.media.entries()
      ) {
        const childId =
          await prepareSingleMedia({
            item,
            mediaUrl: mediaUrls[index],

            credentials,
            settings,
            logger,
            assertAllowed,

            carouselChild: true,
          });

        children.push(childId);
      }

      // --------------------------------------
      // Parent carousel container
      // --------------------------------------

      const creationId =
        await createContainer({
          credentials,
          settings,

          params: {
            media_type: "CAROUSEL",

            children:
              children.join(","),

            text:
              text || undefined,
          },

          assertAllowed,
        });

      await waitForContainer({
        creationId,
        credentials,
        settings,
        logger,
        assertAllowed,
      });

      return [
        {
          text,
          creationId,
        },
      ];
    },

    // ----------------------------------------
    // Publish exactly one prepared container
    // ----------------------------------------

    async publishSegment({
      credentials,
      config,
      segment,
      assertAllowed,
    }) {
      const settings =
        getThreadsSettings(config);

      const userId = requireId(
        credentials.user_id,
        "user ID"
      );

      const creationId = requireId(
        segment.creationId,
        "creation ID"
      );

      assertAllowed();

      // Never automatically repeat this call.

      const result = await graphRequest({
        endpoint:
          `${userId}/threads_publish`,

        credentials,
        settings,

        method: "POST",

        params: {
          creation_id: creationId,
        },
      });

      return {
        id: requireId(
          result.id,
          "published post ID"
        ),
      };
    },
  };
}
