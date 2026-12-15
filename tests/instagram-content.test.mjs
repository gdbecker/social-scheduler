
import test from "node:test";
import assert from "node:assert/strict";

import fs from "node:fs";

import path from "node:path";

import {
  loadConfig,
  ROOT_DIR,
} from "../scripts/shared/config.mjs";

import {
  resolveInstagramContent,
  validateInstagramContent,
  validateInstagramCaption,
  countInstagramHashtags,
} from "../scripts/instagram/content.mjs";

import {
  validateInstagramMedia,
} from "../scripts/instagram/media.mjs";

import {
  parsePreviewArguments,
  buildInstagramPreviews,
} from "../scripts/instagram/preview.mjs";

const config = loadConfig();

// ==================================================
// CONTENT FIXTURES
// ==================================================

function createPost(overrides = {}) {
  return {
    id: "instagram-test-001",

    account: "garretts_dev_desk",

    theme: "home_organization",

    series: "example_campaign",

    scheduled_at:
      "2027-01-05T09:15:00-05:00",

    posts: [
      "Shared campaign caption.",
    ],

    media: [
      {
        type: "image",

        path:
          "media/instagram/shared.jpg",
      },
    ],

    alt: [],

    platforms: {
      instagram: {
        status: "queued",

        format: "image",
      },
    },

    ...overrides,
  };
}

function createPlatformState(overrides = {}) {
  return {
    instagram: {
      status: "queued",

      format: "image",

      ...overrides,
    },
  };
}

// ==================================================
// CAPTION VALIDATION
// ==================================================

test("Instagram accepts one caption", () => {
  const result =
    validateInstagramCaption([
      "Useful household organization advice.",
    ]);

  assert.equal(
    result.caption,
    "Useful household organization advice."
  );
});

test("Empty captions are allowed with a warning", () => {
  const result =
    validateInstagramCaption([]);

  assert.equal(
    result.caption,
    ""
  );

  assert.equal(
    result.warnings.length,
    1
  );
});

test("Instagram captions are not automatically split", () => {
  assert.throws(
    () =>
      validateInstagramCaption([
        "First segment.",
        "Second segment.",
      ]),

    /one caption/
  );
});

test("A 2200-character caption is accepted", () => {
  const result =
    validateInstagramCaption([
      "a".repeat(2200),
    ]);

  assert.equal(
    result.characterCount,
    2200
  );
});

test("Captions exceeding the limit are rejected", () => {
  assert.throws(
    () =>
      validateInstagramCaption([
        "a".repeat(2201),
      ]),

    /2200/
  );
});

test("Unicode hashtags are counted", () => {
  assert.equal(
    countInstagramHashtags(
      "#Organization #Café #家"
    ),

    3
  );
});

test("URL fragments are not counted as hashtags", () => {
  assert.equal(
    countInstagramHashtags(
      "https://example.com/#section #Example"
    ),

    1
  );
});

test("Five hashtags are accepted", () => {
  const result =
    validateInstagramCaption([
      "#One #Two #Three #Four #Five",
    ]);

  assert.equal(
    result.hashtagCount,
    5
  );
});

test("Excessive hashtags are rejected", () => {
  assert.throws(
    () =>
      validateInstagramCaption([
        "#One #Two #Three #Four #Five #Six",
      ]),

    /five-hashtag/
  );
});

// ==================================================
// CONTENT RESOLUTION
// ==================================================

test("Instagram inherits shared content", () => {
  const result =
    resolveInstagramContent(
      createPost(),

      config
    );

  assert.equal(
    result.accountId,
    "garretts_dev_desk"
  );

  assert.deepEqual(
    result.posts,

    [
      "Shared campaign caption.",
    ]
  );

  assert.equal(
    result.media.length,
    1
  );
});

test("Instagram can override shared captions", () => {
  const item =
    createPost({
      platforms:
        createPlatformState({
          posts: [
            "Instagram-specific caption.",
          ],
        }),
    });

  const result =
    resolveInstagramContent(
      item,
      config
    );

  assert.deepEqual(
    result.posts,

    [
      "Instagram-specific caption.",
    ]
  );
});

test("Instagram can override shared schedule", () => {
  const item =
    createPost({
      platforms:
        createPlatformState({
          scheduled_at:
            "2027-01-05T12:00:00-05:00",
        }),
    });

  const result =
    resolveInstagramContent(
      item,
      config
    );

  assert.equal(
    result.scheduledAt.toISOString(),

    "2027-01-05T17:00:00.000Z"
  );
});

