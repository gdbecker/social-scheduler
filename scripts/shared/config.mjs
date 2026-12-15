
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ==================================================
// REPOSITORY PATHS
// ==================================================

export const ROOT_DIR = fileURLToPath(
  new URL("../../", import.meta.url)
);

export const CONFIG_DIR = path.join(
  ROOT_DIR,
  "config"
);

export const SUPPORTED_PLATFORMS =
  Object.freeze([
    "threads",
    "bluesky",
    "mastodon",
    "instagram",
  ]);

export const PUBLICATION_STATUSES = Object.freeze([
  "queued",
  "publishing",
  "posted",
  "missed",
  "error",
  "partial",
  "uncertain",
]);

// ==================================================
// JSON LOADING
// ==================================================

export function readJson(filePath) {
  try {
    const contents = fs.readFileSync(
      filePath,
      "utf8"
    );

    return JSON.parse(contents);

  } catch (error) {
    throw new Error(
      `Unable to load JSON file: ${filePath}.`,
      { cause: error }
    );
  }
}

export function isPlainObject(value) {
  return (
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    (
      Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null
    )
  );
}

// ==================================================
// PATH RESOLUTION
// ==================================================

export function resolveRepositoryPath(relativePath) {
  if (
    typeof relativePath !== "string" ||
    !relativePath.trim()
  ) {
    throw new Error("Invalid repository path.");
  }

  if (
    path.isAbsolute(relativePath) ||
    relativePath.includes("\\") ||
    relativePath.split("/").includes("..")
  ) {
    throw new Error(
      "Path must be relative to the repository."
    );
  }

  const resolved = path.resolve(
    ROOT_DIR,
    relativePath
  );

  const relative = path.relative(
    ROOT_DIR,
    resolved
  );

  if (
    relative === ".." ||
    relative.startsWith(`..${path.sep}`) ||
    path.isAbsolute(relative)
  ) {
    throw new Error(
      "Path resolves outside the repository."
    );
  }

  return resolved;
}

// ==================================================
// VALIDATION HELPERS
// ==================================================

function requireObject(value, label) {
  if (!isPlainObject(value)) {
    throw new Error(
      `${label} must be an object.`
    );
  }
}

function requireBoolean(value, label) {
  if (typeof value !== "boolean") {
    throw new Error(
      `${label} must be a boolean.`
    );
  }
}

function requirePositiveNumber(value, label) {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(
      `${label} must be a positive number.`
    );
  }
}

export function timeToMinutes(value) {
  if (
    typeof value !== "string" ||
    !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)
  ) {
    throw new Error(
      "Time must use HH:MM format."
    );
  }

  const [hours, minutes] =
    value.split(":").map(Number);

  return hours * 60 + minutes;
}

// ==================================================
// SCHEDULER CONFIGURATION
// ==================================================

export function validateSchedulerConfig(config) {
  requireObject(config, "Scheduler configuration");

  if (config.schema_version !== 1) {
    throw new Error(
      "Unsupported scheduler schema version."
    );
  }

  requireObject(config.scheduler, "scheduler");
  requireObject(config.paths, "paths");
  requireObject(config.platforms, "platforms");
  requireObject(config.publication, "publication");

  const scheduler = config.scheduler;

  if (
    typeof scheduler.timezone !== "string" ||
    !scheduler.timezone.trim()
  ) {
    throw new Error("A timezone is required.");
  }

  try {
    new Intl.DateTimeFormat("en-US", {
      timeZone: scheduler.timezone,
    });
  } catch {
    throw new Error(
      "Invalid scheduler timezone."
    );
  }

  requirePositiveNumber(
    scheduler.max_lateness_minutes,
    "max_lateness_minutes"
  );

  requirePositiveNumber(
    scheduler.request_timeout_ms,
    "request_timeout_ms"
  );

  if (
    scheduler.processing_mode !== "sequential"
  ) {
    throw new Error(
      "Only sequential processing is currently supported."
    );
  }

  const windows = scheduler.publishing_windows;

  if (!Array.isArray(windows) || !windows.length) {
    throw new Error(
      "At least one publishing window is required."
    );
  }

  let previousEnd = -1;

  for (const window of windows) {
    requireObject(window, "Publishing window");

    if (
      typeof window.name !== "string" ||
      !window.name.trim()
    ) {
      throw new Error(
        "Publishing windows require a name."
      );
    }

    const start = timeToMinutes(window.start);
    const end = timeToMinutes(window.end);

    if (start >= end || start < previousEnd) {
      throw new Error(
        `Invalid or overlapping publishing window: ${window.name}`
      );
    }

    previousEnd = end;
  }

  resolveRepositoryPath(config.paths.posts);
  resolveRepositoryPath(config.paths.media);

  if (
    resolveRepositoryPath(config.paths.posts) ===
    resolveRepositoryPath(config.paths.media)
  ) {
    throw new Error(
      "Posts and media directories must be different."
    );
  }

  for (const platform of SUPPORTED_PLATFORMS) {
    const settings = config.platforms[platform];

    requireObject(
      settings,
      `Platform configuration: ${platform}`
    );

    requireBoolean(
      settings.enabled,
      `${platform}.enabled`
    );

    requireBoolean(
      settings.auto_split_text,
      `${platform}.auto_split_text`
    );

    if (
      !Array.isArray(settings.supported_media_types) ||
      settings.supported_media_types.some(
        (type) => !["image", "video"].includes(type)
      )
    ) {
      throw new Error(
        `Invalid media configuration: ${platform}`
      );
    }
  }

  const numericSettings = {
    threads: [
      "max_text_length",
      "max_media_items",
    ],
    bluesky: [
      "max_graphemes",
      "max_text_bytes",
      "max_media_items",
    ],
    mastodon: [
      "fallback_max_text_length",
      "fallback_max_media_items",
    ],
  };

  for (
    const [platform, fields]
    of Object.entries(numericSettings)
  ) {
    for (const field of fields) {
      const value =
        config.platforms[platform][field];

      if (!Number.isInteger(value) || value <= 0) {
        throw new Error(
          `${platform}.${field} must be a positive integer.`
        );
      }
    }
  }

  for (const field of [
    "save_progress",
    "record_published_segments",
    "retry_uncertain_publications",
    "retry_partial_publications",
    "mark_interrupted_publications_uncertain",
  ]) {
    requireBoolean(
      config.publication[field],
      `publication.${field}`
    );
  }

  const instagramSettings =
    config.platforms.instagram;

  if (
    typeof instagramSettings.enabled !==
      "boolean" ||
    instagramSettings.max_text_length !== 2200 ||
    instagramSettings.max_media_items !== 10 ||
    instagramSettings.auto_split_text !== false
  ) {
    throw new Error(
      "Invalid Instagram publishing configuration."
    );
  }

  for (const field of [
    "media_poll_interval_ms",
    "media_poll_timeout_ms",
  ]) {
    if (
      !Number.isSafeInteger(
        instagramSettings[field]
      ) ||
      instagramSettings[field] <= 0
    ) {
      throw new Error(
        `Invalid Instagram setting: ${field}`
      );
    }
  }

  if (
    instagramSettings.media_poll_interval_ms <
      60000 ||
    instagramSettings.media_poll_timeout_ms >
      300000
  ) {
    throw new Error(
      "Instagram polling exceeds the supported profile."
    );
  }

  return config;
}

