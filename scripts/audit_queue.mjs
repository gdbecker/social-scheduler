
import {
  loadConfig,
} from "./shared/config.mjs";

import {
  loadQueue,
} from "./shared/storage.mjs";

import {
  validateUniversalPost,
  validateUniquePostIds,
  resolvePlatformPost,
} from "./shared/validation.mjs";

import {
  isPlatformEnabled,
} from "./shared/accounts.mjs";

const config = loadConfig();

const {
  documents,
  errors,
} = loadQueue(config);

if (errors.length) {
  for (const error of errors) {
    console.error(
      error.filePath,
      error.message
    );
  }

  process.exitCode = 1;

} else {
  validateUniquePostIds(documents);

  const counts = new Map();

  const attention = [];

  let contentEntries = 0;
  let invalidEntries = 0;

  for (const document of documents) {
    for (const item of document.items) {
      contentEntries += 1;

      try {
        const validated =
          validateUniversalPost(
            item,
            config
          );

        for (const platform of
          validated.platforms
        ) {
          const post =
            resolvePlatformPost(
              item,
              platform,
              config
            );

          const state =
            item.platforms[platform];

          const key =
            `${post.accountId}:${platform}`;

          if (!counts.has(key)) {
            counts.set(key, {
              account: post.accountId,
              platform,
              enabled:
                isPlatformEnabled(
                  post.accountId,
                  platform,
                  config
                ).enabled,

              queued: 0,
              posted: 0,
              missed: 0,
              error: 0,
              partial: 0,
              uncertain: 0,
              publishing: 0,
            });
          }

          counts.get(key)[state.status] += 1;

          if (
            [
              "error",
              "partial",
              "uncertain",
              "publishing",
            ].includes(state.status)
          ) {
            attention.push({
              id: item.id,
              account: post.accountId,
              platform,
              status: state.status,
            });
          }

          if (
            state.status === "queued" &&
            (
              Date.now() -
              post.scheduledAt.getTime()
            ) / 60_000 >
              config.scheduler.scheduler
                .max_lateness_minutes
          ) {
            attention.push({
              id: item.id,
              account: post.accountId,
              platform,
              status: "overdue queued",
            });
          }
        }

      } catch (error) {
        invalidEntries += 1;

        console.error(
          `${item?.id ?? "unknown"}: ${error.message}`
        );
      }
    }
  }

  console.log("");
  console.log("Social Scheduler Queue Audit");
  console.log("==============================");

  console.log(
    `Queue files: ${documents.length}`
  );

  console.log(
    `Content entries: ${contentEntries}`
  );

  console.log(
    `Invalid entries: ${invalidEntries}`
  );

  console.table(
    [...counts.values()]
  );

  if (attention.length) {
    console.log("");
    console.log(
      "Publications requiring attention"
    );

    console.table(attention);
  } else {
    console.log(
      "No unresolved publication states found."
    );
  }

  if (invalidEntries) {
    process.exitCode = 1;
  }
}