test("Explicit empty captions override shared text", () => {
  const item =
    createPost({
      platforms:
        createPlatformState({
          posts: [],
        }),
    });

  const result =
    resolveInstagramContent(
      item,
      config
    );

  assert.deepEqual(
    result.posts,
    []
  );
});

test("Instagram media overrides do not inherit unrelated alt text", () => {
  const item =
    createPost({
      alt: [
        "Shared image alt text.",
      ],

      platforms:
        createPlatformState({
          media: [
            {
              type: "image",

              path:
                "media/instagram/override.jpg",
            },
          ],
        }),
    });

  const result =
    resolveInstagramContent(
      item,
      config
    );

  assert.deepEqual(
    result.alt,
    []
  );
});

test("Explicit Instagram alt overrides are retained", () => {
  const item =
    createPost({
      platforms:
        createPlatformState({
          alt: [
            "Instagram accessibility text.",
          ],
        }),
    });

  const result =
    resolveInstagramContent(
      item,
      config
    );

  assert.deepEqual(
    result.alt,

    [
      "Instagram accessibility text.",
    ]
  );
});

test("Unknown Instagram formats are rejected", () => {
  assert.throws(
    () =>
      resolveInstagramContent(
        createPost({
          platforms:
            createPlatformState({
              format: "story",
            }),
        }),

        config
      ),

    /format/
  );
});

test("Reels default to share_to_feed true", () => {
  const result =
    resolveInstagramContent(
      createPost({
        platforms:
          createPlatformState({
            format: "reel",
          }),
      }),

      config
    );

  assert.equal(
    result.options.shareToFeed,
    true
  );
});

test("Reels can explicitly disable feed sharing", () => {
  const result =
    resolveInstagramContent(
      createPost({
        platforms:
          createPlatformState({
            format: "reel",

            share_to_feed: false,
          }),
      }),

      config
    );

  assert.equal(
    result.options.shareToFeed,
    false
  );
});

test("Non-Boolean share_to_feed values are rejected", () => {
  assert.throws(
    () =>
      resolveInstagramContent(
        createPost({
          platforms:
            createPlatformState({
              format: "reel",

              share_to_feed: "false",
            }),
        }),

        config
      ),

    /share_to_feed/
  );
});

test("Feed sharing options are restricted to reels", () => {
  assert.throws(
    () =>
      resolveInstagramContent(
        createPost({
          platforms:
            createPlatformState({
              share_to_feed: true,
            }),
        }),

        config
      ),

    /share_to_feed/
  );
});

// ==================================================
// PUBLICATION HISTORY SAFEGUARDS
// ==================================================

test("Previously posted Instagram entries cannot be previewed as new", () => {
  assert.throws(
    () =>
      resolveInstagramContent(
        createPost({
          platforms:
            createPlatformState({
              status: "posted",
            }),
        }),

        config
      ),

    /queued publication/
  );
});

test("Queued entries with publication history are rejected", () => {
  assert.throws(
    () =>
      resolveInstagramContent(
        createPost({
          platforms:
            createPlatformState({
              published_posts: [
                {
                  index: 0,

                  id: "123456",
                },
              ],
            }),
        }),

        config
      ),

    /publication history/
  );
});

test("Top-level publication status is rejected", () => {
  assert.throws(
    () =>
      resolveInstagramContent(
        createPost({
          status: "queued",
        }),

        config
      ),

    /per platform/
  );
});

test("Content resolution does not mutate the queue", () => {
  const item = createPost();

  const original =
    structuredClone(item);

  resolveInstagramContent(
    item,
    config
  );

  assert.deepEqual(
    item,
    original
  );
});

// ==================================================
// COMPLETE VALIDATION
// ==================================================

test("Complete validation combines caption and media results", () => {
  const result =
    validateInstagramContent(
      createPost(),

      config,

      {
        mediaValidator({
          format,
          media,
        }) {
          assert.equal(
            format,
            "image"
          );

          assert.equal(
            media.length,
            1
          );

          return [
            {
              path: media[0].path,

              warnings: [
                "Example media warning.",
              ],
            },
          ];
        },
      }
    );

  assert.equal(
    result.caption,

    "Shared campaign caption."
  );

  assert.equal(
    result.media.length,
    1
  );

  assert.equal(
    result.warnings[0],

    "Media 1: Example media warning."
  );
});

// ==================================================
// LOCAL MEDIA INTEGRATION
// ==================================================

