
import fs from "node:fs";
import path from "node:path";

import {
  randomUUID,
} from "node:crypto";

import {
  pathToFileURL,
} from "node:url";

import {
  ROOT_DIR,
  loadConfig,
} from "../shared/config.mjs";

import {
  loadQueue,
  writeJsonAtomic,
} from "../shared/storage.mjs";

import {
  redact,
} from "../shared/logger.mjs";

import {
  createDateRange,
} from "./date_range.mjs";

import {
  collectPublications,
} from "./collect_publications.mjs";

import {
  CSV_COLUMNS,
  buildAnalyticsRow,
  createEmptyObservation,
} from "./metrics.mjs";

import {
  toCsv,
} from "./csv.mjs";

import {
  createThreadsAnalyticsAdapter,
} from "./platforms/threads.mjs";

import {
  createBlueskyAnalyticsAdapter,
} from "./platforms/bluesky.mjs";

import {
  createMastodonAnalyticsAdapter,
} from "./platforms/mastodon.mjs";

import {
  createInstagramAnalyticsAdapter,
} from "./platforms/instagram.mjs";

import {
  buildQualityReport,
  createProgressReporter,
  printQualityReport,
} from "./reporting.mjs";

// ==================================================
// ANALYTICS CONFIGURATION
// ==================================================

// Additive fields retain schema v1 for existing consumers.
export const ANALYTICS_SCHEMA_VERSION = 1;
export const ANALYTICS_EXPORT_COLUMNS = CSV_COLUMNS;

const DEFAULT_OUTPUT_DIRECTORY =
  path.join(ROOT_DIR, "analytics");

// ==================================================
// COMMAND-LINE ARGUMENTS
// ==================================================

export function parseArguments(args = []) {
  const options = {
    platform: "all",

    account: "all",

    theme: null,

    series: null,

    preview: false,

    offline: false,

    quiet: false,

    help: false,
  };

  const seen = new Set();

  for (const argument of args) {
    const separator =
      argument.indexOf("=");

    const name =
      separator === -1
        ? argument
        : argument.slice(0, separator);

    const value =
      separator === -1
        ? undefined
        : argument.slice(separator + 1);

    if (seen.has(name)) {
      throw new Error(
        `Duplicate argument: ${name}`
      );
    }

    seen.add(name);

    switch (name) {
      case "--days":
        if (
          typeof value !== "string" ||
          !/^\d+$/.test(value)
        ) {
          throw new Error(
            "--days requires a positive integer."
          );
        }

        options.days = Number(value);
        break;

      case "--from":
        options.from = value ?? "";
        break;

      case "--to":
        options.to = value ?? "";
        break;

      case "--platform":
        if (!value?.trim()) {
          throw new Error(
            "--platform requires a value."
          );
        }

        options.platform =
          value.trim().toLowerCase();

        break;

      case "--account":
        if (!value?.trim()) {
          throw new Error(
            "--account requires a value."
          );
        }

        options.account =
          value.trim();

        break;

      case "--theme":
        if (!value?.trim()) {
          throw new Error(
            "--theme requires a value."
          );
        }

        options.theme =
          value.trim();

        break;

      case "--series":
        if (!value?.trim()) {
          throw new Error(
            "--series requires a value."
          );
        }

        options.series =
          value.trim();

        break;

      case "--preview":
      case "--offline":
      case "--quiet":
      case "--help":
        if (value !== undefined) {
          throw new Error(
            `${name} does not accept a value.`
          );
        }

        options[name.slice(2)] = true;
        break;

      default:
        throw new Error(
          `Unknown argument: ${name}`
        );
    }
  }

  return options;
}

// ==================================================
// EXPORT FILE NAMING
// ==================================================

function safeFilenamePart(value) {
  return String(value)
    .replace(
      /[^a-zA-Z0-9_-]/g,
      "_"
    );
}

export function createExportFilename({
  range,

  filters,

  collectedAt,

  uniqueId =
    randomUUID().slice(0, 8),
}) {
  const timestamp =
    collectedAt.replace(/[:.]/g, "-");

  const platform =
    filters.platform === "all"
      ? "social"
      : filters.platform;

  const parts = [
    safeFilenamePart(platform),

    safeFilenamePart(
      filters.account
    ),
  ];

  if (filters.theme) {
    parts.push(
      "theme",

      safeFilenamePart(
        filters.theme
      ).slice(0, 32)
    );
  }

  if (filters.series) {
    parts.push(
      "series",

      safeFilenamePart(
        filters.series
      ).slice(0, 32)
    );
  }

  parts.push(
    range.from,

    "to",

    range.to,

    "collected",

    timestamp,

    safeFilenamePart(uniqueId)
  );

  return parts.join("_");
}

