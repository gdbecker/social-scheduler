
import test from "node:test";
import assert from "node:assert/strict";

import {
  INSTAGRAM_MEDIA_LIMITS,
  parseFrameRate,
  normalizeProbeResult,
  inspectInstagramMedia,
  validateInstagramImage,
  validateInstagramReel,
  validateInstagramMedia,
  resolveInstagramMediaUrl,
} from "../scripts/instagram/media.mjs";

// ==================================================
// FIXTURES
// ==================================================

function imageMedia(overrides = {}) {
  return {
    type: "image",

    path: "media/instagram/example.jpg",

    absolutePath:
      "/example/media/instagram/example.jpg",

    mimeType: "image/jpeg",

    sizeBytes: 500000,

    alt: "Example image.",

    url: null,

    ...overrides,
  };
}

function imageInspection(overrides = {}) {
  return {
    container: "jpeg_pipe",

    codec: "mjpeg",

    width: 1080,

    height: 1350,

    rotation: 0,

    sampleAspectRatio: "1:1",

    ...overrides,
  };
}

function reelMedia(overrides = {}) {
  return {
    type: "video",

    path: "media/instagram/example.mp4",

    absolutePath:
      "/example/media/instagram/example.mp4",

    mimeType: "video/mp4",

    sizeBytes: 5000000,

    alt: "",

    url: null,

    ...overrides,
  };
}

function reelInspection(overrides = {}) {
  return {
    container:
      "mov,mp4,m4a,3gp,3g2,mj2",

    majorBrand: "isom",

    codec: "h264",

    width: 1080,

    height: 1920,

    pixelFormat: "yuv420p",

    sampleAspectRatio: "1:1",

    fieldOrder: "progressive",

    rotation: 0,

    duration: 10,

    frameRate: 30,

    videoBitRate: 4000000,

    audioStreams: [
      {
        codec: "aac",

        sampleRate: 48000,
      },
    ],

    ...overrides,
  };
}

const rawProbe = {
  streams: [
    {
      codec_type: "video",

      codec_name: "h264",

      width: 1080,

      height: 1920,

      pix_fmt: "yuv420p",

      sample_aspect_ratio: "1:1",

      field_order: "progressive",

      avg_frame_rate: "30000/1001",

      duration: "10.0",

      bit_rate: "4000000",
    },
    {
      codec_type: "audio",

      codec_name: "aac",

      sample_rate: "48000",
    },
  ],

  format: {
    format_name:
      "mov,mp4,m4a,3gp,3g2,mj2",

    duration: "10.0",

    tags: {
      major_brand: "isom",
    },
  },
};

// ==================================================
// FRAME RATE AND PROBE NORMALIZATION
// ==================================================

test("Integer frame rates are parsed", () => {
  assert.equal(
    parseFrameRate("30"),
    30
  );
});

test("Fractional frame rates are parsed", () => {
  assert.ok(
    Math.abs(
      parseFrameRate("30000/1001") -
      29.97002997
    ) < 0.000001
  );
});

test("Invalid frame rates remain unavailable", () => {
  for (const value of [
    "0/0",
    "30/0",
    "invalid",
    null,
    -1,
  ]) {
    assert.equal(
      parseFrameRate(value),
      null
    );
  }
});

test("FFprobe video data is normalized", () => {
  const result =
    normalizeProbeResult(rawProbe);

  assert.equal(result.width, 1080);
  assert.equal(result.height, 1920);
  assert.equal(result.codec, "h264");
  assert.equal(result.duration, 10);

  assert.equal(
    result.audioStreams[0].codec,
    "aac"
  );

  assert.equal(
    result.audioStreams[0].sampleRate,
    48000
  );
});

test("FFprobe rotation metadata is retained", () => {
  const probe =
    structuredClone(rawProbe);

  probe.streams[0].side_data_list = [
    {
      rotation: 90,
    },
  ];

  assert.equal(
    normalizeProbeResult(probe).rotation,
    90
  );
});

test("Missing visual streams are rejected", () => {
  assert.throws(
    () =>
      normalizeProbeResult({
        streams: [],
      }),

    /visual stream/
  );
});

test("Multiple primary visual streams are rejected", () => {
  assert.throws(
    () =>
      normalizeProbeResult({
        streams: [
          rawProbe.streams[0],
          rawProbe.streams[0],
        ],
      }),

    /visual stream/
  );
});

// ==================================================
// FFPROBE INVOCATION
// ==================================================

