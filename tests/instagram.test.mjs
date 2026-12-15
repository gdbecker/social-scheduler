
import test from "node:test";
import assert from "node:assert/strict";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  createInstagramAdapter,
  prepareInstagramContent,
  waitForInstagramContainer,
} from "../scripts/platforms/instagram.mjs";

import {
  requestInstagramPublishing,
} from "../scripts/shared/instagram-api.mjs";

// ==================================================
// TEST CONFIGURATION
// ==================================================

const config = loadConfig();

const USER_ID =
  "17841400000000001";

const MEDIA_ID =
  "18000000000000001";

const TOKEN =
  "synthetic-instagram-access-token";

const env = {
  INSTAGRAM_AUTH_MODE:
    "unified_login",

  INSTAGRAM_API_VERSION:
    "v25.0",

  INSTAGRAM_GDD_USER_ID:
    USER_ID,

  INSTAGRAM_GDD_USERNAME:
    "gdd_example",

  INSTAGRAM_GDD_ACCESS_TOKEN:
    TOKEN,

  INSTAGRAM_PUBLISHING_ENABLED:
    "true",

  GITHUB_REPOSITORY:
    "example/social-scheduler",

  MEDIA_COMMIT_SHA:
    "a".repeat(40),
};

// ==================================================
// MEDIA FIXTURES
// ==================================================

function imageMedia(
  name = "slide-01.jpg"
) {
  return {
    type: "image",

    path:
      `media/instagram/${name}`,

    absolutePath:
      `/example/media/instagram/${name}`,

    sizeBytes: 500000,

    mimeType: "image/jpeg",

    url: null,

    alt: "Example educational graphic.",
  };
}

function videoMedia() {
  return {
    type: "video",

    path:
      "media/instagram/example.mp4",

    absolutePath:
      "/example/media/instagram/example.mp4",

    sizeBytes: 4000000,

    mimeType: "video/mp4",

    url: null,

    alt: "",
  };
}

function inspectImpl(filename) {
  if (filename.endsWith(".mp4")) {
    return {
      container:
        "mov,mp4,m4a,3gp,3g2,mj2",

      majorBrand: "isom",

      codec: "h264",

      width: 1080,

      height: 1920,

      rotation: 0,

      pixelFormat: "yuv420p",

      sampleAspectRatio: "1:1",

      fieldOrder: "progressive",

      duration: 5,

      frameRate: 30,

      videoBitRate: 4000000,

      audioStreams: [
        {
          codec: "aac",
          sampleRate: 48000,
        },
      ],
    };
  }

  return {
    container: "jpeg_pipe",

    codec: "mjpeg",

    width: 1080,

    height: 1350,

    rotation: 0,

    sampleAspectRatio: "1:1",
  };
}

// ==================================================
// PUBLICATION FIXTURE
// ==================================================

function createPost(
  format = "image",

  overrides = {}
) {
  let media;

  switch (format) {
    case "carousel":
      media = [
        imageMedia("slide-01.jpg"),
        imageMedia("slide-02.jpg"),
        imageMedia("slide-03.jpg"),
      ];
      break;

    case "reel":
      media = [
        videoMedia(),
      ];
      break;

    default:
      media = [
        imageMedia(),
      ];
  }

  return {
    id:
      "instagram-publishing-test",

    accountId:
      "garretts_dev_desk",

    platform:
      "instagram",

    posts: [
      "Helpful educational content. #Example",
    ],

    media,

    options: {
      format,

      shareToFeed: true,
    },

    scheduledAt:
      new Date(
        "2027-01-05T14:15:00Z"
      ),

    ...overrides,
  };
}

// ==================================================
// MOCK META API
// ==================================================