// ==================================================
// ACCOUNT CONFIGURATION
// ==================================================

export function validateAccountConfig(
  config,
  schedulerConfig
) {
  requireObject(config, "Account configuration");

  if (config.schema_version !== 1) {
    throw new Error(
      "Unsupported account schema version."
    );
  }

  requireObject(config.accounts, "accounts");
  requireObject(config.aliases, "aliases");

  const accounts = config.accounts;

  if (
    !Object.hasOwn(
      accounts,
      schedulerConfig.scheduler.default_account
    )
  ) {
    throw new Error(
      "Default account is not configured."
    );
  }

  for (
    const [alias, target]
    of Object.entries(config.aliases)
  ) {
    if (!Object.hasOwn(accounts, target)) {
      throw new Error(
        `Invalid account alias: ${alias}`
      );
    }

    if (Object.hasOwn(accounts, alias)) {
      throw new Error(
        `Account alias conflicts with an account: ${alias}`
      );
    }
  }

  const requiredFields = {
    threads: [
      "user_id_env",
      "access_token_env",
    ],
    bluesky: [
      "identifier_env",
      "app_password_env",
    ],
    mastodon: [
      "instance_url_env",
      "access_token_env",
    ],
    instagram: [
      "user_id_env",
      "username_env",
      "access_token_env",
    ],
  };

  for (
    const [accountName, account]
    of Object.entries(accounts)
  ) {
    requireObject(account, accountName);

    requireBoolean(
      account.enabled,
      `${accountName}.enabled`
    );

    if (
      typeof account.display_name !== "string" ||
      !account.display_name.trim()
    ) {
      throw new Error(
        `Missing display name: ${accountName}`
      );
    }

    requireObject(
      account.platforms,
      `${accountName}.platforms`
    );

    for (
      const [platform, settings]
      of Object.entries(account.platforms)
    ) {
      if (!SUPPORTED_PLATFORMS.includes(platform)) {
        throw new Error(
          `Unknown platform: ${platform}`
        );
      }

      requireObject(settings, platform);

      requireBoolean(
        settings.enabled,
        `${accountName}.${platform}.enabled`
      );

      const fields = requiredFields[platform];

      if (!Array.isArray(fields)) {
        throw new Error(
          `Missing account validation rules for platform: ${platform}`
        );
      }

      for (const field of fields) {
        const value = settings[field];

        if (
          typeof value !== "string" ||
          !/^[A-Z][A-Z0-9_]*$/.test(value)
        ) {
          throw new Error(
            `Invalid environment variable reference: ${accountName}.${platform}.${field}`
          );
        }
      }
    }
  }

  return config;
}

// ==================================================
// LOAD COMPLETE CONFIGURATION
// ==================================================

export function loadConfig() {
  const scheduler = validateSchedulerConfig(
    readJson(
      path.join(CONFIG_DIR, "scheduler.json")
    )
  );

  const accounts = validateAccountConfig(
    readJson(
      path.join(CONFIG_DIR, "accounts.json")
    ),
    scheduler
  );

  return {
    scheduler,
    accounts,
  };
}
