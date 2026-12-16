import {
  isPlatformEnabled,
  getCredentials,
} from "./accounts.mjs";

import {
  evaluateSchedule,
  assertPublishingAllowed,
  SchedulingError,
} from "./scheduling.mjs";

import {
  validatePlatformPost,
} from "./validation.mjs";

import {
  expandPosts,
  graphemeCount,
  codePointCount,
  utf8ByteCount,
} from "./text.mjs";

import {
  saveQueueFile,
  getPlatformState,
  clearPublicationErrors,
  updatePlatformState,
  markInterruptedPublication,
  PersistenceError,
} from "./storage.mjs";

import {
  redact,
} from "./logger.mjs";

import {
  getAdapter,
} from "../platforms/index.mjs";

import {
  validateBlueskyMedia,
} from "../platforms/bluesky.mjs";

import {
  validateThreadsMedia,
} from "../platforms/threads.mjs";

import {
  getMastodonFallbackLimits,
  mastodonCharacterCount,
  prepareMastodonText,
  validateMastodonMedia,
} from "../platforms/mastodon.mjs";

import {
  prepareInstagramContent,
} from "../platforms/instagram.mjs";

// ==================================================
// OFFLINE CONTENT PREPARATION
// ==================================================

export function createOfflinePreview(
  post,
  config
) {
  const settings =
    config.scheduler.platforms[post.platform];

  let limits;

  if (post.platform === "instagram") {
    const prepared =
      prepareInstagramContent(post);

    return [
      {
        index: 0,

        text: prepared.caption,

        graphemes: graphemeCount(prepared.caption),

        bytes: utf8ByteCount(prepared.caption),

        mediaCount: prepared.media.length,

        media: prepared.media,

        format: prepared.format,

        warnings: prepared.warnings,
      },
    ];
  }

  switch (post.platform) {
    case "threads":
      validateThreadsMedia(
        post.media,
        config
      );

      limits = {
        maxLength:
          settings.max_text_length,

        countLength:
          (text) => text.length,

        autoSplit:
          settings.auto_split_text,
      };
      break;

    case "bluesky":
      validateBlueskyMedia(
        post.media,
        config
      );

      limits = {
        maxLength:
          settings.max_graphemes,

        maxBytes:
          settings.max_text_bytes,

        countLength:
          graphemeCount,

        autoSplit:
          settings.auto_split_text,
      };
      break;

    case "mastodon": {
      const mastodonLimits =
        getMastodonFallbackLimits(config);

      validateMastodonMedia(
        post.media,
        config,
        mastodonLimits
      );

      const segments =
        prepareMastodonText(
          post,
          config,
          mastodonLimits
        );

      return segments.map(
        (text, index) => ({
          index,

          text,

          graphemes:
            graphemeCount(text),

          bytes:
            utf8ByteCount(text),

          mastodonCharacters:
            mastodonCharacterCount(
              text,
              mastodonLimits.charactersPerUrl
            ),

          mediaCount:
            index === 0
              ? post.media.length
              : 0,
        })
      );
    }

    default:
      throw new Error(
        "Unsupported preview platform."
      );
  }

  const segments = expandPosts(
    post.posts,
    limits
  );

  // Permit media-only entries.

  if (!segments.length && post.media.length) {
    segments.push("");
  }

  // Preserve the original Threads scheduler's
  // restriction on media and multiple text segments.

  if (
    post.platform === "threads" &&
    post.media.length &&
    segments.length > 1
  ) {
    throw new Error(
      "Threads media entries currently support one text segment."
    );
  }

  return segments.map((text, index) => ({
    index,
    text,
    graphemes: graphemeCount(text),
    bytes: utf8ByteCount(text),
    mediaCount:
      index === 0
        ? post.media.length
        : 0,
  }));
}

// ==================================================
// RESULT HELPERS
// ==================================================