test("Media inspection invokes FFprobe without a shell", () => {
  const result =
    inspectInstagramMedia(
      "/example/video.mp4",

      {
        spawnImpl(command, args, options) {
          assert.equal(
            command,
            "ffprobe"
          );

          assert.equal(
            options.shell,
            false
          );

          assert.ok(
            args.includes(
              "/example/video.mp4"
            )
          );

          return {
            status: 0,

            stdout:
              JSON.stringify(rawProbe),
          };
        },
      }
    );

  assert.equal(result.codec, "h264");
});

test("Missing FFprobe produces a helpful error", () => {
  assert.throws(
    () =>
      inspectInstagramMedia(
        "/example/video.mp4",

        {
          spawnImpl() {
            return {
              error: {
                code: "ENOENT",
              },
            };
          },
        }
      ),

    /FFprobe is not installed/
  );
});

test("Invalid FFprobe JSON is rejected", () => {
  assert.throws(
    () =>
      inspectInstagramMedia(
        "/example/video.mp4",

        {
          spawnImpl() {
            return {
              status: 0,

              stdout: "invalid",
            };
          },
        }
      ),

    /invalid JSON/
  );
});

// ==================================================
// IMAGE VALIDATION
// ==================================================

test("Compatible portrait JPEG images pass", () => {
  const result =
    validateInstagramImage(
      imageMedia(),

      imageInspection()
    );

  assert.equal(
    result.aspectRatio,
    0.8
  );
});

test("Compatible square images pass", () => {
  const result =
    validateInstagramImage(
      imageMedia(),

      imageInspection({
        height: 1080,
      })
    );

  assert.equal(
    result.aspectRatio,
    1
  );
});

test("PNG media is rejected", () => {
  assert.throws(
    () =>
      validateInstagramImage(
        imageMedia({
          mimeType: "image/png",
        }),

        imageInspection()
      ),

    /JPEG/
  );
});

test("Files with incorrect image contents are rejected", () => {
  assert.throws(
    () =>
      validateInstagramImage(
        imageMedia(),

        imageInspection({
          codec: "png",

          container: "png_pipe",
        })
      ),

    /JPEG data/
  );
});

test("Oversized images are rejected", () => {
  assert.throws(
    () =>
      validateInstagramImage(
        imageMedia({
          sizeBytes:
            INSTAGRAM_MEDIA_LIMITS
              .maxImageBytes + 1,
        }),

        imageInspection()
      ),

    /8 MB/
  );
});

test("Invalid image dimensions are rejected", () => {
  assert.throws(
    () =>
      validateInstagramImage(
        imageMedia(),

        imageInspection({
          width: 200,
        })
      ),

    /dimensions/
  );
});

test("Incompatible image aspect ratios are rejected", () => {
  assert.throws(
    () =>
      validateInstagramImage(
        imageMedia(),

        imageInspection({
          width: 1080,

          height: 1920,
        })
      ),

    /aspect ratio/
  );
});

test("Unnormalized image rotation is rejected", () => {
  assert.throws(
    () =>
      validateInstagramImage(
        imageMedia(),

        imageInspection({
          rotation: 90,
        })
      ),

    /orientation/
  );
});

test("Missing image alt text creates a warning", () => {
  const result =
    validateInstagramImage(
      imageMedia({
        alt: "",
      }),

      imageInspection()
    );

  assert.ok(
    result.warnings.some(
      (warning) =>
        warning.includes("alt text")
    )
  );
});

test("Excessive image alt text is rejected", () => {
  assert.throws(
    () =>
      validateInstagramImage(
        imageMedia({
          alt: "a".repeat(1001),
        }),

        imageInspection()
      ),

    /alt text/
  );
});

test("External image URLs are rejected", () => {
  assert.throws(
    () =>
      validateInstagramImage(
        imageMedia({
          url:
            "https://example.com/image.jpg",
        }),

        imageInspection()
      ),

    /External media/
  );
});

// ==================================================
// REEL VALIDATION
// ==================================================

test("Compatible H.264 reels pass validation", () => {
  const result =
    validateInstagramReel(
      reelMedia(),

      reelInspection()
    );

  assert.equal(
    result.inspection.duration,
    10
  );

  assert.equal(
    result.warnings.length,
    0
  );
});

test("HEVC is outside the initial compatibility profile", () => {
  assert.throws(
    () =>
      validateInstagramReel(
        reelMedia(),

        reelInspection({
          codec: "hevc",
        })
      ),

    /H.264/
  );
});

test("MOV-branded containers are rejected", () => {
  assert.throws(
    () =>
      validateInstagramReel(
        reelMedia(),

        reelInspection({
          majorBrand: "qt",
        })
      ),

    /MP4 data/
  );
});