function createMockApi({
  wrongIdentity = false,

  failCreation = false,

  failPublication = false,

  processingStatuses = ["FINISHED"],
} = {}) {
  const calls = [];

  const containers = new Set();

  let containerCounter = 0;

  let statusCounter = 0;

  async function fetchImpl(
    input,

    options = {}
  ) {
    const url = new URL(input);

    const method =
      options.method ?? "GET";

    const endpoint =
      url.pathname.replace(
        /^\/v\d+\.\d+\//,
        ""
      );

    const authorization =
      new Headers(options.headers)
        .get("Authorization");

    assert.equal(
      url.origin,
      "https://graph.facebook.com"
    );

    assert.equal(
      authorization,
      `Bearer ${TOKEN}`
    );

    assert.equal(
      url.searchParams.has(
        "access_token"
      ),
      false
    );

    const body =
      options.body
        ? Object.fromEntries(
            new URLSearchParams(
              options.body
            )
          )
        : {};

    calls.push({
      endpoint,

      method,

      body,

      fields:
        url.searchParams.get("fields"),
    });

    // --------------------------------------
    // Account discovery
    // --------------------------------------

    if (
      method === "GET" &&
      endpoint ===
        "me/assigned_instagram_accounts"
    ) {
      return Response.json({
        data: [
          {
            id:
              wrongIdentity
                ? "99999"
                : USER_ID,

            username:
              "gdd_example",
          },
        ],
      });
    }

    // --------------------------------------
    // Create media container
    // --------------------------------------

    if (
      method === "POST" &&
      endpoint === `${USER_ID}/media`
    ) {
      if (failCreation) {
        return Response.json(
          {
            error: {
              code: 100,

              message:
                "Simulated creation failure.",
            },
          },

          { status: 400 }
        );
      }

      const id =
        String(
          10000 +
          ++containerCounter
        );

      containers.add(id);

      return Response.json({
        id,
      });
    }

    // --------------------------------------
    // Container processing status
    // --------------------------------------

    if (
      method === "GET" &&
      containers.has(endpoint)
    ) {
      const index =
        Math.min(
          statusCounter++,
          processingStatuses.length - 1
        );

      return Response.json({
        id: endpoint,

        status_code:
          processingStatuses[index],
      });
    }

    // --------------------------------------
    // Publish media container
    // --------------------------------------

    if (
      method === "POST" &&
      endpoint ===
        `${USER_ID}/media_publish`
    ) {
      assert.ok(
        containers.has(
          body.creation_id
        )
      );

      if (failPublication) {
        throw new Error(
          "Simulated network failure."
        );
      }

      return Response.json({
        id: MEDIA_ID,
      });
    }

    throw new Error(
      "Unexpected Instagram API request."
    );
  }

  return {
    calls,
    fetchImpl,
  };
}

// ==================================================
// ADAPTER FIXTURE
// ==================================================

function createFixture(
  apiOptions = {},

  envOverrides = {}
) {
  const api =
    createMockApi(apiOptions);

  const adapter =
    createInstagramAdapter({
      env: {
        ...env,
        ...envOverrides,
      },

      fetchImpl:
        api.fetchImpl,

      inspectImpl,

      async sleepImpl() {
        // No real delay in tests.
      },
    });

  function prepare(
    post,

    assertAllowed =
      () => {}
  ) {
    return adapter.prepare({
      post,

      config,

      logger: console,

      assertAllowed,
    });
  }

  function publish(
    post,

    segment,

    assertAllowed =
      () => {}
  ) {
    return adapter.publishSegment({
      post,

      config,

      segment,

      index: 0,

      logger: console,

      assertAllowed,
    });
  }

  return {
    api,
    prepare,
    publish,
  };
}

// ==================================================
// OFFLINE PREPARATION
// ==================================================

test("Instagram preparation validates one complete caption", () => {
  const result =
    prepareInstagramContent(
      createPost(),

      { inspectImpl }
    );

  assert.equal(
    result.format,
    "image"
  );

  assert.equal(
    result.media.length,
    1
  );

  assert.equal(
    result.caption,
    "Helpful educational content. #Example"
  );
});

test("Carousel preparation retains every slide", () => {
  const result =
    prepareInstagramContent(
      createPost("carousel"),

      { inspectImpl }
    );

  assert.equal(
    result.media.length,
    3
  );
});

test("Incorrect Instagram media counts are rejected", () => {
  assert.throws(
    () =>
      prepareInstagramContent(
        createPost("image", {
          media: [],
        }),

        { inspectImpl }
      ),

    /exactly one/
  );
});

// ==================================================
// IMAGE PUBLICATION
// ==================================================

test("Instagram creates and publishes a single image", async () => {
  const fixture =
    createFixture();

  const post =
    createPost();

  const prepared =
    await fixture.prepare(post);

  assert.equal(
    prepared.length,
    1
  );

  const creation =
    fixture.api.calls.find(
      (call) =>
        call.method === "POST" &&
        call.endpoint.endsWith(
          "/media"
        )
    );

  assert.equal(
    creation.body.caption,
    post.posts[0]
  );

  assert.equal(
    creation.body.alt_text,
    post.media[0].alt
  );

  assert.ok(
    creation.body.image_url.includes(
      env.MEDIA_COMMIT_SHA
    )
  );

  // Preparation alone must not publish.

  assert.equal(
    fixture.api.calls.filter(
      (call) =>
        call.endpoint.endsWith(
          "/media_publish"
        )
    ).length,
    0
  );

  const published =
    await fixture.publish(
      post,

      prepared[0]
    );

  assert.equal(
    published.id,
    MEDIA_ID
  );
});

