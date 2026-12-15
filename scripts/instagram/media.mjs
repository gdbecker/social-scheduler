
import { spawnSync } from "node:child_process";

import {
  normalizeMedia,
} from "../shared/media.mjs";

// ==================================================
// INSTAGRAM COMPATIBILITY PROFILE
// ==================================================

export const INSTAGRAM_MEDIA_LIMITS =
  Object.freeze({
    maxImageBytes: 8_000_000,

    minImageWidth: 320,
    maxImageWidth: 1440,

    minImageRatio: 0.8,
    maxImageRatio: 1.91,

    minCarouselItems: 2,
    maxCarouselItems: 10,

    carouselRatioTolerance: 0.01,

    maxVideoBytes:
      40 * 1024 * 1024,

    minVideoDuration: 3,
    maxVideoDuration: 900,

    maxVideoWidth: 1920,

    minFrameRate: 23,
    maxFrameRate: 60,

    maxVideoBitRate: 25_000_000,

    maxAudioSampleRate: 48000,

    maxAltTextLength: 1000,
  });

// ==================================================
// NUMERIC HELPERS
// ==================================================

function positiveNumber(value) {
  if (
    typeof value !== "number" &&
    typeof value !== "string"
  ) {
    return null;
  }

  if (
    typeof value === "string" &&
    !value.trim()
  ) {
    return null;
  }

  const number = Number(value);

  return (
    Number.isFinite(number) &&
    number > 0
  )
    ? number
    : null;
}

export function parseFrameRate(value) {
  if (typeof value !== "string") {
    return positiveNumber(value);
  }

  const parts = value.split("/");

  if (parts.length === 1) {
    return positiveNumber(value);
  }

  if (parts.length !== 2) {
    return null;
  }

  const numerator =
    positiveNumber(parts[0]);

  const denominator =
    positiveNumber(parts[1]);

  if (
    numerator === null ||
    denominator === null
  ) {
    return null;
  }

  return numerator / denominator;
}

// ==================================================
// NORMALIZE FFPROBE DATA
// ==================================================

export function normalizeProbeResult(response) {
  if (!Array.isArray(response?.streams)) {
    throw new Error(
      "Invalid media inspection response."
    );
  }

  const videoStreams =
    response.streams.filter(
      (stream) =>
        stream.codec_type === "video" &&
        stream.disposition?.attached_pic !== 1
    );

  const audioStreams =
    response.streams.filter(
      (stream) =>
        stream.codec_type === "audio"
    );

  if (videoStreams.length !== 1) {
    throw new Error(
      "Media must contain exactly one primary visual stream."
    );
  }

  const video = videoStreams[0];

  const rotations = [
    video.tags?.rotate,

    ...(video.side_data_list ?? [])
      .map((item) => item.rotation),
  ].filter(
    (value) =>
      value !== undefined &&
      value !== null
  );

  const rotation =
    rotations.length > 0
      ? Number(rotations[0])
      : 0;

  return {
    container:
      response.format?.format_name ?? null,

    majorBrand:
      response.format?.tags?.major_brand
        ?.trim() ?? null,

    codec:
      video.codec_name ?? null,

    width:
      positiveNumber(video.width),

    height:
      positiveNumber(video.height),

    pixelFormat:
      video.pix_fmt ?? null,

    sampleAspectRatio:
      video.sample_aspect_ratio ?? null,

    fieldOrder:
      video.field_order ?? null,

    rotation,

    frameRate:
      parseFrameRate(video.avg_frame_rate) ??
      parseFrameRate(video.r_frame_rate),

    duration:
      positiveNumber(video.duration) ??
      positiveNumber(response.format?.duration),

    videoBitRate:
      positiveNumber(video.bit_rate) ??
      positiveNumber(response.format?.bit_rate),

    audioStreams:
      audioStreams.map((stream) => ({
        codec:
          stream.codec_name ?? null,

        sampleRate:
          positiveNumber(stream.sample_rate),
      })),
  };
}

