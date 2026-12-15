
import fs from "node:fs";

import path from "node:path";

import {
  pathToFileURL,
} from "node:url";

import {
  loadConfig,
  ROOT_DIR,
} from "../shared/config.mjs";

import {
  validateInstagramContent,
} from "./content.mjs";

import {
  resolveInstagramMediaUrl,
} from "./media.mjs";

// ==================================================
// CLI ARGUMENTS
// ==================================================

export function parsePreviewArguments(
  args = []
) {
  const options = {
    file: null,

    postId: null,

    repository: null,

    ref: null,

    help: false,
  };

  const seen = new Set();

  for (const argument of args) {
    const separator =
      argument.indexOf("=");

    const name =
      separator === -1
        ? argument
        : argument.slice(
            0,
            separator
          );

    const value =
      separator === -1
        ? null
        : argument.slice(
            separator + 1
          );

    if (seen.has(name)) {
      throw new Error(
        "Duplicate preview argument."
      );
    }

    seen.add(name);

    switch (name) {
      case "--file":
        options.file = value;
        break;

      case "--post-id":
        options.postId = value;
        break;

      case "--repository":
        options.repository = value;
        break;

      case "--ref":
        options.ref = value;
        break;

      case "--help":
        if (value !== null) {
          throw new Error(
            "--help does not accept a value."
          );
        }

        options.help = true;
        continue;

      default:
        throw new Error(
          "Unknown Instagram preview argument."
        );
    }

    if (
      typeof value !== "string" ||
      !value.trim()
    ) {
      throw new Error(
        `${name} requires a value.`
      );
    }
  }

  if (
    !options.help &&
    !options.file
  ) {
    throw new Error(
      "--file is required."
    );
  }

  if (
    Boolean(options.repository) !==
    Boolean(options.ref)
  ) {
    throw new Error(
      "--repository and --ref must be supplied together."
    );
  }

  return options;
}

// ==================================================
// LOAD EXAMPLE CONTENT
// ==================================================

export function loadInstagramPreviewFile(
  relativePath
) {
  if (
    typeof relativePath !== "string" ||
    path.isAbsolute(relativePath) ||
    relativePath.includes("\\") ||
    relativePath.split("/").includes("..")
  ) {
    throw new Error(
      "Provide a repository-relative example file path."
    );
  }

  const exampleRoot =
    path.resolve(
      ROOT_DIR,
      "examples",
      "instagram"
    );

  const filename =
    path.resolve(
      ROOT_DIR,
      relativePath
    );

  if (
    !filename.startsWith(
      exampleRoot + path.sep
    ) ||
    path.extname(filename) !== ".json"
  ) {
    throw new Error(
      "Instagram preview files must be under examples/instagram/."
    );
  }

  const actualRoot =
    fs.realpathSync(exampleRoot);

  const actualFile =
    fs.realpathSync(filename);

  if (
    actualRoot !== exampleRoot ||
    !actualFile.startsWith(
      actualRoot + path.sep
    )
  ) {
    throw new Error(
      "Invalid Instagram preview file location."
    );
  }

  if (
    !fs.statSync(actualFile).isFile()
  ) {
    throw new Error(
      "Instagram preview input must be a file."
    );
  }

  let items;

  try {
    items = JSON.parse(
      fs.readFileSync(
        actualFile,
        "utf8"
      )
    );

  } catch {
    throw new Error(
      "Unable to read Instagram preview JSON."
    );
  }

  if (!Array.isArray(items)) {
    throw new Error(
      "Instagram preview files must contain a JSON array."
    );
  }

  return items;
}

// ==================================================
// PREVIEW CONTENT
// ==================================================

