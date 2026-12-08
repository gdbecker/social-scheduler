
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

import {
  ROOT_DIR,
  loadConfig,
  isPlainObject,
} from "../shared/config.mjs";

import {
  resolveAccount,
} from "../shared/accounts.mjs";

import {
  parseScheduledAt,
} from "../shared/scheduling.mjs";

import {
  validateUniversalPost,
  resolvePlatformPost,
} from "../shared/validation.mjs";

import {
  writeJsonAtomic,
} from "../shared/storage.mjs";

// ==================================================
// CONFIGURATION
// ==================================================

const config = loadConfig();

const BANK_DIR = path.join(
  ROOT_DIR,
  "bank"
);

const SUPPORTED_PLATFORMS = [
  "threads",
  "bluesky",
  "mastodon",
];

// ==================================================
// COMMAND-LINE OPTIONS
// ==================================================

function parseArguments(args) {
  let apply = false;

  let platforms = [
    ...SUPPORTED_PLATFORMS,
  ];

  for (const arg of args) {
    if (arg === "--apply") {
      apply = true;
      continue;
    }

    if (arg.startsWith("--platforms=")) {
      platforms = [
        ...new Set(
          arg
            .slice("--platforms=".length)
            .split(",")
            .map((value) =>
              value.trim().toLowerCase()
            )
            .filter(Boolean)
        ),
      ];

      continue;
    }

    throw new Error(
      `Unknown argument: ${arg}`
    );
  }

  if (!platforms.length) {
    throw new Error(
      "At least one platform is required."
    );
  }

  for (const platform of platforms) {
    if (
      !SUPPORTED_PLATFORMS.includes(
        platform
      )
    ) {
      throw new Error(
        `Unsupported platform: ${platform}`
      );
    }
  }

  return {
    apply,
    platforms,
  };
}

const options = parseArguments(
  process.argv.slice(2)
);

// ==================================================
// FILE DISCOVERY
// ==================================================

function discoverJsonFiles(directory) {
  const info = fs.lstatSync(directory);

  if (
    info.isSymbolicLink() ||
    !info.isDirectory()
  ) {
    throw new Error(
      `Invalid bank directory: ${directory}`
    );
  }

  const files = [];

  const entries = fs.readdirSync(
    directory,
    {
      withFileTypes: true,
    }
  );

  for (const entry of entries) {
    const fullPath = path.join(
      directory,
      entry.name
    );

    // Do not follow symbolic links.

    if (entry.isSymbolicLink()) {
      throw new Error(
        `Symbolic link encountered: ${fullPath}`
      );
    }

    if (entry.isDirectory()) {
      files.push(
        ...discoverJsonFiles(fullPath)
      );

      continue;
    }

    if (
      entry.isFile() &&
      path.extname(entry.name)
        .toLowerCase() === ".json"
    ) {
      files.push(fullPath);
    }
  }

  return files.sort();
}

// ==================================================
// PUBLICATION HISTORY PROTECTION
// ==================================================

const HISTORY_FIELDS = [
  "posted_at",
  "posted_account",
  "publishing_started_at",
  "published_posts",
  "pending_publication",
  "threads_posts",
  "threads_post_id",
  "threads_creation_id",
  "bluesky_posts",
  "bluesky_uri",
  "bluesky_cid",
  "mastodon_posts",
  "mastodon_post_id",
  "creation_id",
  "post_id",
  "uri",
  "cid",
  "error",
  "error_at",
  "missed_at",
  "missed_reason",
  "partial_at",
  "uncertain_at",
];

function hasPublicationEvidence(item) {
  return HISTORY_FIELDS.some((field) => {
    const value = item[field];

    if (Array.isArray(value)) {
      return value.length > 0;
    }

    return (
      value !== undefined &&
      value !== null &&
      value !== ""
    );
  });
}

// ==================================================
// CREATE PLATFORM CONFIGURATION
// ==================================================

function createPlatformStates(platforms) {
  const states = {};

  for (const platform of platforms) {
    states[platform] = {
      status: "queued",
    };

    if (platform === "mastodon") {
      states[platform].visibility =
        "public";
    }
  }

  return states;
}

// ==================================================
// VALIDATE CONTENT STRUCTURE
// ==================================================

function validateBankEntry(item) {
  validateUniversalPost(
    item,
    config
  );

  for (const platform of
    Object.keys(item.platforms)
  ) {
    const resolved =
      resolvePlatformPost(
        item,
        platform,
        config
      );

    if (!Array.isArray(resolved.posts)) {
      throw new Error(
        "Posts must be an array."
      );
    }

    if (
      resolved.posts.some(
        (text) =>
          typeof text !== "string" ||
          !text.trim()
      )
    ) {
      throw new Error(
        "Text segments must be nonempty strings."
      );
    }

    if (!Array.isArray(resolved.media)) {
      throw new Error(
        "Media must be an array."
      );
    }

    if (!Array.isArray(resolved.alt)) {
      throw new Error(
        "Alt text must be an array."
      );
    }

    if (
      resolved.alt.some(
        (text) => typeof text !== "string"
      )
    ) {
      throw new Error(
        "Alt descriptions must be strings."
      );
    }

    if (
      resolved.alt.length > 0 &&
      resolved.alt.length !==
        resolved.media.length
    ) {
      throw new Error(
        "Legacy alt array must match media count."
      );
    }

    if (
      resolved.posts.length === 0 &&
      resolved.media.length === 0
    ) {
      throw new Error(
        "Entry contains neither text nor media."
      );
    }
  }
}