// ==================================================
// INSPECT LOCAL MEDIA
// ==================================================

export function inspectInstagramMedia(
  absolutePath,

  {
    spawnImpl = spawnSync,

    ffprobePath = "ffprobe",
  } = {}
) {
  if (
    typeof absolutePath !== "string" ||
    !absolutePath.trim()
  ) {
    throw new Error(
      "A local media path is required."
    );
  }

  const result = spawnImpl(
    ffprobePath,

    [
      "-v", "error",

      "-protocol_whitelist", "file",

      "-show_streams",

      "-show_format",

      "-of", "json",

      "-i", absolutePath,
    ],

    {
      encoding: "utf8",

      timeout: 30000,

      maxBuffer:
        2 * 1024 * 1024,

      shell: false,

      windowsHide: true,
    }
  );

  if (result.error?.code === "ENOENT") {
    throw new Error(
      "FFprobe is not installed or not available on PATH."
    );
  }

  if (
    result.error ||
    result.status !== 0
  ) {
    throw new Error(
      "Media inspection failed."
    );
  }

  let response;

  try {
    response =
      JSON.parse(result.stdout);

  } catch {
    throw new Error(
      "FFprobe returned invalid JSON."
    );
  }

  return normalizeProbeResult(response);
}

// ==================================================
// LOCAL MEDIA VALIDATION
// ==================================================

function validateLocalMedia(media) {
  if (
    !media ||
    typeof media.absolutePath !== "string" ||
    typeof media.path !== "string" ||
    !media.absolutePath ||
    !media.path
  ) {
    throw new Error(
      "Instagram initially requires repository-local media."
    );
  }

  if (media.url) {
    throw new Error(
      "External media URLs are not supported in this phase."
    );
  }

  if (
    !Number.isSafeInteger(media.sizeBytes) ||
    media.sizeBytes <= 0
  ) {
    throw new Error(
      "Invalid Instagram media file size."
    );
  }
}

function validateOrientation(inspection) {
  if (
    !Number.isFinite(inspection.rotation) ||
    inspection.rotation % 360 !== 0
  ) {
    throw new Error(
      "Prepare media with normalized orientation."
    );
  }

  if (
    inspection.sampleAspectRatio &&
    ![
      "1:1",
      "0:1",
      "N/A",
    ].includes(inspection.sampleAspectRatio)
  ) {
    throw new Error(
      "Prepare media with square pixels."
    );
  }
}

// ==================================================
// IMAGE VALIDATION
// ==================================================

export function validateInstagramImage(
  media,
  inspection
) {
  const limits = INSTAGRAM_MEDIA_LIMITS;

  validateLocalMedia(media);

  if (
    media.type !== "image" ||
    media.mimeType !== "image/jpeg"
  ) {
    throw new Error(
      "Instagram images must be JPEG files."
    );
  }

  if (
    media.sizeBytes >
      limits.maxImageBytes
  ) {
    throw new Error(
      "Instagram image exceeds 8 MB."
    );
  }

  const formats =
    (inspection.container ?? "")
      .split(",");

  if (
    inspection.codec !== "mjpeg" ||
    !formats.some(
      (format) =>
        [
          "jpeg_pipe",
          "image2",
          "mjpeg",
        ].includes(format)
    )
  ) {
    throw new Error(
      "Image contents are not compatible JPEG data."
    );
  }

  const {
    width,
    height,
  } = inspection;

  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    height <= 0 ||
    width < limits.minImageWidth ||
    width > limits.maxImageWidth
  ) {
    throw new Error(
      "Instagram image dimensions are outside the supported profile."
    );
  }

  const aspectRatio =
    width / height;

  if (
    aspectRatio < limits.minImageRatio ||
    aspectRatio > limits.maxImageRatio
  ) {
    throw new Error(
      "Instagram image aspect ratio must be between 4:5 and 1.91:1."
    );
  }

  validateOrientation(inspection);

  const altText =
    media.alt ?? "";

  if (
    typeof altText !== "string" ||
    Array.from(altText).length >
      limits.maxAltTextLength
  ) {
    throw new Error(
      "Instagram image alt text is too long or invalid."
    );
  }

  const warnings = [];

  if (!altText.trim()) {
    warnings.push(
      "Image has no accessibility alt text."
    );
  }

  if (width < 1080) {
    warnings.push(
      "Image width is below the recommended 1080 pixels."
    );
  }

  return {
    ...media,

    inspection,

    aspectRatio,

    warnings,
  };
}

