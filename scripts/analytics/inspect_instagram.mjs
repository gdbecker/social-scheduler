
import path from "node:path";

import {
  pathToFileURL,
} from "node:url";

import {
  createInstagramAnalyticsAdapter,
} from "./platforms/instagram.mjs";

// ==================================================
// ARGUMENTS
// ==================================================

export function parseInstagramInspectArguments(
  args = []
) {
  const options = {
    account:
      "garretts_dev_desk",

    mediaId: null,

    format: null,

    help: false,
  };

  const seen = new Set();

  for (const argument of args) {
    if (argument === "--help") {
      options.help = true;
      continue;
    }

    const match =
      argument.match(
        /^--(account|media-id|format)=(.+)$/
      );

    if (!match || seen.has(match[1])) {
      throw new Error(
        "Invalid Instagram diagnostic argument."
      );
    }

    const [, name, value] =
      match;

    seen.add(name);

    if (name === "account") {
      options.account =
        value.trim();

    } else if (name === "format") {
      options.format = value.trim();
    } else {
      options.mediaId =
        value.trim();
    }
  }

  if (options.help) {
    return options;
  }

  if (
    ![
      "garretts_dev_desk",
      "edge_studio",
    ].includes(options.account)
  ) {
    throw new Error(
      "Unknown Instagram account."
    );
  }

  if (
    !options.mediaId ||
    !/^\d+$/.test(options.mediaId)
  ) {
    throw new Error(
      "Provide a valid published Instagram media ID."
    );
  }

  if (options.format !== null && !["image", "carousel", "reel"].includes(options.format)) {
    throw new Error("--format must be image, carousel or reel.");
  }
  return options;
}

// ==================================================
// CLI
// ==================================================

async function main() {
  const options =
    parseInstagramInspectArguments(
      process.argv.slice(2)
    );

  if (options.help) {
    console.log(`
Instagram Insights Diagnostic

Usage:

  npm run instagram:inspect -- --media-id=MEDIA_ID

Options:

  --account=garretts_dev_desk
  --media-id=MEDIA_ID
  --format=image|carousel|reel  (optional known format; useful for Reels)
  --help

This command retrieves read-only media analytics.
It does not publish content or modify the queue.
    `.trim());

    return;
  }

  const adapter =
    createInstagramAnalyticsAdapter();

  const result =
    await adapter.collectMedia({
      accountId:
        options.account,

      mediaId:
        options.mediaId,
    });

  console.log("");
  console.log(
    "Instagram Insights Diagnostic"
  );

  console.log(
    "=============================="
  );

  console.log(
    "Read-only — no content will be published."
  );

  console.log("");

  console.log(
    `Account: ${options.account}`
  );

  console.log(
    `Media ID: ${options.mediaId}`
  );

  console.log(
    `Format: ${result.mediaFormat ?? "unknown"}`
  );

  console.log(
    `Collected at: ${new Date().toISOString()}`
  );

  console.log(
    `Collection status: ${result.status}`
  );

  console.log(
    `Collection error: ${result.error ?? "none"}`
  );

  if (result.diagnostic) {
    console.log(`Failure stage: ${result.diagnostic.stage}`);
    console.log(`HTTP status: ${result.diagnostic.httpStatus ?? "unknown"}`);
    console.log(`API code: ${result.diagnostic.apiCode ?? "unknown"}`);
    if (result.diagnostic.metric) console.log(`Failed metric: ${result.diagnostic.metric}`);
  }
  console.log("");

  console.table(
    Object.entries(
      result.metrics
    ).map(
      ([metric, value]) => ({
        metric,

        value:
          value ?? "",

        issue:
          result.metricIssues?.[metric] ?? "",
      })
    )
  );

  console.log("");
  console.log(
    "Published caption:"
  );

  console.log(
    result.actualText ?? "(unavailable from Unified Login; unified reports use the queue caption when available)"
  );

  console.log("");
  console.log(
    `Permalink: ${result.postUrl ?? "(unavailable)"}`
  );

  if (result.status !== "success") {
    process.exitCode = 1;
  }
}

const isDirectExecution =
  process.argv[1] &&
  import.meta.url ===
    pathToFileURL(
      path.resolve(process.argv[1])
    ).href;

if (isDirectExecution) {
  main().catch(() => {
    console.error(
      "Instagram Insights diagnostic could not complete."
    );

    process.exitCode = 1;
  });
}