// ==================================================
// CONVERT ONE CONTENT ENTRY
// ==================================================

function convertEntry(item) {
  if (!isPlainObject(item)) {
    throw new Error(
      "Content entry must be an object."
    );
  }

  // ------------------------------------------
  // Already converted
  // ------------------------------------------

  if (
    Object.hasOwn(item, "platforms")
  ) {
    if (
      Object.hasOwn(item, "status")
    ) {
      throw new Error(
        "Entry contains both legacy status and universal platforms."
      );
    }

    validateBankEntry(item);

    return {
      item,
      converted: false,
    };
  }

  // ------------------------------------------
  // Legacy publication protection
  // ------------------------------------------

  if (item.status !== "queued") {
    throw new Error(
      `Legacy status must be queued; found ${item.status}.`
    );
  }

  if (hasPublicationEvidence(item)) {
    throw new Error(
      "Legacy entry contains possible publication history."
    );
  }

  if (
    typeof item.id !== "string" ||
    !item.id.trim()
  ) {
    throw new Error(
      "Missing or invalid content ID."
    );
  }

  parseScheduledAt(
    item.scheduled_at
  );

  // Preserve existing account routing,
  // while resolving any legacy aliases.

  const account = resolveAccount(
    item.account,
    config
  ).id;

  // Remove the legacy status field.
  // Preserve all other content metadata.

  const {
    status: legacyStatus,
    ...content
  } = structuredClone(item);

  const converted = {
    ...content,

    account,

    media: content.media ?? [],

    alt: content.alt ?? [],

    platforms: createPlatformStates(
      options.platforms
    ),
  };

  // Remove empty legacy history fields
  // that are unnecessary in new content.

  for (const field of HISTORY_FIELDS) {
    delete converted[field];
  }

  validateBankEntry(converted);

  return {
    item: converted,
    converted: true,
  };
}

// ==================================================
// BUILD CONVERSION PLAN
// ==================================================

function buildConversionPlan() {
  if (!fs.existsSync(BANK_DIR)) {
    throw new Error(
      `Content bank not found: ${BANK_DIR}`
    );
  }

  const files =
    discoverJsonFiles(BANK_DIR);

  const plan = [];

  const errors = [];

  const warnings = [];

  const seenIds = new Map();

  const stats = {
    filesScanned: files.length,
    filesToConvert: 0,
    filesUnchanged: 0,
    entriesScanned: 0,
    entriesConverted: 0,
    entriesAlreadyConverted: 0,
    platformStatesCreated: 0,
  };

  let example = null;

  for (const filePath of files) {
    const relativePath = path.relative(
      BANK_DIR,
      filePath
    );

    try {
      const original = fs.readFileSync(
        filePath,
        "utf8"
      );

      const entries = JSON.parse(
        original
      );

      if (!Array.isArray(entries)) {
        throw new Error(
          "JSON file must contain a single array."
        );
      }

      const convertedEntries = [];

      let changed = false;

      let convertedCount = 0;

      let fileHasErrors = false;

      for (
        const [index, entry]
        of entries.entries()
      ) {
        stats.entriesScanned += 1;

        try {
          const result =
            convertEntry(entry);

          convertedEntries.push(
            result.item
          );

          const id = result.item.id;

          const location =
            `${relativePath} [${index}]`;

          // Duplicate IDs are warnings in the
          // bank, since it is not the active queue.

          if (seenIds.has(id)) {
            warnings.push(
              `Duplicate ID "${id}": ` +
              `${seenIds.get(id)} and ${location}`
            );
          } else {
            seenIds.set(
              id,
              location
            );
          }

          if (result.converted) {
            changed = true;

            convertedCount += 1;

            stats.entriesConverted += 1;

            stats.platformStatesCreated +=
              options.platforms.length;

            if (!example) {
              example = {
                file: relativePath,
                before: entry,
                after: result.item,
              };
            }

          } else {
            stats.entriesAlreadyConverted += 1;
          }

        } catch (error) {
          fileHasErrors = true;

          errors.push(
            `${relativePath} [${index}] ` +
            `(${entry?.id ?? "unknown ID"}): ` +
            error.message
          );
        }
      }

      // Do not plan an incomplete file.

      if (fileHasErrors) {
        continue;
      }

      if (changed) {
        plan.push({
          filePath,
          relativePath,
          original,
          entries: convertedEntries,
          convertedCount,
        });

        stats.filesToConvert += 1;

      } else {
        stats.filesUnchanged += 1;
      }

    } catch (error) {
      errors.push(
        `${relativePath}: ${error.message}`
      );
    }
  }

  return {
    plan,
    errors,
    warnings,
    stats,
    example,
  };
}