// ==================================================
// CAROUSEL PUBLICATION
// ==================================================

test("Instagram carousel creates children and one parent", async () => {
  const fixture =
    createFixture();

  const post =
    createPost("carousel");

  const prepared =
    await fixture.prepare(post);

  const creations =
    fixture.api.calls.filter(
      (call) =>
        call.method === "POST" &&
        call.endpoint.endsWith(
          "/media"
        )
    );

  assert.equal(
    creations.length,
    4
  );

  for (const child of creations.slice(0, 3)) {
    assert.equal(
      child.body.is_carousel_item,
      "true"
    );

    assert.equal(
      Object.hasOwn(
        child.body,
        "caption"
      ),
      false
    );
  }

  const parent =
    creations.at(-1);

  assert.equal(
    parent.body.media_type,
    "CAROUSEL"
  );

  assert.equal(
    parent.body.children,
    "10001,10002,10003"
  );

  assert.equal(
    parent.body.caption,
    post.posts[0]
  );

  // Three slides, one published segment.

  assert.equal(
    prepared.length,
    1
  );

  const result =
    await fixture.publish(
      post,
      prepared[0]
    );

  assert.equal(
    result.id,
    MEDIA_ID
  );

  const publications =
    fixture.api.calls.filter(
      (call) =>
        call.endpoint.endsWith(
          "/media_publish"
        )
    );

  assert.equal(
    publications.length,
    1
  );

  assert.equal(
    publications[0].body.creation_id,
    "10004"
  );
});

// ==================================================
// REEL PUBLICATION
// ==================================================

test("Instagram creates a Reel container using video_url", async () => {
  const fixture =
    createFixture();

  const post =
    createPost("reel");

  const prepared =
    await fixture.prepare(post);

  const creation =
    fixture.api.calls.find(
      (call) =>
        call.method === "POST"
    );

  assert.equal(
    creation.body.media_type,
    "REELS"
  );

  assert.equal(
    creation.body.share_to_feed,
    "true"
  );

  assert.ok(
    creation.body.video_url
      .endsWith(".mp4")
  );

  const result =
    await fixture.publish(
      post,
      prepared[0]
    );

  assert.equal(
    result.id,
    MEDIA_ID
  );
});

test("Reels preserve explicit share_to_feed false", async () => {
  const fixture =
    createFixture();

  await fixture.prepare(
    createPost("reel", {
      options: {
        format: "reel",
        shareToFeed: false,
      },
    })
  );

  const creation =
    fixture.api.calls.find(
      (call) =>
        call.method === "POST"
    );

  assert.equal(
    creation.body.share_to_feed,
    "false"
  );
});

// ==================================================
// PROCESSING AND FAILURE HANDLING
// ==================================================

test("Container polling waits for FINISHED", async () => {
  const fixture =
    createFixture({
      processingStatuses: [
        "IN_PROGRESS",
        "FINISHED",
      ],
    });

  await fixture.prepare(
    createPost("reel")
  );

  const statusRequests =
    fixture.api.calls.filter(
      (call) =>
        call.fields ===
          "status_code"
    );

  assert.equal(
    statusRequests.length,
    2
  );
});

test("Container processing errors prevent publication", async () => {
  const fixture =
    createFixture({
      processingStatuses: [
        "ERROR",
      ],
    });

  await assert.rejects(
    () =>
      fixture.prepare(
        createPost()
      ),

    /processing failed/
  );

  assert.equal(
    fixture.api.calls.some(
      (call) =>
        call.endpoint.endsWith(
          "/media_publish"
        )
    ),
    false
  );
});

test("Container creation failures prevent publication", async () => {
  const fixture =
    createFixture({
      failCreation: true,
    });

  await assert.rejects(
    () =>
      fixture.prepare(
        createPost()
      )
  );

  assert.equal(
    fixture.api.calls.some(
      (call) =>
        call.endpoint.endsWith(
          "/media_publish"
        )
    ),
    false
  );
});