function createResult(
  status,
  publishedSegments = 0,
  extra = {}
) {
  return {
    status,
    publishedSegments,
    ...extra,
  };
}

function normalizePublishedRecord(
  value,
  index,
  platform,
  timestamp
) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error(
      "Adapter returned an invalid publication reference."
    );
  }

  const record = {
    index,
    posted_at: timestamp,
  };

  // Store only recognized publication identifiers.
  // Never persist arbitrary API response objects.

  for (const key of [
    "id",
    "uri",
    "cid",
  ]) {
    if (
      typeof value[key] === "string" &&
      value[key].trim()
    ) {
      record[key] = value[key];
    }
  }

  if (platform === "bluesky") {
    if (!record.uri || !record.cid) {
      throw new Error(
        "Bluesky did not return a URI and CID."
      );
    }
  } else if (!record.id) {
    throw new Error(
      "Platform did not return a publication ID."
    );
  }

  return record;
}

// ==================================================
// ERROR MESSAGE HANDLING
// ==================================================

function safeErrorMessage(
  error,
  env
) {
  const message =
    error instanceof Error
      ? error.message
      : "Unknown publication error.";

  return redact(message, env)
    .slice(0, 500);
}

// ==================================================
// PROCESS INDIVIDUAL PUBLICATION
// ==================================================

