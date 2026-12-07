
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

import {
  readJson,
  isPlainObject,
  resolveRepositoryPath,
  PUBLICATION_STATUSES,
} from "./config.mjs";

// ==================================================
// STORAGE ERROR TYPES
// ==================================================

export class PersistenceError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "PersistenceError";
  }
}

// ==================================================
// RECURSIVE JSON DISCOVERY
// ==================================================

export function discoverJsonFiles(directory) {
  if (!fs.existsSync(directory)) {
    return [];
  }

  const rootStat = fs.lstatSync(directory);

  if (
    rootStat.isSymbolicLink() ||
    !rootStat.isDirectory()
  ) {
    throw new Error(
      "Queue directory must be a real directory."
    );
  }

  const files = [];

  function walk(currentDirectory) {
    const entries = fs.readdirSync(
      currentDirectory,
      {
        withFileTypes: true,
      }
    );

    for (const entry of entries) {
      const fullPath = path.join(
        currentDirectory,
        entry.name
      );

      // Never follow symbolic links.

      if (entry.isSymbolicLink()) {
        continue;
      }

      if (entry.isDirectory()) {
        walk(fullPath);
        continue;
      }

      if (
        entry.isFile() &&
        entry.name.endsWith(".json")
      ) {
        files.push(fullPath);
      }
    }
  }

  walk(directory);

  return files.sort();
}

// ==================================================
// LOAD INDIVIDUAL QUEUE FILE
// ==================================================

export function loadQueueFile(filePath) {
  const items = readJson(filePath);

  if (!Array.isArray(items)) {
    throw new Error(
      "Queue file must contain a JSON array."
    );
  }

  return {
    filePath,
    items,
  };
}

// ==================================================
// LOAD COMPLETE CONTENT QUEUE
// ==================================================

export function loadQueue(config) {
  const directory = resolveRepositoryPath(
    config.scheduler.paths.posts
  );

  const files = discoverJsonFiles(
    directory
  );

  const documents = [];
  const errors = [];

  for (const filePath of files) {
    try {
      documents.push(
        loadQueueFile(filePath)
      );

    } catch (error) {
      errors.push({
        filePath,
        message: error.message,
      });
    }
  }

  return {
    documents,
    errors,
  };
}

// ==================================================
// ATOMIC JSON PERSISTENCE
// ==================================================

export function writeJsonAtomic(
  filePath,
  value
) {
  const directory = path.dirname(
    filePath
  );

  const filename = path.basename(
    filePath
  );

  const temporaryPath = path.join(
    directory,
    `.${filename}.${randomUUID()}.tmp`
  );

  let fileDescriptor;

  try {
    fileDescriptor = fs.openSync(
      temporaryPath,
      "wx",
      0o600
    );

    fs.writeFileSync(
      fileDescriptor,
      `${JSON.stringify(value, null, 2)}\n`,
      "utf8"
    );

    fs.fsyncSync(fileDescriptor);

    fs.closeSync(fileDescriptor);
    fileDescriptor = undefined;

    fs.renameSync(
      temporaryPath,
      filePath
    );

  } catch (error) {
    if (fileDescriptor !== undefined) {
      try {
        fs.closeSync(fileDescriptor);
      } catch {
        // Preserve the original error.
      }
    }

    try {
      fs.rmSync(temporaryPath, {
        force: true,
      });
    } catch {
      // Preserve the original error.
    }

    throw new PersistenceError(
      `Unable to save JSON file: ${filePath}`,
      { cause: error }
    );
  }
}

export function saveQueueFile(
  document,
  {
    dryRun = false,
  } = {}
) {
  if (dryRun) {
    return false;
  }

  if (
    !document ||
    typeof document.filePath !== "string" ||
    !Array.isArray(document.items)
  ) {
    throw new PersistenceError(
      "Invalid queue document."
    );
  }

  writeJsonAtomic(
    document.filePath,
    document.items
  );

  return true;
}

// ==================================================
// PUBLICATION STATE MANAGEMENT
// ==================================================

export function getPlatformState(
  item,
  platform
) {
  if (
    !isPlainObject(item.platforms) ||
    !Object.hasOwn(item.platforms, platform)
  ) {
    throw new Error(
      `Missing platform state: ${platform}`
    );
  }

  const state = item.platforms[platform];

  if (!isPlainObject(state)) {
    throw new Error(
      `Invalid platform state: ${platform}`
    );
  }

  return state;
}

export function clearPublicationErrors(state) {
  delete state.error;
  delete state.error_at;
  delete state.missed_at;
  delete state.missed_reason;
  delete state.partial_at;
  delete state.uncertain_at;

  return state;
}

export function updatePlatformState(
  item,
  platform,
  status,
  metadata = {}
) {
  if (!PUBLICATION_STATUSES.includes(status)) {
    throw new Error(
      `Invalid publication status: ${status}`
    );
  }

  if (!isPlainObject(metadata)) {
    throw new Error(
      "Publication metadata must be an object."
    );
  }

  const state = getPlatformState(
    item,
    platform
  );

  // Limit changes to runtime-generated fields.

  const allowedFields = [
    "posted_at",
    "posted_account",
    "publishing_started_at",
    "pending_publication",
    "published_posts",
    "error",
    "error_at",
    "missed_at",
    "missed_reason",
    "partial_at",
    "uncertain_at",
  ];

  for (const key of Object.keys(metadata)) {
    if (!allowedFields.includes(key)) {
      throw new Error(
        `Unsupported publication metadata field: ${key}`
      );
    }
  }

  Object.assign(state, metadata);

  state.status = status;

  return state;
}

// ==================================================
// INTERRUPTED PUBLICATION RECOVERY
// ==================================================

export function markInterruptedPublication(
  item,
  platform,
  now = new Date()
) {
  const state = getPlatformState(
    item,
    platform
  );

  if (state.status !== "publishing") {
    return false;
  }

  updatePlatformState(
    item,
    platform,
    "uncertain",
    {
      uncertain_at: now.toISOString(),

      error_at: now.toISOString(),

      error:
        "Previous publication attempt was interrupted. Verify platform state before retrying.",
    }
  );

  return true;
}
