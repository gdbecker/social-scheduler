
import path from "node:path";
import { pathToFileURL } from "node:url";

import {
  loadConfig,
} from "./shared/config.mjs";

import {
  getRuntimeOptions,
  isInsidePublishingWindow,
} from "./shared/scheduling.mjs";

import {
  loadQueue,
} from "./shared/storage.mjs";

import {
  createLogger,
} from "./shared/logger.mjs";

import {
  buildPublicationTasks,
} from "./shared/queue.mjs";

import {
  processPublication,
} from "./shared/publication.mjs";

import {
  createProductionRegistry,
  listRegisteredPlatforms,
} from "./platforms/index.mjs";

// ==================================================
// EXECUTION SUMMARY
// ==================================================

export function createSummary() {
  return {
    files: 0,
    tasks: 0,

    posted: 0,
    publishedSegments: 0,

    previewed: 0,
    previewedSegments: 0,

    future: 0,
    deferred: 0,
    disabled: 0,
    skipped: 0,
    missed: 0,

    error: 0,
    partial: 0,
    uncertain: 0,
    unavailable: 0,

    fileErrors: 0,
    queueErrors: 0,
  };
}

export function hasExecutionErrors(
  summary
) {
  return (
    summary.error > 0 ||
    summary.partial > 0 ||
    summary.uncertain > 0 ||
    summary.unavailable > 0 ||
    summary.fileErrors > 0 ||
    summary.queueErrors > 0
  );
}

// ==================================================
// SAFE PUBLICATION POLICY
// ==================================================

function validatePublicationPolicy(
  config
) {
  const policy =
    config.scheduler.publication;

  // These are the only publication policies
  // implemented in the current engine version.

  if (
    policy.save_progress !== true ||
    policy.record_published_segments !== true ||
    policy.retry_uncertain_publications !== false ||
    policy.retry_partial_publications !== false ||
    policy.mark_interrupted_publications_uncertain !== true
  ) {
    throw new Error(
      "Unsupported publication policy. " +
      "Progress tracking must remain enabled " +
      "and automatic partial/uncertain retries disabled."
    );
  }
}

// ==================================================
// CENTRAL SCHEDULER
// ==================================================