function createLocalMediaFixture(t) {
  const mediaRoot =
    path.join(
      ROOT_DIR,
      "media"
    );

  fs.mkdirSync(
    mediaRoot,

    { recursive: true }
  );

  const temporary =
    fs.mkdtempSync(
      path.join(
        mediaRoot,
        "instagram-test-"
      )
    );

  t.after(() => {
    fs.rmSync(
      temporary,

      {
        recursive: true,

        force: true,
      }
    );
  });

  const filenames = [
    "slide-01.jpg",
    "slide-02.jpg",
  ];

  return filenames.map(
    (filename) => {
      const absolutePath =
        path.join(
          temporary,
          filename
        );

      // These files are only placeholders.
      // FFprobe data is injected below.

      fs.writeFileSync(
        absolutePath,

        "synthetic test media"
      );

      return {
        type: "image",

        path:
          path.relative(
            ROOT_DIR,
            absolutePath
          ).split(path.sep).join("/"),

        alt:
          "Example carousel slide.",
      };
    }
  );
}

function mockImageInspection(overrides = {}) {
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

test("Compatible carousel images validate through shared media normalization", (t) => {
  const media =
    createLocalMediaFixture(t);

  const result =
    validateInstagramMedia({
      format: "carousel",

      media,

      config,

      inspectImpl() {
        return mockImageInspection();
      },
    });

  assert.equal(
    result.length,
    2
  );

  assert.ok(
    result.every(
      (item) =>
        item.mimeType === "image/jpeg"
    )
  );
});

test("Carousel aspect ratio mismatches are rejected", (t) => {
  const media =
    createLocalMediaFixture(t);

  assert.throws(
    () =>
      validateInstagramMedia({
        format: "carousel",

        media,

        config,

        inspectImpl(filename) {
          return mockImageInspection(
            filename.endsWith(
              "slide-02.jpg"
            )
              ? { height: 1080 }
              : {}
          );
        },
      }),

    /matching aspect ratios/
  );
});

test("Duplicate carousel media paths are rejected", (t) => {
  const media =
    createLocalMediaFixture(t);

  assert.throws(
    () =>
      validateInstagramMedia({
        format: "carousel",

        media: [
          media[0],
          media[0],
        ],

        config,

        inspectImpl() {
          return mockImageInspection();
        },
      }),

    /Duplicate/
  );
});

// ==================================================
// PREVIEW ARGUMENTS
// ==================================================

test("Preview accepts a repository-relative example file", () => {
  const options =
    parsePreviewArguments([
      "--file=examples/instagram/carousel.json",
    ]);

  assert.equal(
    options.file,

    "examples/instagram/carousel.json"
  );
});

test("Preview requires an input file", () => {
  assert.throws(
    () => parsePreviewArguments([]),

    /--file/
  );
});

test("URL preview requires both repository and commit SHA", () => {
  assert.throws(
    () =>
      parsePreviewArguments([
        "--file=examples/instagram/carousel.json",

        "--repository=example/social-scheduler",
      ]),

    /supplied together/
  );
});

test("Unknown preview arguments are rejected", () => {
  assert.throws(
    () =>
      parsePreviewArguments([
        "--file=examples/instagram/carousel.json",

        "--publish",
      ]),

    /Unknown/
  );
});

// ==================================================
// OFFLINE PREVIEW INTEGRATION
// ==================================================

test("Offline preview validates a complete carousel entry", (t) => {
  const media =
    createLocalMediaFixture(t);

  const item =
    createPost({
      platforms:
        createPlatformState({
          format: "carousel",

          media,
        }),
    });

  const original =
    structuredClone(item);

  const result =
    buildInstagramPreviews({
      items: [item],

      config,

      inspectImpl() {
        return mockImageInspection();
      },
    });

  assert.equal(
    result.previews.length,
    1
  );

  assert.equal(
    result.errors.length,
    0
  );

  assert.equal(
    result.previews[0].media.length,
    2
  );

  assert.deepEqual(
    item,
    original
  );
});

test("Offline preview reports invalid entries without publishing", () => {
  const result =
    buildInstagramPreviews({
      items: [
        createPost({
          platforms:
            createPlatformState({
              format: "unknown",
            }),
        }),
      ],

      config,
    });

  assert.equal(
    result.previews.length,
    0
  );

  assert.equal(
    result.errors.length,
    1
  );
});

test("Duplicate preview content IDs are rejected", () => {
  assert.throws(
    () =>
      buildInstagramPreviews({
        items: [
          createPost(),

          createPost(),
        ],

        config,
      }),

    /Duplicate content IDs/
  );
});