export function buildInstagramPreviews({
  items,

  config,

  postId = null,

  repository = null,

  ref = null,

  inspectImpl,
}) {
  const seen = new Set();

  const previews = [];

  const errors = [];

  for (const item of items) {
    if (
      !item ||
      typeof item.id !== "string" ||
      !item.id.trim()
    ) {
      throw new Error(
        "Preview entries require valid content IDs."
      );
    }

    if (seen.has(item.id)) {
      throw new Error(
        "Duplicate content IDs in preview file."
      );
    }

    seen.add(item.id);
  }

  const selected =
    items.filter(
      (item) =>
        !postId ||
        item.id === postId
    );

  if (selected.length === 0) {
    throw new Error(
      "No matching Instagram preview entries."
    );
  }

  for (const item of selected) {
    try {
      const content =
        validateInstagramContent(
          item,
          config,

          {
            inspectImpl,
          }
        );

      const media =
        content.media.map(
          (item) => ({
            path: item.path,

            type: item.type,

            sizeBytes: item.sizeBytes,

            width:
              item.inspection.width,

            height:
              item.inspection.height,

            codec:
              item.inspection.codec,

            duration:
              content.format === "reel"
                ? item.inspection.duration
                : null,

            frameRate:
              content.format === "reel"
                ? item.inspection.frameRate
                : null,

            alt: item.alt,

            url:
              repository && ref
                ? resolveInstagramMediaUrl(
                    item,
                    {
                      repository,
                      ref,
                    }
                  )
                : null,
          })
        );

      previews.push({
        id: content.id,

        account: content.accountId,

        format: content.format,

        scheduledAt:
          content.scheduledAt.toISOString(),

        caption: content.caption,

        characterCount:
          content.characterCount,

        hashtagCount:
          content.hashtagCount,

        media,

        options: content.options,

        warnings: content.warnings,
      });

    } catch (error) {
      errors.push({
        id: item.id,

        error:
          error instanceof Error
            ? error.message
            : "Instagram validation failed.",
      });
    }
  }

  return {
    previews,

    errors,
  };
}

// ==================================================
// TERMINAL OUTPUT
// ==================================================

function printPreviewResults(result) {
  console.log("");
  console.log("Instagram Content Preview");
  console.log("==============================");
  console.log("OFFLINE — no content will be published.");

  for (const preview of result.previews) {
    console.log("");
    console.log(
      `Content ID: ${preview.id}`
    );

    console.log(
      `Account: ${preview.account}`
    );

    console.log(
      `Format: ${preview.format}`
    );

    console.log(
      `Scheduled: ${preview.scheduledAt}`
    );

    console.log(
      `Caption characters: ${preview.characterCount}`
    );

    console.log(
      `Hashtags: ${preview.hashtagCount}`
    );

    console.log("");
    console.log("Caption:");
    console.log(preview.caption || "(empty)");

    console.log("");
    console.log("Media:");

    console.table(
      preview.media.map(
        (item) => ({
          path: item.path,

          dimensions:
            `${item.width}x${item.height}`,

          codec: item.codec,

          bytes: item.sizeBytes,

          seconds: item.duration ?? "",

          fps:
            item.frameRate === null
              ? ""
              : Number(
                  item.frameRate.toFixed(2)
                ),
        })
      )
    );

    for (const item of preview.media) {
      if (item.url) {
        console.log(
          `Generated URL: ${item.url}`
        );
      }
    }

    for (const warning of preview.warnings) {
      console.warn(
        `Warning: ${warning}`
      );
    }
  }

  if (result.errors.length > 0) {
    console.log("");
    console.log("Validation failures:");

    console.table(result.errors);
  }

  console.log("");
  console.log(
    `Valid entries: ${result.previews.length}`
  );

  console.log(
    `Invalid entries: ${result.errors.length}`
  );

  console.log(
    "No files or publication history were modified."
  );
}

// ==================================================
// CLI
// ==================================================

async function main() {
  const options =
    parsePreviewArguments(
      process.argv.slice(2)
    );

  if (options.help) {
    console.log(`
Instagram offline preview

Usage:
  npm run instagram:preview -- --file=examples/instagram/example.json

Options:
  --file=PATH
  --post-id=ID
  --repository=OWNER/REPOSITORY
  --ref=FULL_COMMIT_SHA
  --help

No authentication or API requests are performed.
    `.trim());

    return;
  }

  const items =
    loadInstagramPreviewFile(
      options.file
    );

  const result =
    buildInstagramPreviews({
      items,

      config: loadConfig(),

      postId: options.postId,

      repository: options.repository,

      ref: options.ref,
    });

  printPreviewResults(result);

  if (result.errors.length > 0) {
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
  main().catch((error) => {
    console.error(
      error instanceof Error
        ? error.message
        : "Instagram preview failed."
    );

    process.exitCode = 1;
  });
}
