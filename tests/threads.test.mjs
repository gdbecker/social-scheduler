
import test from "node:test";
import assert from "node:assert/strict";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  requestJson,
} from "../scripts/shared/http.mjs";

import {
  createThreadsAdapter,
  prepareThreadsText,
  validateThreadsMedia,
  resolveThreadsMediaUrl,
} from "../scripts/platforms/threads.mjs";

const config = loadConfig();

const credentials = {
  user_id: "123456789",

  access_token:
    "test-only-threads-token",
};

function createPost(overrides = {}) {
  return {
    id: "threads-test-001",

    accountId:
      "garretts_dev_desk",

    platform: "threads",

    posts: [
      "Example Threads post.",
    ],

    media: [],
    alt: [],
    options: {},

    ...overrides,
  };
}

function createImage(overrides = {}) {
  return {
    type: "image",

    path:
      "media/example.png",

    absolutePath:
      "/test-fixtures/example.png",

    url: null,

    mimeType:
      "image/png",

    sizeBytes: 100,

    alt: "Example image.",

    ...overrides,
  };
}

function createVideo(overrides = {}) {
  return createImage({
    type: "video",

    path:
      "media/example.mp4",

    absolutePath:
      "/test-fixtures/example.mp4",

    mimeType:
      "video/mp4",

    alt: "Example video.",

    ...overrides,
  });
}

function createContext(
  post = createPost()
) {
  return {
    post,
    credentials,
    config,

    logger: {
      info() {},
      warn() {},
      error() {},
      success() {},
    },

    assertAllowed() {},
  };
}

// ==================================================
// MOCK GRAPH API
// ==================================================

function createMockApi({
  containerStatuses = ["FINISHED"],

  failCreation = false,

  failPublication = false,
} = {}) {
  const calls = [];

  const statusChecks = new Map();

  let nextId = 1000;

  async function fetchImpl(
    input,
    options
  ) {
    const url = new URL(input);

    const params = Object.fromEntries(
      options.body instanceof URLSearchParams
        ? options.body
        : url.searchParams
    );

    calls.push({
      path: url.pathname,

      method: options.method,

      params,

      headers: options.headers,
    });

    if (
      options.method === "POST" &&
      url.pathname.endsWith("/threads")
    ) {
      if (failCreation) {
        return Response.json(
          {
            error: {
              code: 100,
            },
          },
          {
            status: 400,
          }
        );
      }

      nextId += 1;

      return Response.json({
        id: String(nextId),
      });
    }

    if (
      options.method === "POST" &&
      url.pathname.endsWith(
        "/threads_publish"
      )
    ) {
      if (failPublication) {
        throw new Error(
          "Simulated network failure."
        );
      }

      nextId += 1;

      return Response.json({
        id: String(nextId),
      });
    }

    if (options.method === "GET") {
      const id = url.pathname
        .split("/")
        .at(-1);

      const count =
        statusChecks.get(id) ?? 0;

      statusChecks.set(id, count + 1);

      const status =
        containerStatuses[
          Math.min(
            count,
            containerStatuses.length - 1
          )
        ];

      return Response.json({
        id,
        status,
      });
    }

    throw new Error(
      "Unexpected mock API request."
    );
  }

  return {
    calls,
    fetchImpl,
  };
}

function createFixture(options = {}) {
  const api = createMockApi(options);

  let currentTime = 0;

  const adapter =
    createThreadsAdapter({
      fetchImpl: api.fetchImpl,

      clockMs:
        () => currentTime,

      async sleepImpl(milliseconds) {
        currentTime += milliseconds;
      },

      env: {
        GITHUB_REPOSITORY:
          "example/social-scheduler",

        MEDIA_COMMIT_SHA:
          "0123456789abcdef",
      },
    });

  return {
    api,
    adapter,
  };
}

function creations(api) {
  return api.calls.filter(
    (call) =>
      call.method === "POST" &&
      call.path.endsWith("/threads")
  );
}

function publications(api) {
  return api.calls.filter(
    (call) =>
      call.method === "POST" &&
      call.path.endsWith(
        "/threads_publish"
      )
  );
}

// ==================================================
// TEXT VALIDATION
// ==================================================

test("Threads accepts short text", () => {
  assert.deepEqual(
    prepareThreadsText(
      ["Example post."],
      0,
      config
    ),
    ["Example post."]
  );
});