test("Incompatible pixel formats are rejected", () => {
  assert.throws(
    () =>
      validateInstagramReel(
        reelMedia(),

        reelInspection({
          pixelFormat: "yuv444p",
        })
      ),

    /yuv420p/
  );
});

test("Very short reels are rejected", () => {
  assert.throws(
    () =>
      validateInstagramReel(
        reelMedia(),

        reelInspection({
          duration: 2,
        })
      ),

    /duration/
  );
});

test("Excessively long reels are rejected", () => {
  assert.throws(
    () =>
      validateInstagramReel(
        reelMedia(),

        reelInspection({
          duration: 901,
        })
      ),

    /duration/
  );
});

test("Missing reel duration is rejected", () => {
  assert.throws(
    () =>
      validateInstagramReel(
        reelMedia(),

        reelInspection({
          duration: null,
        })
      ),

    /duration/
  );
});

test("Incompatible reel frame rates are rejected", () => {
  assert.throws(
    () =>
      validateInstagramReel(
        reelMedia(),

        reelInspection({
          frameRate: 120,
        })
      ),

    /frame rate/
  );
});

test("Video size limits protect the repository", () => {
  assert.throws(
    () =>
      validateInstagramReel(
        reelMedia({
          sizeBytes:
            INSTAGRAM_MEDIA_LIMITS
              .maxVideoBytes + 1,
        }),

        reelInspection()
      ),

    /40 MiB/
  );
});

test("Incompatible audio codecs are rejected", () => {
  assert.throws(
    () =>
      validateInstagramReel(
        reelMedia(),

        reelInspection({
          audioStreams: [
            {
              codec: "mp3",

              sampleRate: 44100,
            },
          ],
        })
      ),

    /AAC/
  );
});

test("Silent reels are allowed with a warning", () => {
  const result =
    validateInstagramReel(
      reelMedia(),

      reelInspection({
        audioStreams: [],
      })
    );

  assert.ok(
    result.warnings.some(
      (warning) =>
        warning.includes("no audio")
    )
  );
});

test("Landscape reels produce an aspect-ratio warning", () => {
  const result =
    validateInstagramReel(
      reelMedia(),

      reelInspection({
        width: 1920,

        height: 1080,
      })
    );

  assert.ok(
    result.warnings.some(
      (warning) =>
        warning.includes("9:16")
    )
  );
});

// ==================================================
// FORMAT CARDINALITY
// ==================================================

test("Single image posts require one image", () => {
  assert.throws(
    () =>
      validateInstagramMedia({
        format: "image",

        media: [],

        config: {},
      }),

    /exactly one/
  );
});

test("Reels require one video", () => {
  assert.throws(
    () =>
      validateInstagramMedia({
        format: "reel",

        media: [{}, {}],

        config: {},
      }),

    /exactly one/
  );
});

test("Carousels require at least two items", () => {
  assert.throws(
    () =>
      validateInstagramMedia({
        format: "carousel",

        media: [{}],

        config: {},
      }),

    /2–10/
  );
});

test("Carousels cannot exceed ten items", () => {
  assert.throws(
    () =>
      validateInstagramMedia({
        format: "carousel",

        media:
          Array.from(
            { length: 11 },
            () => ({})
          ),

        config: {},
      }),

    /2–10/
  );
});

// ==================================================
// GITHUB MEDIA URLS
// ==================================================

const SHA = "a".repeat(40);

const repository =
  "example-user/social-scheduler";

test("GitHub URLs are pinned to immutable commits", () => {
  const url =
    resolveInstagramMediaUrl(
      imageMedia(),

      {
        repository,

        ref: SHA,
      }
    );

  assert.equal(
    url,

    "https://raw.githubusercontent.com/" +
    repository +
    "/" +
    SHA +
    "/media/instagram/example.jpg"
  );
});

test("Spaces in media filenames are encoded", () => {
  const url =
    resolveInstagramMediaUrl(
      imageMedia({
        path:
          "media/instagram/example slide.jpg",
      }),

      {
        repository,

        ref: SHA,
      }
    );

  assert.ok(
    url.endsWith(
      "example%20slide.jpg"
    )
  );
});

test("Mutable branches are not accepted as media refs", () => {
  assert.throws(
    () =>
      resolveInstagramMediaUrl(
        imageMedia(),

        {
          repository,

          ref: "main",
        }
      ),

    /commit SHA/
  );
});

test("Path traversal is rejected by the URL resolver", () => {
  assert.throws(
    () =>
      resolveInstagramMediaUrl(
        imageMedia({
          path:
            "media/../private.jpg",
        }),

        {
          repository,

          ref: SHA,
        }
      ),

    /media path/
  );
});