// ==================================================
// REEL VALIDATION
// ==================================================

export function validateInstagramReel(
  media,
  inspection
) {
  const limits = INSTAGRAM_MEDIA_LIMITS;

  validateLocalMedia(media);

  if (
    media.type !== "video" ||
    media.mimeType !== "video/mp4"
  ) {
    throw new Error(
      "Instagram reels must use MP4 files."
    );
  }

  if (
    media.sizeBytes >
      limits.maxVideoBytes
  ) {
    throw new Error(
      "Instagram video exceeds the 40 MiB GitHub media limit."
    );
  }

  if (
    !inspection.container
      ?.split(",")
      .includes("mp4") ||
    inspection.majorBrand === "qt"
  ) {
    throw new Error(
      "Video contents are not compatible MP4 data."
    );
  }

  if (inspection.codec !== "h264") {
    throw new Error(
      "Instagram reels must use H.264 video encoding."
    );
  }

  if (inspection.pixelFormat !== "yuv420p") {
    throw new Error(
      "Instagram reels must use yuv420p pixel format."
    );
  }

  validateOrientation(inspection);

  if (
    inspection.fieldOrder &&
    ![
      "progressive",
      "unknown",
    ].includes(inspection.fieldOrder)
  ) {
    throw new Error(
      "Instagram reels must use progressive video."
    );
  }

  const {
    width,
    height,
    duration,
    frameRate,
    videoBitRate,
  } = inspection;

  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width > limits.maxVideoWidth
  ) {
    throw new Error(
      "Instagram reel dimensions are outside the supported profile."
    );
  }

  if (
    !Number.isFinite(duration) ||
    duration < limits.minVideoDuration ||
    duration > limits.maxVideoDuration
  ) {
    throw new Error(
      "Instagram reel duration must be between 3 and 900 seconds."
    );
  }

  if (
    !Number.isFinite(frameRate) ||
    frameRate < limits.minFrameRate ||
    frameRate > limits.maxFrameRate
  ) {
    throw new Error(
      "Instagram reel frame rate must be between 23 and 60 fps."
    );
  }

  if (
    videoBitRate !== null &&
    videoBitRate > limits.maxVideoBitRate
  ) {
    throw new Error(
      "Instagram reel bitrate exceeds the supported profile."
    );
  }

  if (
    !Array.isArray(inspection.audioStreams) ||
    inspection.audioStreams.length > 1
  ) {
    throw new Error(
      "Instagram reels may contain at most one audio stream."
    );
  }

  for (const audio of inspection.audioStreams) {
    if (
      audio.codec !== "aac" ||
      !Number.isFinite(audio.sampleRate) ||
      audio.sampleRate > limits.maxAudioSampleRate
    ) {
      throw new Error(
        "Instagram reel audio must use AAC at no more than 48 kHz."
      );
    }
  }

  if (
    typeof media.alt === "string" &&
    media.alt.trim()
  ) {
    throw new Error(
      "Reel alt text is not supported by the initial adapter."
    );
  }

  const aspectRatio =
    width / height;

  const warnings = [];

  if (
    Math.abs(
      aspectRatio - 9 / 16
    ) > 0.02
  ) {
    warnings.push(
      "Reel is not in the recommended 9:16 aspect ratio."
    );
  }

  if (videoBitRate === null) {
    warnings.push(
      "Video bitrate could not be independently verified."
    );
  }

  if (inspection.audioStreams.length === 0) {
    warnings.push(
      "Reel has no audio stream."
    );
  }

  return {
    ...media,

    inspection,

    aspectRatio,

    warnings,
  };
}