test("Threads rejects text over the configured limit", () => {
  assert.throws(() => {
    prepareThreadsText(
      ["a".repeat(501)],
      0,
      config
    );
  });
});

test("Threads supports media-only content", () => {
  assert.deepEqual(
    prepareThreadsText(
      [],
      1,
      config
    ),
    [""]
  );
});

test("Threads rejects empty content", () => {
  assert.throws(() => {
    prepareThreadsText(
      [],
      0,
      config
    );
  });
});

test("Threads rejects multi-segment media entries", () => {
  assert.throws(() => {
    prepareThreadsText(
      ["First", "Second"],
      1,
      config
    );
  });
});

// ==================================================
// MEDIA VALIDATION
// ==================================================

test("Threads accepts images and videos", () => {
  assert.doesNotThrow(() => {
    validateThreadsMedia(
      [
        createImage(),
        createVideo(),
      ],
      config
    );
  });
});

test("Unsupported MIME types are rejected", () => {
  assert.throws(() => {
    validateThreadsMedia(
      [
        createImage({
          mimeType: "image/webp",
        }),
      ],
      config
    );
  });
});

test("Threads enforces its configured media limit", () => {
  assert.throws(() => {
    validateThreadsMedia(
      Array.from(
        { length: 11 },
        () => createImage()
      ),
      config
    );
  });
});

test("GitHub raw URLs use encoded media paths", () => {
  const result = resolveThreadsMediaUrl(
    createImage({
      path: "media/my image.png",
    }),

    {
      repository:
        "example/social-scheduler",

      ref: "main",
    }
  );

  assert.equal(
    result,

    "https://raw.githubusercontent.com/example/social-scheduler/main/media/my%20image.png"
  );
});

test("Explicit external media URLs take precedence", () => {
  assert.equal(
    resolveThreadsMediaUrl(
      createImage({
        url:
          "https://example.com/image.png",
      })
    ),

    "https://example.com/image.png"
  );
});

test("Non-HTTPS media URLs are rejected", () => {
  assert.throws(() => {
    resolveThreadsMediaUrl(
      createImage({
        url:
          "http://example.com/image.png",
      })
    );
  });
});

test("Media traversal paths are rejected", () => {
  assert.throws(() => {
    resolveThreadsMediaUrl(
      createImage({
        path: "media/../secret.png",
      }),

      {
        repository:
          "example/social-scheduler",

        ref: "main",
      }
    );
  });
});

// ==================================================
// CONTAINER PREPARATION
// ==================================================

test("Text preparation creates an unpublished TEXT container", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const prepared =
    await adapter.prepare(
      createContext()
    );

  assert.equal(prepared.length, 1);

  assert.equal(
    creations(api)[0].params.media_type,
    "TEXT"
  );

  assert.equal(
    creations(api)[0].params.auto_publish_text,
    "false"
  );

  assert.equal(
    publications(api).length,
    0
  );
});

test("Image preparation supplies image URL and alt text", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  await adapter.prepare(
    createContext(
      createPost({
        media: [createImage()],
      })
    )
  );

  const params =
    creations(api)[0].params;

  assert.equal(
    params.media_type,
    "IMAGE"
  );

  assert.equal(
    params.alt_text,
    "Example image."
  );

  assert.match(
    params.image_url,
    /0123456789abcdef\/media\/example\.png$/
  );
});

test("Video preparation supplies a video URL", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  await adapter.prepare(
    createContext(
      createPost({
        media: [createVideo()],
      })
    )
  );

  const params =
    creations(api)[0].params;

  assert.equal(
    params.media_type,
    "VIDEO"
  );

  assert.ok(params.video_url);

  assert.equal(
    params.image_url,
    undefined
  );
});

test("Carousels create child and parent containers", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const prepared =
    await adapter.prepare(
      createContext(
        createPost({
          media: [
            createImage(),
            createVideo(),
          ],
        })
      )
    );

  const calls = creations(api);

  assert.equal(calls.length, 3);

  assert.equal(
    calls[0].params.is_carousel_item,
    "true"
  );

  assert.equal(
    calls[1].params.is_carousel_item,
    "true"
  );

  assert.equal(
    calls[2].params.media_type,
    "CAROUSEL"
  );

  assert.equal(
    calls[2].params.children,
    "1001,1002"
  );

  assert.equal(
    prepared[0].creationId,
    "1003"
  );

  assert.equal(
    publications(api).length,
    0
  );
});

