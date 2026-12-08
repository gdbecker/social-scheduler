
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

import {
  createHash,
} from "node:crypto";

import {
  ROOT_DIR,
} from "../shared/config.mjs";

// ==================================================
// MIGRATION CONFIGURATION
// ==================================================

const sourceRepositories = [
  path.resolve(
    process.env.THREADS_REPO_DIR ||
    path.join(
      os.homedir(),
      "GitHub",
      "threads-scheduler"
    )
  ),

  path.resolve(
    process.env.BLUESKY_REPO_DIR ||
    path.join(
      os.homedir(),
      "GitHub",
      "bluesky-scheduler"
    )
  ),
];

const destination = path.join(
  ROOT_DIR,
  "media"
);

const apply =
  process.env.APPLY_MIGRATION === "true";

// ==================================================
// FILE HELPERS
// ==================================================

function discoverFiles(directory) {
  const files = [];

  for (const entry of fs.readdirSync(
    directory,
    { withFileTypes: true }
  )) {
    if (entry.isSymbolicLink()) {
      throw new Error(
        `Symbolic link encountered: ${entry.name}`
      );
    }

    if (
      entry.name === ".DS_Store" ||
      entry.name === ".gitkeep"
    ) {
      continue;
    }

    const fullPath = path.join(
      directory,
      entry.name
    );

    if (entry.isDirectory()) {
      files.push(
        ...discoverFiles(fullPath)
      );
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }

  return files.sort();
}

function hashFile(filePath) {
  return createHash("sha256")
    .update(fs.readFileSync(filePath))
    .digest("hex");
}

// ==================================================
// BUILD MEDIA MIGRATION PLAN
// ==================================================

const planned = new Map();

const conflicts = [];

let identical = 0;

for (const repository of sourceRepositories) {
  const mediaRoot = path.join(
    repository,
    "media"
  );

  if (
    !fs.existsSync(mediaRoot) ||
    !fs.lstatSync(mediaRoot).isDirectory()
  ) {
    throw new Error(
      `Media directory not found: ${mediaRoot}`
    );
  }

  for (const sourceFile of discoverFiles(
    mediaRoot
  )) {
    const relativePath = path.relative(
      mediaRoot,
      sourceFile
    );

    const targetFile = path.join(
      destination,
      relativePath
    );

    const hash = hashFile(sourceFile);

    // Compare with a file already planned
    // from the other source repository.

    if (planned.has(relativePath)) {
      const existing =
        planned.get(relativePath);

      if (existing.hash === hash) {
        identical += 1;
      } else {
        conflicts.push({
          relativePath,

          first: existing.sourceFile,

          second: sourceFile,
        });
      }

      continue;
    }

    // Reject symlinks in the destination path.

    let current = destination;

    for (const part of relativePath.split(
      path.sep
    )) {
      if (
        fs.existsSync(current) &&
        fs.lstatSync(current).isSymbolicLink()
      ) {
        throw new Error(
          `Destination symlink: ${current}`
        );
      }

      current = path.join(
        current,
        part
      );
    }

    if (fs.existsSync(targetFile)) {
      if (
        !fs.lstatSync(targetFile).isFile()
      ) {
        throw new Error(
          `Invalid destination: ${targetFile}`
        );
      }

      if (hashFile(targetFile) === hash) {
        identical += 1;
      } else {
        conflicts.push({
          relativePath,

          first: targetFile,

          second: sourceFile,
        });
      }

      continue;
    }

    planned.set(relativePath, {
      sourceFile,
      targetFile,
      hash,
    });
  }
}

// ==================================================
// REPORT MIGRATION PLAN
// ==================================================

console.log("");
console.log("Media Migration");
console.log("==============================");

console.log(
  `Mode: ${apply ? "APPLY" : "PREVIEW"}`
);

console.log(
  `New files: ${planned.size}`
);

console.log(
  `Identical files skipped: ${identical}`
);

console.log(
  `Conflicts: ${conflicts.length}`
);

if (conflicts.length) {
  for (const conflict of conflicts) {
    console.error("");
    console.error(
      `Conflict: ${conflict.relativePath}`
    );

    console.error(conflict.first);
    console.error(conflict.second);
  }

  throw new Error(
    "Media migration blocked. Resolve conflicting files first."
  );
}

// ==================================================
// APPLY MIGRATION
// ==================================================

if (apply) {
  for (const file of planned.values()) {
    fs.mkdirSync(
      path.dirname(file.targetFile),
      { recursive: true }
    );

    fs.copyFileSync(
      file.sourceFile,
      file.targetFile,
      fs.constants.COPYFILE_EXCL
    );
  }

  console.log("");
  console.log("Media migration completed.");
} else {
  console.log("");
  console.log(
    "Preview only. No files were copied."
  );

  console.log(
    "Set APPLY_MIGRATION=true to apply."
  );
}