// ==================================================
// FORMAT AND MEDIA VALIDATION
// ==================================================

export function validateInstagramMedia({
  format,

  media = [],

  alt = [],

  config,

  inspectImpl = inspectInstagramMedia,
}) {
  const limits = INSTAGRAM_MEDIA_LIMITS;

  if (
    ![
      "image",
      "carousel",
      "reel",
    ].includes(format)
  ) {
    throw new Error(
      "Unsupported Instagram format."
    );
  }

  if (!Array.isArray(media)) {
    throw new Error(
      "Instagram media must be an array."
    );
  }

  if (
    ["image", "reel"].includes(format) &&
    media.length !== 1
  ) {
    throw new Error(
      "Single images and reels require exactly one media item."
    );
  }

  if (
    format === "carousel" &&
    (
      media.length < limits.minCarouselItems ||
      media.length > limits.maxCarouselItems
    )
  ) {
    throw new Error(
      "Instagram carousels require 2–10 images."
    );
  }

  const normalized =
    normalizeMedia(
      media,
      alt,
      config
    );

  const validated =
    normalized.map((item) => {
      validateLocalMedia(item);

      const inspection =
        inspectImpl(item.absolutePath);

      return format === "reel"
        ? validateInstagramReel(
            item,
            inspection
          )
        : validateInstagramImage(
            item,
            inspection
          );
    });

  const uniquePaths = new Set(
    validated.map(
      (item) => item.absolutePath
    )
  );

  if (uniquePaths.size !== validated.length) {
    throw new Error(
      "Duplicate Instagram media paths are not allowed."
    );
  }

  if (format === "carousel") {
    const firstRatio =
      validated[0].aspectRatio;

    for (const item of validated) {
      if (
        Math.abs(
          item.aspectRatio -
          firstRatio
        ) > limits.carouselRatioTolerance
      ) {
        throw new Error(
          "Carousel images must have matching aspect ratios."
        );
      }
    }
  }

  return validated;
}

// ==================================================
// COMMIT-PINNED GITHUB MEDIA URL
// ==================================================

export function resolveInstagramMediaUrl(
  media,

  {
    repository,

    ref,
  } = {}
) {
  validateLocalMedia(media);

  if (
    typeof repository !== "string" ||
    !/^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/
      .test(repository)
  ) {
    throw new Error(
      "A valid GitHub owner/repository is required."
    );
  }

  const repositoryParts =
    repository.split("/");

  if (
    repositoryParts.some(
      (part) =>
        part === "." ||
        part === ".."
    )
  ) {
    throw new Error(
      "Invalid GitHub repository."
    );
  }

  // Do not silently fall back to main.
  // Publication assets must reference an
  // immutable commit.

  if (
    typeof ref !== "string" ||
    !/^[a-f0-9]{40}$/i.test(ref)
  ) {
    throw new Error(
      "A full Git commit SHA is required."
    );
  }

  if (
    media.path.startsWith("/") ||
    media.path.includes("\\")
  ) {
    throw new Error(
      "Invalid repository media path."
    );
  }

  const segments =
    media.path.split("/");

  if (
    segments.some(
      (part) =>
        !part ||
        part === "." ||
        part === ".."
    )
  ) {
    throw new Error(
      "Invalid repository media path."
    );
  }

  const encodedPath =
    segments
      .map(encodeURIComponent)
      .join("/");

  return (
    "https://raw.githubusercontent.com/" +
    repository +
    "/" +
    ref +
    "/" +
    encodedPath
  );
}