test("Multiple text segments create independent containers", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const prepared =
    await adapter.prepare(
      createContext(
        createPost({
          posts: [
            "First post.",
            "Second post.",
          ],
        })
      )
    );

  assert.equal(prepared.length, 2);

  assert.equal(
    creations(api).length,
    2
  );

  assert.equal(
    publications(api).length,
    0
  );
});

// ==================================================
// READINESS POLLING
// ==================================================

test("Container polling waits for FINISHED", async () => {
  const {
    adapter,
    api,
  } = createFixture({
    containerStatuses: [
      "IN_PROGRESS",
      "IN_PROGRESS",
      "FINISHED",
    ],
  });

  await adapter.prepare(
    createContext()
  );

  assert.equal(
    api.calls.filter(
      (call) => call.method === "GET"
    ).length,

    3
  );
});

test("Container processing errors stop preparation", async () => {
  const {
    adapter,
    api,
  } = createFixture({
    containerStatuses: [
      "ERROR",
    ],
  });

  await assert.rejects(
    () => adapter.prepare(
      createContext()
    ),

    /container processing failed/
  );

  assert.equal(
    publications(api).length,
    0
  );
});

test("Container polling cannot continue indefinitely", async () => {
  const {
    adapter,
  } = createFixture({
    containerStatuses: [
      "IN_PROGRESS",
    ],
  });

  await assert.rejects(
    () => adapter.prepare(
      createContext()
    ),

    /readiness timed out/
  );
});

test("Expired containers are rejected", async () => {
  const {
    adapter,
  } = createFixture({
    containerStatuses: [
      "EXPIRED",
    ],
  });

  await assert.rejects(
    () => adapter.prepare(
      createContext()
    ),

    /container expired/
  );
});

// ==================================================
// LIVE PUBLICATION CONTRACT
// ==================================================

test("Publication sends a prepared creation ID", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const context =
    createContext();

  const prepared =
    await adapter.prepare(context);

  const result =
    await adapter.publishSegment({
      ...context,

      segment: prepared[0],

      index: 0,
    });

  assert.equal(
    publications(api).length,
    1
  );

  assert.equal(
    publications(api)[0]
      .params.creation_id,

    prepared[0].creationId
  );

  assert.match(
    result.id,
    /^\d+$/
  );
});

test("Publication sends the token as a bearer credential", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  await adapter.prepare(
    createContext()
  );

  assert.equal(
    creations(api)[0]
      .headers.Authorization,

    `Bearer ${credentials.access_token}`
  );

  assert.equal(
    creations(api)[0]
      .params.access_token,

    undefined
  );
});

test("Ambiguous publication failures are not automatically retried", async () => {
  const {
    adapter,
    api,
  } = createFixture({
    failPublication: true,
  });

  const context =
    createContext();

  const prepared =
    await adapter.prepare(context);

  await assert.rejects(
    () => adapter.publishSegment({
      ...context,

      segment: prepared[0],
    })
  );

  assert.equal(
    publications(api).length,
    1
  );
});

test("Closed scheduling window prevents publication", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const context =
    createContext();

  const prepared =
    await adapter.prepare(context);

  await assert.rejects(
    () => adapter.publishSegment({
      ...context,

      segment: prepared[0],

      assertAllowed() {
        throw new Error(
          "Publishing window closed."
        );
      },
    })
  );

  assert.equal(
    publications(api).length,
    0
  );
});

// ==================================================
// SHARED HTTP CLIENT TESTS
// ==================================================

test("HTTP errors retain safe status and API codes", async () => {
  await assert.rejects(
    () => requestJson(
      "https://example.com",

      {
        async fetchImpl() {
          return Response.json(
            {
              error: {
                code: 190,

                message:
                  "Sensitive simulated response.",
              },
            },

            { status: 400 }
          );
        },
      }
    ),

    (error) => {
      assert.equal(
        error.status,
        400
      );

      assert.equal(
        error.apiCode,
        190
      );

      assert.ok(
        !error.message.includes(
          "Sensitive"
        )
      );

      return true;
    }
  );
});

test("HTTP requests reject redirects by default", async () => {
  await requestJson(
    "https://example.com",

    {
      async fetchImpl(url, options) {
        assert.equal(
          options.redirect,
          "error"
        );

        return Response.json({
          success: true,
        });
      },
    }
  );
});
