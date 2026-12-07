
import fs from "node:fs";
import path from "node:path";

import {
  isPlainObject,
  resolveRepositoryPath,
} from "./config.mjs";

// ==================================================
// MEDIA TYPES
// ==================================================

const MIME_TYPES = Object.freeze({
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".webm": "video/webm",
});

export function getMimeType(filePath) {
  const extension = path
    .extname(filePath)
    .toLowerCase();

  const mimeType = MIME_TYPES[extension];

  if (!mimeType) {
    throw new Error(
      `Unsupported media extension: ${extension}`
    );
  }

  return mimeType;
}

export function inferMediaType(filePath) {
  const mimeType = getMimeType(filePath);

  if (mimeType.startsWith("image/")) {
    return "image";
  }

  if (mimeType.startsWith("video/")) {
    return "video";
  }

  throw new Error(
    "Unable to infer media type."
  );
}

// ==================================================
// LOCAL PATH SECURITY
// ==================================================

function isWithinDirectory(
  parent,
  candidate
) {
  const relative = path.relative(
    parent,
    candidate
  );

  return (
    relative !== "" &&
    relative !== ".." &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

export function resolveMediaPath(
  filePath,
  config
) {
  const mediaRoot = resolveRepositoryPath(
    config.scheduler.paths.media
  );

  const candidate = resolveRepositoryPath(
    filePath
  );

  if (!isWithinDirectory(mediaRoot, candidate)) {
    throw new Error(
      "Media files must be located within the configured media directory."
    );
  }

  if (
    !fs.existsSync(candidate) ||
    !fs.statSync(candidate).isFile()
  ) {
    throw new Error(
      `Media file not found: ${filePath}`
    );
  }

  const realRoot = fs.realpathSync(
    mediaRoot
  );

  // Do not allow the entire media directory
  // to be redirected through a symbolic link.

  if (path.resolve(realRoot) !== path.resolve(mediaRoot)) {
    throw new Error(
      "Symbolic media directories are not supported."
    );
  }

  const realCandidate = fs.realpathSync(
    candidate
  );

  if (!isWithinDirectory(realRoot, realCandidate)) {
    throw new Error(
      "Media file resolves outside the media directory."
    );
  }

  return realCandidate;
}

// ==================================================
// EXTERNAL URL VALIDATION
// ==================================================

export function validateExternalMediaUrl(value) {
  if (typeof value !== "string") {
    throw new Error(
      "Media URL must be a string."
    );
  }

  let url;

  try {
    url = new URL(value);
  } catch {
    throw new Error(
      "Invalid external media URL."
    );
  }

  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password
  ) {
    throw new Error(
      "External media URLs must use HTTPS without embedded credentials."
    );
  }

  return url.href;
}

// ==================================================
// NORMALIZE MEDIA ENTRIES
// ==================================================

export function normalizeMedia(
  media = [],
  alt = [],
  config
) {
  if (
    !Array.isArray(media) ||
    !Array.isArray(alt)
  ) {
    throw new Error(
      "media and alt must be arrays."
    );
  }

  if (
    alt.length &&
    alt.length !== media.length
  ) {
    throw new Error(
      "Legacy alt array must match the media array length."
    );
  }

  for (const description of alt) {
    if (typeof description !== "string") {
      throw new Error(
        "Alt text must be a string."
      );
    }
  }

  return media.map((entry, index) => {
    let item;

    // Legacy media path format.

    if (typeof entry === "string") {
      item = {
        path: entry,
        type: inferMediaType(entry),
        alt: alt[index] ?? "",
      };
    }

    // Current object-based format.

    else if (isPlainObject(entry)) {
      item = {
        ...entry,
        alt: entry.alt ?? alt[index] ?? "",
      };
    }

    else {
      throw new Error(
        `Invalid media entry at index ${index}.`
      );
    }

    if (typeof item.alt !== "string") {
      throw new Error(
        `Invalid alt text at index ${index}.`
      );
    }

    const hasPath = Object.hasOwn(item, "path");
    const hasUrl = Object.hasOwn(item, "url");

    if (!hasPath && !hasUrl) {
      throw new Error(
        "Media requires a local path or external URL."
      );
    }

    let absolutePath = null;
    let externalUrl = null;
    let mimeType = null;
    let sizeBytes = null;

    if (hasPath) {
      absolutePath = resolveMediaPath(
        item.path,
        config
      );

      mimeType = getMimeType(item.path);

      const inferredType = inferMediaType(
        item.path
      );

      if (
        item.type !== undefined &&
        item.type !== inferredType
      ) {
        throw new Error(
          "Media type does not match its file extension."
        );
      }

      item.type = inferredType;

      sizeBytes = fs.statSync(
        absolutePath
      ).size;

      if (sizeBytes <= 0) {
        throw new Error(
          "Media file is empty."
        );
      }
    }

    if (hasUrl) {
      externalUrl =
        validateExternalMediaUrl(item.url);
    }

    if (!["image", "video"].includes(item.type)) {
      throw new Error(
        "Media type must be image or video."
      );
    }

    return {
      type: item.type,
      path: hasPath ? item.path : null,
      absolutePath,
      url: externalUrl,
      alt: item.alt,
      mimeType,
      sizeBytes,
    };
  });
}

// ==================================================
// PLATFORM MEDIA VALIDATION
// ==================================================

export function validatePlatformMedia(
  media,
  platform,
  config,
  {
    maxMediaItems,
    supportedTypes,
  } = {}
) {
  const settings =
    config.scheduler.platforms[platform];

  if (!settings) {
    throw new Error(
      `Unknown media platform: ${platform}`
    );
  }

  const maximum =
    maxMediaItems ??
    settings.max_media_items ??
    settings.fallback_max_media_items;

  const allowedTypes =
    supportedTypes ??
    settings.supported_media_types;

  if (
    !Number.isInteger(maximum) ||
    maximum <= 0
  ) {
    throw new Error(
      "Invalid platform media limit."
    );
  }

  if (media.length > maximum) {
    throw new Error(
      `${platform} supports a maximum of ${maximum} media items in this scheduler.`
    );
  }

  for (const item of media) {
    if (!allowedTypes.includes(item.type)) {
      throw new Error(
        `${platform} does not currently support ${item.type} in this scheduler.`
      );
    }

    if (
      platform !== "threads" &&
      !item.absolutePath
    ) {
      throw new Error(
        `${platform} requires a repository-local media file.`
      );
    }
  }

  return media;
}

// ==================================================
// READ LOCAL MEDIA
// ==================================================

export function readMediaFile(item) {
  if (!item.absolutePath) {
    throw new Error(
      "Media does not contain a local file."
    );
  }

  return fs.readFileSync(
    item.absolutePath
  );
}
