
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

import {
  ROOT_DIR,
  loadConfig,
  PUBLICATION_STATUSES,
} from "../shared/config.mjs";

import {
  resolveAccount,
} from "../shared/accounts.mjs";

import {
  parseScheduledAt,
} from "../shared/scheduling.mjs";

import {
  discoverJsonFiles,
  loadQueue,
  loadQueueFile,
  writeJsonAtomic,
} from "../shared/storage.mjs";

import {
  validateUniversalPost,
  validatePlatformPost,
  validateUniquePostIds,
} from "../shared/validation.mjs";

// ==================================================
// CONFIGURATION
// ==================================================

const config = loadConfig();

const apply =
  process.env.APPLY_MIGRATION === "true";

const sources = [
  {
    platform: "threads",

    directory: path.resolve(
      process.env.THREADS_REPO_DIR ||
      path.join(
        os.homedir(),
        "GitHub",
        "threads-scheduler"
      )
    ),
  },

  {
    platform: "bluesky",

    directory: path.resolve(
      process.env.BLUESKY_REPO_DIR ||
      path.join(
        os.homedir(),
        "GitHub",
        "bluesky-scheduler"
      )
    ),
  },
];

const migrationTime =
  new Date().toISOString();

const maxLateness =
  config.scheduler.scheduler
    .max_lateness_minutes;

const destinationRoot = path.join(
  ROOT_DIR,
  config.scheduler.paths.posts
);

const merged = new Map();

const warnings = [];

const errors = [];

const stats = {
  sourceEntries: 0,

  mergedEntries: 0,

  queued: 0,

  posted: 0,

  missed: 0,

  error: 0,

  partial: 0,

  uncertain: 0,
};

// ==================================================
// GENERAL HELPERS
// ==================================================

function clone(value) {
  return structuredClone(value);
}

function sameValue(a, b) {
  return JSON.stringify(a) ===
    JSON.stringify(b);
}

function requireString(value, label) {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    throw new Error(
      `Missing or invalid ${label}.`
    );
  }

  return value;
}

function optionalArray(value, label) {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new Error(
      `${label} must be an array.`
    );
  }

  return clone(value);
}

function safeReference(value) {
  return typeof value === "string" &&
    value.trim()
    ? value
    : undefined;
}

// ==================================================
// NORMALIZE LEGACY CONTENT
// ==================================================

function normalizeLegacyContent(
  item
) {
  const id = requireString(
    item.id,
    "content ID"
  );

  const account = resolveAccount(
    item.account,
    config
  ).id;

  const scheduledAt = requireString(
    item.scheduled_at,
    "scheduled timestamp"
  );

  parseScheduledAt(scheduledAt);

  if (!Array.isArray(item.posts)) {
    throw new Error(
      "Legacy posts must be an array."
    );
  }

  if (
    item.posts.some(
      (text) =>
        typeof text !== "string" ||
        !text.trim()
    )
  ) {
    throw new Error(
      "Legacy text segments must be nonempty strings."
    );
  }

  return {
    id,

    account,

    theme:
      item.theme ?? null,

    series:
      item.series ?? null,

    scheduled_at:
      scheduledAt,

    posts:
      clone(item.posts),

    media:
      optionalArray(item.media, "media"),

    alt:
      optionalArray(item.alt, "alt"),
  };
}

// ==================================================
// PRESERVE PLATFORM PUBLICATION HISTORY
// ==================================================

function convertPublishedRecords(
  item,
  platform
) {
  const sourceRecords =
    platform === "threads"
      ? item.threads_posts
      : item.bluesky_posts;

  const records = optionalArray(
    sourceRecords ??
    item.published_posts,

    "publication history"
  );

  return records.map(
    (record, index) => {
      if (
        !record ||
        typeof record !== "object" ||
        Array.isArray(record)
      ) {
        throw new Error(
          "Invalid legacy publication record."
        );
      }

      const converted = {
        index:
          Number.isInteger(record.index)
            ? record.index
            : index,
      };

      if (
        typeof record.posted_at === "string"
      ) {
        converted.posted_at =
          record.posted_at;
      }

      if (platform === "threads") {
        const id = safeReference(
          record.threads_post_id ??
          record.id
        );

        if (id) {
          converted.id = id;
        }

        const creationId =
          safeReference(
            record.threads_creation_id ??
            record.creation_id
          );

        if (creationId) {
          converted.creation_id =
            creationId;
        }

      } else {
        const uri = safeReference(
          record.uri
        );

        const cid = safeReference(
          record.cid
        );

        if (uri) {
          converted.uri = uri;
        }

        if (cid) {
          converted.cid = cid;
        }
      }

      return converted;
    }
  );
}