export async function processPublication({
  task,
  config,
  options,
  registry,
  logger,
  env = process.env,
  clock = () => new Date(),
}) {
  const {
    item,
    document,
    platform,
    accountId,
  } = task;

  const state = getPlatformState(
    item,
    platform
  );

  const settings =
    config.scheduler.scheduler;

  const timestamp = () =>
    clock().toISOString();

  const persist = () =>
    saveQueueFile(document, {
      dryRun: options.dryRun,
    });

  const assertAllowed = () =>
    assertPublishingAllowed({
      scheduledAt: task.scheduledAt,
      settings,
      options,
      now: clock(),
    });

  const enabled = isPlatformEnabled(
    accountId,
    platform,
    config
  );

  // ------------------------------------------
  // Interrupted publication recovery
  // ------------------------------------------

  if (state.status === "publishing") {
    logger.warn(
      `${task.taskId}: interrupted publication requires verification.`
    );

    if (!options.dryRun && enabled.enabled) {
      markInterruptedPublication(
        item,
        platform,
        clock()
      );

      persist();
    }

    return createResult("uncertain");
  }

  if (state.status !== "queued") {
    return createResult("skipped");
  }

  // ------------------------------------------
  // Initial scheduling decision
  // ------------------------------------------

  const decision = evaluateSchedule({
    scheduledAt: task.scheduledAt,
    settings,
    options,
    now: clock(),
  });

  // ------------------------------------------
  // Dry-run mode
  // ------------------------------------------

  // Dry runs validate selected queued content,
  // including future and disabled platforms.
  // They never call an adapter or load credentials.

  if (options.dryRun) {
    try {
      const post = validatePlatformPost(
        item,
        platform,
        config
      );

      const preview = createOfflinePreview(
        post,
        config
      );

      logger.section(
        `DRY RUN: ${task.taskId}`
      );

      logger.info(`Account: ${accountId}`);

      logger.info(
        `Scheduled: ${task.scheduledAt.toISOString()}`
      );

      logger.info(
        `Platform enabled: ${enabled.enabled}`
      );

      logger.info(
        `Scheduling decision: ${decision.status}`
      );

      logger.info(
        `Prepared segments: ${preview.length}`
      );

      for (const segment of preview) {
        logger.info(
          `Segment ${segment.index + 1}: ` +
          `${segment.graphemes} graphemes, ` +
          `${segment.bytes} bytes, ` +
          `${segment.mediaCount} attachments`
        );

        if (
          platform === "mastodon" &&
          Number.isInteger(segment.mastodonCharacters)
        ) {
          logger.info(
            `Estimated Mastodon character count: ` +
            `${segment.mastodonCharacters}`
          );
        }

        logger.info(
          segment.text || "[Media-only post]"
        );
      }

      if (platform === "mastodon") {
        logger.info(
          "Mastodon preview uses fallback instance limits."
        );
      }

      return createResult(
        "previewed",
        0,
        {
          previewedSegments:
            preview.length,

          schedulingDecision:
            decision.status,

          platformEnabled:
            enabled.enabled,
        }
      );

    } catch (error) {
      logger.error(
        `${task.taskId}: ` +
        safeErrorMessage(error, env)
      );

      return createResult("error");
    }
  }

  if (
    task.platform === "instagram" &&
    env.INSTAGRAM_PUBLISHING_ENABLED !== "true"
  ) {
    logger.info(
      `Instagram publishing disabled: ${task.id}`
    );

    return createResult("disabled", 0, {
      reason: "instagram_runtime_disabled",
    });
  }

  // ------------------------------------------
  // Live platform enablement
  // ------------------------------------------

  if (!enabled.enabled) {
    logger.info(
      `${task.taskId}: ${enabled.reason}`
    );

    return createResult("disabled");
  }

  if (!decision.eligible) {
    if (decision.status === "missed") {
      clearPublicationErrors(state);

      updatePlatformState(
        item,
        platform,
        "missed",
        {
          missed_at: timestamp(),
          missed_reason: decision.reason,
        }
      );

      persist();

      logger.warn(
        `${task.taskId}: ${decision.reason}`
      );
    }

    return createResult(decision.status);
  }

  // Do not change a queued entry if its adapter
  // has not yet been installed.

  let adapter;

  try {
    adapter = getAdapter(
      registry,
      platform
    );
  } catch {
    logger.error(
      `${task.taskId}: publishing adapter unavailable.`
    );

    return createResult("unavailable");
  }

  // ------------------------------------------
  // Publication progress tracking
  // ------------------------------------------

  let started = false;
  let attempted = false;
  let publishedCount = 0;

  let failurePhase = "validation";

  try {
    const post = validatePlatformPost(
      item,
      platform,
      config
    );

    assertAllowed();

    failurePhase = "authentication";

    const credentials = getCredentials(
      accountId,
      platform,
      config,
      env
    );

    failurePhase = "preparation";

    // Adapter preparation may authenticate
    // and upload media, but must never publish.

    const prepared = await adapter.prepare({
      post,
      credentials,
      config,
      logger,
      assertAllowed,
    });

    if (
      !Array.isArray(prepared) ||
      !prepared.length
    ) {
      throw new Error(
        "Adapter returned no publication segments."
      );
    }

    assertAllowed();

    // ----------------------------------------
    // Start tracked publication
    // ----------------------------------------

    clearPublicationErrors(state);

    updatePlatformState(
      item,
      platform,
      "publishing",
      {
        publishing_started_at:
          timestamp(),

        published_posts: [],
      }
    );

    started = true;

    persist();

    failurePhase = "publication";

    for (
      const [index, segment]
      of prepared.entries()
    ) {
      assertAllowed();

      state.pending_publication = {
        index,

        attempted_at: timestamp(),

        ...(
          ["threads", "instagram"].includes(platform) &&
          typeof segment.creationId === "string"
            ? {
                creation_id: segment.creationId,
              }
            : {}
        ),

        ...(
          platform === "mastodon" &&
          typeof segment.idempotencyKey === "string"
            ? {
                idempotency_key:
                  segment.idempotencyKey,
              }
            : {}
        ),
      };

      // Save intent before the remote request.

      persist();

      assertAllowed();

      attempted = true;

      const reference =
        await adapter.publishSegment({
          post,
          credentials,
          config,
          logger,

          segment,
          index,

          root:
            state.published_posts[0] ??
            null,

          previous:
            state.published_posts.at(-1) ??
            null,

          assertAllowed,
        });

      const record =
        normalizePublishedRecord(
          reference,
          index,
          platform,
          timestamp()
        );

      state.published_posts.push(record);

      publishedCount += 1;

      delete state.pending_publication;

      attempted = false;

      // Save the successful segment immediately.

      persist();

      logger.success(
        `${task.taskId}: published segment ` +
        `${index + 1}/${prepared.length}.`
      );
    }

    // ----------------------------------------
    // Complete publication
    // ----------------------------------------

    updatePlatformState(
      item,
      platform,
      "posted",
      {
        posted_at: timestamp(),
        posted_account: accountId,
      }
    );

    delete state.publishing_started_at;
    delete state.pending_publication;

    persist();

    logger.success(
      `${task.taskId}: publication completed.`
    );

    return createResult(
      "posted",
      publishedCount
    );

  } catch (error) {
    // A filesystem failure must halt execution.
    // Otherwise additional posts could be published
    // without reliable local records.

    if (error instanceof PersistenceError) {
      throw error;
    }

    // Preparation and publication errors may
    // originate from remote APIs. Avoid storing
    // arbitrary remote response contents.

    const safeMessage = safeErrorMessage(
  error,
  env
);

const message =
  failurePhase === "preparation"
    ? `Platform preparation failed: ${safeMessage}`
    : failurePhase === "publication" &&
      !(error instanceof SchedulingError)
      ? `Publication request failed: ${safeMessage}`
      : safeMessage;

// Log additional sanitized diagnostic information.

logger.error(
  `${task.taskId}: Failure phase: ${failurePhase}`
);

if (error?.name) {
  logger.error(
    `Error type: ${error.name}`
  );
}

if (Number.isInteger(error?.status)) {
  logger.error(
    `HTTP status: ${error.status}`
  );
}

if (Number.isInteger(error?.apiCode)) {
  logger.error(
    `API error code: ${error.apiCode}`
  );
}

if (typeof error?.kind === "string") {
  logger.error(
    `Error category: ${error.kind}`
  );
}

    // ----------------------------------------
    // Uncertain publication
    // ----------------------------------------

    if (attempted) {
      updatePlatformState(
        item,
        platform,
        "uncertain",
        {
          uncertain_at: timestamp(),
          error_at: timestamp(),
          error: message,
        }
      );

    // ----------------------------------------
    // Partial publication
    // ----------------------------------------

    } else if (publishedCount > 0) {
      updatePlatformState(
        item,
        platform,
        "partial",
        {
          partial_at: timestamp(),
          error_at: timestamp(),
          error: message,
        }
      );

      delete state.pending_publication;

    // ----------------------------------------
    // Window closed before publication
    // ----------------------------------------

    } else if (error instanceof SchedulingError) {
      if (started) {
        delete state.publishing_started_at;
        delete state.pending_publication;
        delete state.published_posts;
      }

      if (error.decision.status === "missed") {
        clearPublicationErrors(state);

        updatePlatformState(
          item,
          platform,
          "missed",
          {
            missed_at: timestamp(),
            missed_reason:
              error.decision.reason,
          }
        );
      } else {
        updatePlatformState(
          item,
          platform,
          "queued"
        );
      }

      persist();

      logger.warn(
        `${task.taskId}: ${error.decision.reason}`
      );

      return createResult(
        state.status === "queued"
          ? "deferred"
          : state.status,
        0
      );

    // ----------------------------------------
    // Definite pre-publication failure
    // ----------------------------------------

    } else {
      if (started) {
        delete state.publishing_started_at;
        delete state.pending_publication;
        delete state.published_posts;
      }

      updatePlatformState(
        item,
        platform,
        "error",
        {
          error_at: timestamp(),
          error: message,
        }
      );
    }

    persist();

    logger.error(
      `${task.taskId}: ${state.status}. ${message}`
    );

    return createResult(
      state.status,
      publishedCount
    );
  }
}