export async function runScheduler({
  config = loadConfig(),

  env = process.env,

  options = getRuntimeOptions(
    config,
    env
  ),

  registry = createProductionRegistry(),

  queueLoader = loadQueue,

  clock = () => new Date(),

  logger = createLogger({
    timezone:
      config.scheduler.scheduler.timezone,

    env,
  }),
} = {}) {
  const summary = createSummary();

  const settings =
    config.scheduler.scheduler;

  validatePublicationPolicy(config);

  logger.section(
    "Social Scheduler"
  );

  logger.runtime();

  logger.info(
    `Dry run: ${options.dryRun}`
  );

  logger.info(
    `Manual run: ${options.manualRun}`
  );

  logger.info(
    `Allow late posts: ${options.allowLatePosts}`
  );

  logger.info(
    `Maximum lateness: ${options.maxLatenessMinutes} minutes`
  );

  logger.info(
    `Target platform: ${options.targetPlatform ?? "all"}`
  );

  logger.info(
    `Target account: ${options.targetAccount ?? "all"}`
  );

  logger.info(
    `Target post ID: ${options.targetPostId ?? "all"}`
  );

  const registered =
    listRegisteredPlatforms(registry);

  logger.info(
    `Registered adapters: ${
      registered.join(", ") || "none"
    }`
  );

  // ------------------------------------------
  // Global publishing window safeguard
  // ------------------------------------------

  if (
    !options.dryRun &&
    !options.manualRun &&
    !isInsidePublishingWindow(
      settings,
      clock()
    )
  ) {
    logger.info(
      "Outside the permitted publishing windows. Exiting."
    );

    logger.summary(summary);

    return summary;
  }

  // ------------------------------------------
  // Load queue files
  // ------------------------------------------

  const {
    documents,
    errors: fileErrors,
  } = queueLoader(config);

  summary.files = documents.length;

  summary.fileErrors = fileErrors.length;

  for (const error of fileErrors) {
    logger.error(
      `Queue file error: ${error.filePath}. ${error.message}`
    );
  }

  // Fail closed during live publishing if
  // any queue file cannot be read.
  //
  // Otherwise duplicate IDs or publication
  // history might be hidden in unreadable files.

  if (
    summary.fileErrors > 0 &&
    !options.dryRun
  ) {
    logger.error(
      "Live publishing blocked by unreadable queue files."
    );

    logger.summary(summary);

    return summary;
  }

  // ------------------------------------------
  // Build publication tasks
  // ------------------------------------------

  const {
    tasks,
    errors: queueErrors,
    targets,
  } = buildPublicationTasks(
    documents,
    config,
    options
  );

  summary.tasks = tasks.length;

  summary.queueErrors = queueErrors.length;

  for (const error of queueErrors) {
    logger.error(
      `Invalid queue entry: ` +
      `${error.postId ?? "unknown"} ` +
      `(${error.platform ?? "shared content"}). ` +
      error.message
    );
  }

  logger.info(
    `Queue files loaded: ${summary.files}`
  );

  logger.info(
    `Publication tasks discovered: ${summary.tasks}`
  );

  if (
    targets.postId &&
    tasks.length === 0
  ) {
    logger.warn(
      "No queued or interrupted tasks matched the requested post ID."
    );
  }

  if (!tasks.length) {
    logger.info(
      "No publication tasks to process."
    );
  }

  // ------------------------------------------
  // Sequential task processing
  // ------------------------------------------

  for (
    const [index, task]
    of tasks.entries()
  ) {
    // Prevent new live tasks from starting
    // after the publishing window closes.

    if (
      !options.dryRun &&
      !options.manualRun &&
      !isInsidePublishingWindow(
        settings,
        clock()
      )
    ) {
      const remaining =
        tasks.length - index;

      summary.deferred += remaining;

      logger.warn(
        `Publishing window closed. ` +
        `${remaining} remaining tasks deferred.`
      );

      break;
    }

    logger.info(
      `Processing ${index + 1}/${tasks.length}: ` +
      task.taskId
    );

    const result = await processPublication({
      task,
      config,
      options,
      registry,
      logger,
      env,
      clock,
    });

    if (
      !Object.hasOwn(
        summary,
        result.status
      )
    ) {
      throw new Error(
        `Unexpected publication result: ${result.status}`
      );
    }

    summary[result.status] += 1;

    summary.publishedSegments +=
      result.publishedSegments ?? 0;

    summary.previewedSegments +=
      result.previewedSegments ?? 0;
  }

  // ------------------------------------------
  // Final execution summary
  // ------------------------------------------

  logger.section(
    "Social Scheduler Summary"
  );

  logger.summary(summary);

  if (hasExecutionErrors(summary)) {
    logger.warn(
      "Execution completed with issues requiring review."
    );
  } else {
    logger.success(
      "Execution completed successfully."
    );
  }

  return summary;
}

// ==================================================
// COMMAND-LINE ENTRY POINT
// ==================================================

async function main() {
  const config = loadConfig();

  // Command-line execution defaults to a dry run.
  //
  // A future publishing workflow must explicitly
  // provide DRY_RUN=false to enable live publication.

  const env = {
    ...process.env,

    DRY_RUN:
      process.env.DRY_RUN ?? "true",
  };

  const options = getRuntimeOptions(
    config,
    env
  );

  const logger = createLogger({
    timezone:
      config.scheduler.scheduler.timezone,

    env,
  });

  try {
    const summary = await runScheduler({
      config,
      env,
      options,
      logger,
    });

    if (hasExecutionErrors(summary)) {
      process.exitCode = 1;
    }

  } catch (error) {
    logger.error(
      "Scheduler encountered a fatal error."
    );

    logger.error(
      error instanceof Error
        ? error.message
        : "Unknown scheduler failure."
    );

    logger.error(
      "Review queue files and publication history before retrying."
    );

    process.exitCode = 1;
  }
}

// ==================================================
// EXECUTE ONLY WHEN RUN DIRECTLY
// ==================================================

const executedDirectly =
  Boolean(process.argv[1]) &&
  import.meta.url ===
    pathToFileURL(
      path.resolve(process.argv[1])
    ).href;

if (executedDirectly) {
  main().catch(() => {
    console.error(
      "Scheduler initialization failed. Check configuration files."
    );

    process.exitCode = 1;
  });
}