function convertPlatformState(
  item,
  platform,
  accountId
) {
  const originalStatus =
    item.status;

  if (
    !PUBLICATION_STATUSES.includes(
      originalStatus
    )
  ) {
    throw new Error(
      `Unknown legacy status: ${originalStatus}`
    );
  }

  const publishedRecords =
    convertPublishedRecords(
      item,
      platform
    );

  const state = {
    status: originalStatus,
  };

  if (publishedRecords.length) {
    state.published_posts =
      publishedRecords;
  }

  if (
    typeof item.posted_at === "string"
  ) {
    state.posted_at =
      item.posted_at;

    state.posted_account =
      accountId;
  }

  if (
    typeof item.publishing_started_at === "string"
  ) {
    state.publishing_started_at =
      item.publishing_started_at;
  }

  if (
    typeof item.pending_publication?.index === "number"
  ) {
    state.pending_publication = {
      index:
        item.pending_publication.index,

      ...(
        typeof item.pending_publication.attempted_at === "string"
          ? {
              attempted_at:
                item.pending_publication.attempted_at,
            }
          : {}
      ),

      ...(
        typeof item.pending_publication.creation_id === "string"
          ? {
              creation_id:
                item.pending_publication.creation_id,
            }
          : {}
      ),
    };
  }

  // Avoid copying potentially sensitive
  // raw API errors from old repositories.

  if (
    originalStatus === "error" ||
    originalStatus === "partial" ||
    originalStatus === "uncertain"
  ) {
    state.error =
      "Imported legacy publication requiring review.";
  }

  for (const field of [
    "error_at",
    "partial_at",
    "uncertain_at",
    "missed_at",
  ]) {
    if (
      typeof item[field] === "string"
    ) {
      state[field] = item[field];
    }
  }

  // ------------------------------------------
  // Interrupted publication
  // ------------------------------------------

  if (originalStatus === "publishing") {
    state.status = "uncertain";

    state.uncertain_at =
      migrationTime;

    state.error =
      "Imported interrupted publication. Verify remote status.";

    warnings.push(
      `${item.id}:${platform} imported as uncertain.`
    );
  }

  // ------------------------------------------
  // Suspicious queued publication history
  // ------------------------------------------

  if (
    originalStatus === "queued" &&
    (
      publishedRecords.length ||
      state.posted_at ||
      state.pending_publication ||
      state.publishing_started_at ||
      item.threads_post_id ||
      item.bluesky_uri ||
      item.uri
    )
  ) {
    state.status = "uncertain";

    state.uncertain_at =
      migrationTime;

    state.error =
      "Legacy queued entry contains possible publication history.";

    warnings.push(
      `${item.id}:${platform} has conflicting queued history.`
    );
  }

  // ------------------------------------------
  // Overdue queued content
  // ------------------------------------------

  const scheduledAt =
    parseScheduledAt(
      item.scheduled_at
    );

  const lateness =
    (
      Date.parse(migrationTime) -
      scheduledAt.getTime()
    ) / 60_000;

  if (
    state.status === "queued" &&
    lateness > maxLateness
  ) {
    state.status = "missed";

    state.missed_at =
      migrationTime;

    state.missed_reason =
      "Legacy queued content exceeded the configured maximum lateness during migration.";
  }

  return state;
}

// ==================================================
// MERGE LEGACY CONTENT
// ==================================================

function mergeItem(
  item,
  platform,
  sourceFile
) {
  if (
    !item ||
    typeof item !== "object" ||
    Array.isArray(item)
  ) {
    throw new Error(
      "Invalid legacy queue entry."
    );
  }

  const content =
    normalizeLegacyContent(item);

  const state =
    convertPlatformState(
      item,
      platform,
      content.account
    );

  if (!merged.has(content.id)) {
    merged.set(
      content.id,
      {
        ...content,

        platforms: {
          [platform]: state,
        },
      }
    );

    return;
  }

  const existing =
    merged.get(content.id);

  if (
    existing.account !==
    content.account
  ) {
    throw new Error(
      `Content ID ${content.id} belongs to different accounts.`
    );
  }

  if (
    Object.hasOwn(
      existing.platforms,
      platform
    )
  ) {
    throw new Error(
      `Duplicate ${platform} content ID: ${content.id}`
    );
  }

  // Preserve actual platform differences
  // rather than replacing them.

  for (const field of [
    "scheduled_at",
    "posts",
    "media",
    "alt",
  ]) {
    if (
      !sameValue(
        existing[field],
        content[field]
      )
    ) {
      state[field] =
        clone(content[field]);
    }
  }

  // If media differs, explicitly preserve
  // the corresponding legacy alt array.

  if (Object.hasOwn(state, "media")) {
    state.alt = clone(content.alt);
  }

  for (const field of [
    "theme",
    "series",
  ]) {
    if (
      !sameValue(
        existing[field],
        content[field]
      )
    ) {
      warnings.push(
        `${content.id}: differing ${field} metadata in ${sourceFile}; retained the first source value.`
      );
    }
  }

  existing.platforms[platform] =
    state;
}

// ==================================================
// READ SOURCE REPOSITORIES
// ==================================================