// ==================================================
// PLATFORM OBSERVATION COLLECTION
// ==================================================

export function createObservationCollector({
  env = process.env,

  fetchImpl = globalThis.fetch,
} = {}) {
  const adapters = new Map([
    [
      "threads",

      createThreadsAnalyticsAdapter({
        env,
        fetchImpl,
      }),
    ],

    [
      "bluesky",

      createBlueskyAnalyticsAdapter({
        fetchImpl,
      }),
    ],

    [
      "mastodon",

      createMastodonAnalyticsAdapter({
        env,
        fetchImpl,
      }),
    ],

    [
      "instagram",

      createInstagramAnalyticsAdapter({
        env,
        fetchImpl,
      }),
    ],
  ]);

  return async function collectObservation(
    publication,
    context
  ) {
    // Explicit offline mode and previews
    // never contact social media APIs.

    if (
      context.options.offline ||
      context.options.preview
    ) {
      return createEmptyObservation();
    }

    const adapter =
      adapters.get(
        publication.platform
      );

    if (!adapter) {
      return {
        ...createEmptyObservation(),

        error:
          "adapter_not_implemented",
      };
    }

    return adapter.collect(
      publication,
      context
    );
  };
}

// Retain the original exported function
// for compatibility with existing callers.

export async function collectObservation(
  publication,
  context
) {
  const collector =
    createObservationCollector();

  return collector(
    publication,
    context
  );
}


// ==================================================
// BUILD ANALYTICS EXPORT
// ==================================================

export async function buildAnalyticsExport({
  config = loadConfig(),

  options = {},

  now = new Date(),

  queueLoader = loadQueue,

  observationCollector =
    createObservationCollector(),

  observationClock,

  onProgress = null,
} = {}) {
  if (
    !(now instanceof Date) ||
    !Number.isFinite(now.getTime())
  ) {
    throw new Error(
      "Invalid analytics collection time."
    );
  }

  const collectedAt =
    now.toISOString();

  const range =
    createDateRange({
      days: options.days,
      from: options.from,
      to: options.to,

      now,

      timeZone:
        config.scheduler.scheduler.timezone,
    });

  const queue =
    queueLoader(config);

  // Do not silently create an incomplete
  // dataset when a queue file cannot be read.

  if (queue.errors.length > 0) {
    throw new Error(
      "Analytics export blocked: " +
      `${queue.errors.length} queue file(s) ` +
      "could not be loaded."
    );
  }

  const discovery =
    collectPublications({
      documents:
        queue.documents,

      config,

      range,

      platform:
        options.platform ?? "all",

      account:
        options.account ?? "all",

      theme:
        options.theme ?? null,

      series:
        options.series ?? null,
    });

  const rows = [];

  const warnings = [
    ...discovery.warnings,
  ];

  // Process observations sequentially.
  // This will help us manage API requests
  // and rate limits in future milestones.

  for (const publication of
    discovery.publications
  ) {
    let observation;

    try {
      observation =
        options.offline || options.preview
          ? createEmptyObservation()
          : await observationCollector(
          publication,
          {
            config,

            options,

            collectedAt,
          }
        );

      if (
        !observation ||
        typeof observation !== "object" ||
        Array.isArray(observation)
      ) {
        throw new Error(
          "Invalid analytics observation."
        );
      }

    } catch {
      observation = {
        ...createEmptyObservation(),

        status: "error",

        error:
          "Platform collection failed.",
      };

      warnings.push({
        contentId:
          publication.contentId,

        platform:
          publication.platform,

        remoteReference:
          publication.remoteReference,

        reason:
          "observation_collection_failed",
      });
    }

    if (publication.platform === "instagram") {
      const diagnostic = observation.diagnostic;
      if (diagnostic && ["account_verification", "media_metadata", "insights"].includes(diagnostic.stage)) {
        warnings.push({
          contentId: publication.contentId,
          platform: "instagram",
          remoteReference: publication.remoteReference,
          reason: "instagram_collection_diagnostic",
          stage: diagnostic.stage,
          httpStatus: Number.isInteger(diagnostic.httpStatus) ? diagnostic.httpStatus : null,
          apiCode: Number.isInteger(diagnostic.apiCode) ? diagnostic.apiCode : null,
        });
      }
      for (const [metric, reason] of Object.entries(observation.metricIssues ?? {})) {
        warnings.push({ contentId: publication.contentId, platform: "instagram",
          remoteReference: publication.remoteReference, reason: "instagram_metric_unavailable", metric, detail: reason });
      }
    }

    const observedAt =
      observationClock
        ? observationClock().toISOString()
        : collectedAt;

    rows.push(
      buildAnalyticsRow({
        publication,

        observation,

        config,

        collectedAt:
          observedAt,
      })
    );

    if (typeof onProgress === "function") {
      onProgress({
        completed:
          rows.length,

        total:
          discovery.publications.length,

        platform:
          publication.platform,

        status:
          rows.at(-1).collection_status,
      });
    }
  }

  const collectionCounts = {
    not_collected: 0,
    success: 0,
    partial: 0,
    unavailable: 0,
    error: 0,
  };

  for (const row of rows) {
    collectionCounts[
      row.collection_status
    ] += 1;
  }

  const byPlatform =
    Object.create(null);

  const byAccount =
    Object.create(null);

  for (const row of rows) {
    byPlatform[row.platform] =
      (byPlatform[row.platform] ?? 0) + 1;

    byAccount[row.account] =
      (byAccount[row.account] ?? 0) + 1;
  }

  return {
    schema_version:
      ANALYTICS_SCHEMA_VERSION,

    collected_at:
      collectedAt,

    collection_mode:
      options.offline || options.preview
        ? "offline"
        : "live",

    date_range:
      range,

    filters:
      discovery.filters,

    summary: {
      ...discovery.stats,

      exportedRows:
        rows.length,

      collectionCounts,

      byPlatform,

      byAccount,
    },

    quality_report:
      buildQualityReport(rows),

    warnings,

    rows,
  };
}