test("Container polling is bounded", async () => {
  let calls = 0;

  let time = 0;

  await assert.rejects(
    () =>
      waitForInstagramContainer({
        containerId:
          "12345",

        async readGraph() {
          calls += 1;

          return {
            status_code:
              "IN_PROGRESS",
          };
        },

        clockMs() {
          return time;
        },

        async sleepImpl(ms) {
          time += ms;
        },

        pollIntervalMs: 1000,

        timeoutMs: 3000,
      }),

    /timed out/
  );

  assert.equal(
    calls,
    3
  );
});

test("An already published container requires reconciliation", async () => {
  await assert.rejects(
    () =>
      waitForInstagramContainer({
        containerId:
          "12345",

        async readGraph() {
          return {
            status_code:
              "PUBLISHED",
          };
        },
      }),

    /already published/
  );
});

test("Failed publication requests are not automatically retried", async () => {
  const fixture =
    createFixture({
      failPublication: true,
    });

  const post =
    createPost();

  const prepared =
    await fixture.prepare(post);

  await assert.rejects(
    () =>
      fixture.publish(
        post,

        prepared[0]
      )
  );

  const publications =
    fixture.api.calls.filter(
      (call) =>
        call.endpoint.endsWith(
          "/media_publish"
        )
    );

  assert.equal(
    publications.length,
    1
  );
});

// ==================================================
// OPERATIONAL SAFEGUARDS
// ==================================================

test("Disabled Instagram publishing makes no API requests", async () => {
  const fixture =
    createFixture(
      {},

      {
        INSTAGRAM_PUBLISHING_ENABLED:
          "false",
      }
    );

  await assert.rejects(
    () =>
      fixture.prepare(
        createPost()
      ),

    /disabled/
  );

  assert.equal(
    fixture.api.calls.length,
    0
  );
});

test("Incorrect account identity prevents media creation", async () => {
  const fixture =
    createFixture({
      wrongIdentity: true,
    });

  await assert.rejects(
    () =>
      fixture.prepare(
        createPost()
      ),

    /identity mismatch/
  );

  assert.equal(
    fixture.api.calls.some(
      (call) =>
        call.method === "POST"
    ),

    false
  );
});

test("The final scheduling guard prevents a publication", async () => {
  const fixture =
    createFixture();

  const post =
    createPost();

  const prepared =
    await fixture.prepare(post);

  await assert.rejects(
    () =>
      fixture.publish(
        post,

        prepared[0],

        () => {
          throw new Error(
            "Publishing window closed."
          );
        }
      ),

    /window closed/
  );

  assert.equal(
    fixture.api.calls.some(
      (call) =>
        call.endpoint.endsWith(
          "/media_publish"
        )
    ),

    false
  );
});

test("Instagram publishing requires a commit-pinned media URL", async () => {
  const fixture =
    createFixture(
      {},

      {
        MEDIA_COMMIT_SHA: "main",
      }
    );

  await assert.rejects(
    () =>
      fixture.prepare(
        createPost()
      ),

    /commit SHA/
  );

  assert.equal(
    fixture.api.calls.some(
      (call) =>
        call.method === "POST"
    ),

    false
  );
});

test("Instagram publication results contain no credentials", async () => {
  const fixture =
    createFixture();

  const post =
    createPost();

  const prepared =
    await fixture.prepare(post);

  const result =
    await fixture.publish(
      post,

      prepared[0]
    );

  assert.equal(
    JSON.stringify(prepared)
      .includes(TOKEN),
    false
  );

  assert.equal(
    JSON.stringify(result)
      .includes(TOKEN),
    false
  );
});

// ==================================================
// WRITE ENDPOINT RESTRICTIONS
// ==================================================

test("The publishing helper rejects unrelated write endpoints", async () => {
  await assert.rejects(
    () =>
      requestInstagramPublishing({
        endpoint:
          `${USER_ID}/comments`,

        accessToken: TOKEN,

        async fetchImpl() {
          assert.fail(
            "Unexpected API request."
          );
        },
      }),

    /Unsupported Instagram/
  );
});

test("The publishing helper rejects credentials in form parameters", async () => {
  await assert.rejects(
    () =>
      requestInstagramPublishing({
        endpoint:
          `${USER_ID}/media`,

        accessToken: TOKEN,

        params: {
          access_token:
            TOKEN,
        },

        async fetchImpl() {
          assert.fail(
            "Unexpected API request."
          );
        },
      }),

    /Credential parameters/
  );
});
