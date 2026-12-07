
import {
  SUPPORTED_PLATFORMS,
} from "./config.mjs";

import {
  resolveAccount,
} from "./accounts.mjs";

import {
  validateUniversalPost,
  resolvePlatformPost,
  validateUniquePostIds,
} from "./validation.mjs";

// ==================================================
// TARGET FILTER VALIDATION
// ==================================================

export function normalizeTargets(
  options,
  config
) {
  const platform =
    options.targetPlatform ?? "all";

  const requestedAccount =
    options.targetAccount ?? "all";

  const postId =
    options.targetPostId ?? null;

  if (
    platform !== "all" &&
    !SUPPORTED_PLATFORMS.includes(platform)
  ) {
    throw new Error(
      `Invalid target platform: ${platform}`
    );
  }

  const accountId =
    requestedAccount === "all"
      ? "all"
      : resolveAccount(
          requestedAccount,
          config
        ).id;

  if (
    postId !== null &&
    (
      typeof postId !== "string" ||
      !postId.trim()
    )
  ) {
    throw new Error(
      "Invalid target post ID."
    );
  }

  return {
    platform,
    accountId,
    postId,
  };
}

// ==================================================
// PUBLICATION TASK CREATION
// ==================================================

export function buildPublicationTasks(
  documents,
  config,
  options
) {
  // Duplicate IDs are treated as a queue-wide error.
  // Do not publish ambiguous content.

  validateUniquePostIds(documents);

  const targets = normalizeTargets(
    options,
    config
  );

  const tasks = [];
  const errors = [];

  for (const document of documents) {
    for (
      const [itemIndex, item]
      of document.items.entries()
    ) {
      if (
        targets.postId !== null &&
        item?.id !== targets.postId
      ) {
        continue;
      }

      let validated;

      try {
        validated = validateUniversalPost(
          item,
          config
        );
      } catch (error) {
        errors.push({
          filePath: document.filePath,
          itemIndex,
          postId: item?.id ?? null,
          platform: null,
          message: error.message,
        });

        continue;
      }

      if (
        targets.accountId !== "all" &&
        validated.accountId !== targets.accountId
      ) {
        continue;
      }

      for (
        const platform
        of validated.platforms
      ) {
        if (
          targets.platform !== "all" &&
          platform !== targets.platform
        ) {
          continue;
        }

        const state = item.platforms[platform];

        // Historical states are not new tasks.
        // Interrupted publications are included
        // for manual-recovery handling.

        if (
          state.status !== "queued" &&
          state.status !== "publishing"
        ) {
          continue;
        }

        try {
          const resolved = resolvePlatformPost(
            item,
            platform,
            config
          );

          tasks.push({
            id: item.id,

            taskId:
              `${item.id}:${platform}`,

            accountId:
              resolved.accountId,

            platform,

            scheduledAt:
              resolved.scheduledAt,

            document,
            item,
            state,
          });

        } catch (error) {
          errors.push({
            filePath:
              document.filePath,

            itemIndex,
            postId: item.id,
            platform,
            message: error.message,
          });
        }
      }
    }
  }

  // Earliest publication first.
  // Stable secondary ordering for equal times.

  tasks.sort((a, b) => {
    const timeDifference =
      a.scheduledAt.getTime() -
      b.scheduledAt.getTime();

    if (timeDifference !== 0) {
      return timeDifference;
    }

    return a.taskId.localeCompare(b.taskId);
  });

  return {
    tasks,
    errors,
    targets,
  };
}