// ==================================================
// WRITE EXPORT FILES
// ==================================================

export function writeAnalyticsExport(
  snapshot,
  {
    outputDirectory =
      DEFAULT_OUTPUT_DIRECTORY,
  } = {}
) {
  const exportDirectory =
    path.join(
      outputDirectory,
      "exports"
    );

  const snapshotDirectory =
    path.join(
      outputDirectory,
      "snapshots"
    );

  fs.mkdirSync(
    exportDirectory,
    {
      recursive: true,
      mode: 0o700,
    }
  );

  fs.mkdirSync(
    snapshotDirectory,
    {
      recursive: true,
      mode: 0o700,
    }
  );

  const filename =
    createExportFilename({
      range:
        snapshot.date_range,

      filters:
        snapshot.filters,

      collectedAt:
        snapshot.collected_at,
    });

  const csvPath =
    path.join(
      exportDirectory,
      `${filename}.csv`
    );

  const snapshotPath =
    path.join(
      snapshotDirectory,
      `${filename}.json`
    );

  if (
    fs.existsSync(csvPath) ||
    fs.existsSync(snapshotPath)
  ) {
    throw new Error(
      "Analytics export already exists."
    );
  }

  const csv = toCsv(
    snapshot.rows,

    ANALYTICS_EXPORT_COLUMNS,

    {
      spreadsheetSafe: true,
      includeBom: false,
    }
  );

  // Preserve the structured observation first.

  writeJsonAtomic(
    snapshotPath,
    snapshot
  );

  // Refuse to overwrite an existing CSV.

  fs.writeFileSync(
    csvPath,
    csv,
    {
      encoding: "utf8",
      flag: "wx",
      mode: 0o600,
    }
  );

  return {
    csvPath,
    snapshotPath,
  };
}

// ==================================================
// COMMAND OUTPUT
// ==================================================

function printHelp() {
  console.log(`
Social Scheduler Analytics

Usage:
  npm run analytics:export -- [options]

Options:
  --days=21
  --from=YYYY-MM-DD
  --to=YYYY-MM-DD
  --platform=all|threads|bluesky|mastodon|instagram
  --account=all|ACCOUNT_ID
  --theme=THEME
  --series=SERIES
  --quiet
  --preview
  --offline
  --help

Examples:
  npm run analytics:export -- --days=7
  npm run analytics:export -- --days=21 --platform=threads
  npm run analytics:export -- --from=2027-01-04 --to=2027-01-24
  npm run analytics:export -- --days=14 --preview
  npm run analytics:export -- --days=21 --series=home_systems_record
  npm run analytics:export -- --days=30 --theme=workplace_productivity
  npm run analytics:export -- --days=21 --quiet

Theme and series filters match queue metadata exactly,
ignoring capitalization and surrounding whitespace.

Use --quiet to suppress intermediate progress messages.
The final export summary is still displayed.

Live analytics is available for Threads, Bluesky, Mastodon, and Instagram.
Bluesky public reads do not require authentication.
Threads, Mastodon, and Instagram require configured analytics credentials.
Use --offline to export without API requests.
Use --preview to inspect the queue without API requests or file writes.
`);
}