for (const source of sources) {
  const postsRoot = path.join(
    source.directory,
    "posts"
  );

  if (!fs.existsSync(postsRoot)) {
    throw new Error(
      `Source posts directory missing: ${postsRoot}`
    );
  }

  for (const filePath of discoverJsonFiles(
    postsRoot
  )) {
    let document;

    try {
      document =
        loadQueueFile(filePath);

    } catch (error) {
      errors.push(
        `${filePath}: ${error.message}`
      );

      continue;
    }

    for (const item of document.items) {
      stats.sourceEntries += 1;

      try {
        mergeItem(
          item,
          source.platform,
          filePath
        );

      } catch (error) {
        errors.push(
          `${filePath}: ${item?.id ?? "unknown"}: ${error.message}`
        );
      }
    }
  }
}

// ==================================================
// GROUP MIGRATED CONTENT BY ACCOUNT AND MONTH
// ==================================================

function getAccountFolder(accountId) {
  switch (accountId) {
    case "garretts_dev_desk":
      return "garretts-dev-desk";

    case "edge_studio":
      return "edge-studio";

    default:
      throw new Error(
        `Unsupported migration account: ${accountId}`
      );
  }
}

function getMonthName(scheduledAt) {
  const date =
    parseScheduledAt(scheduledAt);

  const parts =
    new Intl.DateTimeFormat(
      "en-US",
      {
        timeZone:
          config.scheduler.scheduler.timezone,

        year: "numeric",
        month: "2-digit",
      }
    ).formatToParts(date);

  const year = parts.find(
    (part) => part.type === "year"
  ).value;

  const month = parts.find(
    (part) => part.type === "month"
  ).value;

  return `${year}_${month}.json`;
}

const outputFiles = new Map();

for (const item of merged.values()) {
  try {
    validateUniversalPost(
      item,
      config
    );

    for (const [platform, state] of
      Object.entries(item.platforms)
    ) {
      stats[state.status] += 1;

      // Validate all still-publishable
      // legacy content and media.

      if (state.status === "queued") {
        validatePlatformPost(
          item,
          platform,
          config
        );
      }
    }

    const folder =
      getAccountFolder(item.account);

    const month =
      getMonthName(item.scheduled_at);

    const filePath = path.join(
      destinationRoot,
      folder,
      "migrated",
      month
    );

    if (!outputFiles.has(filePath)) {
      outputFiles.set(
        filePath,
        []
      );
    }

    outputFiles.get(filePath)
      .push(item);

  } catch (error) {
    errors.push(
      `${item.id}: ${error.message}`
    );
  }
}

// ==================================================
// CHECK EXISTING DESTINATION QUEUE
// ==================================================

const existingQueue =
  loadQueue(config);

for (const error of existingQueue.errors) {
  errors.push(
    `${error.filePath}: ${error.message}`
  );
}

const migrationDocuments = [];

for (const [filePath, items] of
  outputFiles.entries()
) {
  items.sort((a, b) =>
    Date.parse(a.scheduled_at) -
    Date.parse(b.scheduled_at) ||
    a.id.localeCompare(b.id)
  );

  if (fs.existsSync(filePath)) {
    errors.push(
      `Destination already exists: ${filePath}`
    );
  }

  migrationDocuments.push({
    filePath,
    items,
  });
}

try {
  validateUniquePostIds([
    ...existingQueue.documents,
    ...migrationDocuments,
  ]);

} catch (error) {
  errors.push(error.message);
}

stats.mergedEntries =
  merged.size;

// ==================================================
// MIGRATION REPORT
// ==================================================

console.log("");
console.log("Content Migration");
console.log("==============================");

console.log(
  `Mode: ${apply ? "APPLY" : "PREVIEW"}`
);

for (const [key, value] of
  Object.entries(stats)
) {
  console.log(`${key}: ${value}`);
}

console.log(
  `Output files: ${outputFiles.size}`
);

console.log(
  `Warnings: ${warnings.length}`
);

console.log(
  `Errors: ${errors.length}`
);

for (const warning of warnings) {
  console.warn(
    `WARNING: ${warning}`
  );
}

for (const error of errors) {
  console.error(
    `ERROR: ${error}`
  );
}

if (errors.length) {
  throw new Error(
    "Content migration blocked. Resolve reported errors first."
  );
}

// ==================================================
// APPLY MIGRATION
// ==================================================

if (!apply) {
  console.log("");
  console.log(
    "Preview only. No queue files were written."
  );

  console.log(
    "Set APPLY_MIGRATION=true to apply."
  );

} else {
  for (const document of
    migrationDocuments
  ) {
    fs.mkdirSync(
      path.dirname(document.filePath),
      { recursive: true }
    );

    writeJsonAtomic(
      document.filePath,
      document.items
    );

    console.log(
      `Created ${path.relative(ROOT_DIR, document.filePath)}`
    );
  }

  console.log("");
  console.log(
    "Content migration completed."
  );
}