// ==================================================
// DISPLAY PREVIEW
// ==================================================

function displayPlan(result) {
  const {
    plan,
    errors,
    warnings,
    stats,
    example,
  } = result;

  console.log("");
  console.log("Social Scheduler");
  console.log("Content Bank Converter");
  console.log("==============================");

  console.log(
    `Mode: ${options.apply ? "APPLY" : "PREVIEW"}`
  );

  console.log(
    `Platforms: ${options.platforms.join(", ")}`
  );

  console.log(
    `Bank: ${BANK_DIR}`
  );

  console.log("");

  console.table(stats);

  if (plan.length) {
    console.log("");
    console.log("Files to convert:");
    console.log("------------------------------");

    for (const file of plan) {
      console.log(
        `${file.relativePath} ` +
        `(${file.convertedCount} entries)`
      );
    }
  }

  if (example) {
    console.log("");
    console.log("Example conversion:");
    console.log("------------------------------");

    console.log(
      `File: ${example.file}`
    );

    console.log("");
    console.log("BEFORE:");

    console.log(
      JSON.stringify(
        example.before,
        null,
        2
      )
    );

    console.log("");
    console.log("AFTER:");

    console.log(
      JSON.stringify(
        example.after,
        null,
        2
      )
    );
  }

  if (warnings.length) {
    console.log("");
    console.log(
      `Warnings: ${warnings.length}`
    );

    for (const warning of warnings) {
      console.warn(
        `WARNING: ${warning}`
      );
    }
  }

  if (errors.length) {
    console.log("");
    console.log(
      `Errors: ${errors.length}`
    );

    for (const error of errors) {
      console.error(
        `ERROR: ${error}`
      );
    }
  }
}

// ==================================================
// CREATE BACKUPS
// ==================================================

function createBackups(plan) {
  const backupRoot = path.join(
    os.homedir(),
    "scheduler-backups"
  );

  fs.mkdirSync(
    backupRoot,
    {
      recursive: true,
      mode: 0o700,
    }
  );

  // Create a unique backup directory
  // outside the public repository.

  const backupDirectory =
    fs.mkdtempSync(
      path.join(
        backupRoot,
        "bank-conversion-"
      )
    );

  for (const file of plan) {
    const backupPath = path.join(
      backupDirectory,
      file.relativePath
    );

    fs.mkdirSync(
      path.dirname(backupPath),
      {
        recursive: true,
        mode: 0o700,
      }
    );

    fs.writeFileSync(
      backupPath,
      file.original,
      {
        encoding: "utf8",
        flag: "wx",
        mode: 0o600,
      }
    );
  }

  return backupDirectory;
}

// ==================================================
// APPLY CONVERSION
// ==================================================

function applyConversion(plan) {
  // Verify files have not changed since
  // the conversion plan was built.

  for (const file of plan) {
    const current =
      fs.readFileSync(
        file.filePath,
        "utf8"
      );

    if (current !== file.original) {
      throw new Error(
        `File changed during conversion: ${file.relativePath}`
      );
    }
  }

  // Back up every affected file before
  // modifying any of the originals.

  const backupDirectory =
    createBackups(plan);

  console.log("");
  console.log(
    `Original files backed up to: ${backupDirectory}`
  );

  let completed = 0;

  try {
    for (const file of plan) {
      const current =
        fs.readFileSync(
          file.filePath,
          "utf8"
        );

      if (current !== file.original) {
        throw new Error(
          `File changed during conversion: ${file.relativePath}`
        );
      }

      writeJsonAtomic(
        file.filePath,
        file.entries
      );

      completed += 1;

      console.log(
        `Converted: ${file.relativePath}`
      );
    }

  } catch (error) {
    console.error("");
    console.error(
      `Conversion stopped after ${completed} file(s).`
    );

    console.error(
      `Original files are available at: ${backupDirectory}`
    );

    throw error;
  }

  console.log("");
  console.log("==============================");

  console.log(
    `Conversion complete: ${completed} file(s).`
  );

  console.log(
    `Backups: ${backupDirectory}`
  );

  console.log(
    "No files were moved into the publishing queue."
  );

  console.log(
    "No social media requests were made."
  );
}

// ==================================================
// MAIN EXECUTION
// ==================================================

function main() {
  const result =
    buildConversionPlan();

  displayPlan(result);

  if (result.errors.length) {
    throw new Error(
      "Conversion blocked. Resolve reported errors first."
    );
  }

  if (!result.plan.length) {
    console.log("");
    console.log(
      "No legacy content requires conversion."
    );

    return;
  }

  if (!options.apply) {
    console.log("");
    console.log(
      "Preview only. No files were modified."
    );

    console.log(
      "Add --apply to perform the conversion."
    );

    return;
  }

  applyConversion(result.plan);
}

try {
  main();

} catch (error) {
  console.error("");
  console.error(
    error instanceof Error
      ? error.message
      : "Unknown conversion error."
  );

  process.exitCode = 1;
}