function printSummary(snapshot) {
  console.log("");
  console.log("Social Scheduler Analytics");
  console.log("==============================");

  console.log(
    `Mode: ${snapshot.collection_mode}`
  );

  console.log(
    `Date range: ${snapshot.date_range.from}` +
    ` through ${snapshot.date_range.to}`
  );

  console.log(
    `Timezone: ${snapshot.date_range.timeZone}`
  );

  console.log(
    `Platform: ${snapshot.filters.platform}`
  );

  console.log(
    `Account: ${snapshot.filters.account}`
  );

  console.log(
    `Theme: ${snapshot.filters.theme ?? "all"}`
  );

  console.log(
    `Series: ${snapshot.filters.series ?? "all"}`
  );

  console.log("");

  console.table({
    contentEntries:
      snapshot.summary.contentEntriesScanned,

    remoteRecords:
      snapshot.summary.remoteRecordsScanned,

    exportedRows:
      snapshot.summary.exportedRows,

    outsideDateRange:
      snapshot.summary.outsideDateRange,

    missingReference:
      snapshot.summary.missingReference,

    missingTimestamp:
      snapshot.summary.missingTimestamp,

    missingHistory:
      snapshot.summary.missingHistory,

    duplicateReference:
      snapshot.summary.duplicateReference,

    invalidEntries:
      snapshot.summary.invalidEntries,

    invalidRecords:
      snapshot.summary.invalidRecords,

    warnings:
      snapshot.warnings.length,

    excludedByMetadataFilter:
      snapshot.summary.excludedByMetadataFilter,


  });

  console.log("");
  console.log("Rows by platform:");

  console.table(
    snapshot.summary.byPlatform
  );

  console.log("");
  console.log("Rows by account:");

  console.table(
    snapshot.summary.byAccount
  );

  console.log("");
  console.log("Collection status:");

  console.table(
    snapshot.summary.collectionCounts
  );

  if (snapshot.warnings.length) {
    console.log("");
    console.log("Discovery and collection warnings:");

    for (const warning of
      snapshot.warnings.slice(0, 20)
    ) {
      console.warn(
        redact(
          [
            warning.contentId ?? "unknown",
            warning.platform ?? "unknown",
            warning.reason,
          ].join(" | ")
        )
      );
    }

    if (snapshot.warnings.length > 20) {
      console.log(
        "Additional warnings are retained " +
        "in the JSON snapshot when exported."
      );
    }
  }

  if (
    snapshot.collection_mode === "live"
  ) {
    printQualityReport(
      snapshot.quality_report
    );
  }
}

// ==================================================
// CLI EXECUTION
// ==================================================

async function main() {
  const options =
    parseArguments(
      process.argv.slice(2)
    );

  if (options.help) {
    printHelp();
    return;
  }

  const showProgress =
    !options.quiet &&
    !options.preview &&
    !options.offline;

  if (showProgress) {
    console.log(
      "Collecting social media analytics..."
    );

    console.log(
      "Publication history will not be modified."
    );
  }

  const snapshot =
    await buildAnalyticsExport({
      options,

      observationClock:
        options.offline || options.preview
          ? undefined
          : () => new Date(),

      onProgress:
        showProgress
          ? createProgressReporter({
              interval: 10,
            })
          : null,
    });

  printSummary(snapshot);

  if (options.preview) {
    console.log("");
    console.log(
      "Preview only. No files were written."
    );

    return;
  }

  const files =
    writeAnalyticsExport(snapshot);

  console.log("");
  console.log("Analytics export complete.");

  console.log(
    `CSV: ${files.csvPath}`
  );

  console.log(
    `Snapshot: ${files.snapshotPath}`
  );

  console.log("");
  if (
    snapshot.collection_mode === "offline"
  ) {
    console.log(
      "Offline export: no API metrics requested."
    );

  } else {
    console.log(
      "Live analytics collection enabled for " +
      "Threads, Bluesky, Mastodon, and Instagram."
    );

    const counts =
      snapshot.summary.collectionCounts;

    if (
      counts.error > 0 ||
      counts.unavailable > 0 ||
      counts.partial > 0
    ) {
      console.warn(
        "Some observations are incomplete. " +
        "Review collection_status and collection_error."
      );
    }
  }

  console.log(
    "No publication history was modified."
  );
}

// ==================================================
// DIRECT EXECUTION CHECK
// ==================================================

const isDirectExecution =
  process.argv[1] &&
  import.meta.url ===
    pathToFileURL(
      path.resolve(process.argv[1])
    ).href;

if (isDirectExecution) {
  main().catch((error) => {
    console.error(
      redact(
        error instanceof Error
          ? error.message
          : "Unknown analytics export error."
      )
    );

    process.exitCode = 1;
  });
}
