
import test from "node:test";
import assert from "node:assert/strict";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  graphemeCount,
  utf8ByteCount,
} from "../scripts/shared/text.mjs";

import {
  createBlueskyAdapter,
  prepareBlueskyText,
  validateBlueskyMedia,
  createTimedFetch,
} from "../scripts/platforms/bluesky.mjs";

// ==================================================
// TEST CONFIGURATION
// ==================================================

const config = loadConfig();

const credentials = {
  identifier: "example.bsky.social",

  app_password:
    "test-only-app-password",
};

const fixedDate =
  new Date("2027-01-05T14:22:00Z");

// ==================================================
// TEST FIXTURES
// ==================================================

function createLogger() {
  return {
    info() {},
    warn() {},
    error() {},
    success() {},
  };
}

function createImage(overrides = {}) {
  return {
    type: "image",

    path: "media/example.png",

    absolutePath:
      "/test-fixtures/example.png",

    mimeType: "image/png",

    sizeBytes: 100,

    alt: "Example image description.",

    ...overrides,
  };
}

function createPost(overrides = {}) {
  return {
    id: "bluesky-test-001",

    platform: "bluesky",

    accountId:
      "garretts_dev_desk",

    displayName:
      "Garrett's Dev Desk",

    scheduledAt: fixedDate,

    posts: [
      "Example Bluesky post.",
    ],

    media: [],

    alt: [],

    status: "queued",

    options: {},

    ...overrides,
  };
}

function createMockAgent({
  failLogin = false,

  failUpload = false,

  failPublish = false,

  invalidPublishResponse = false,
} = {}) {
  const calls = {
    login: [],
    upload: [],
    post: [],
    facets: [],
  };

  const agent = {
    calls,

    async login(input) {
      calls.login.push(input);

      if (failLogin) {
        throw new Error(
          "Simulated login failure."
        );
      }

      return {
        success: true,
      };
    },

    async uploadBlob(bytes, options) {
      calls.upload.push({
        bytes,
        options,
      });

      if (failUpload) {
        throw new Error(
          "Simulated upload failure."
        );
      }

      return {
        data: {
          blob: {
            $type: "blob",

            ref: {
              $link: "example-blob",
            },

            mimeType:
              options.encoding,

            size:
              bytes.byteLength,
          },
        },
      };
    },

    async post(record) {
      calls.post.push(record);

      if (failPublish) {
        throw new Error(
          "Simulated ambiguous publication failure."
        );
      }

      if (invalidPublishResponse) {
        return {};
      }

      const number =
        calls.post.length;

      return {
        uri:
          `at://did:plc:example/app.bsky.feed.post/test-${number}`,

        cid:
          `example-cid-${number}`,
      };
    },
  };

  return agent;
}

function createMockRichText(text) {
  return {
    text,

    facets: undefined,

    async detectFacets(agent) {
      agent.calls.facets.push(text);

      const url = text.match(
        /https?:\/\/[^\s]+/
      );

      if (url) {
        const start =
          url.index;

        const end =
          start + url[0].length;

        this.facets = [
          {
            index: {
              byteStart:
                Buffer.byteLength(
                  text.slice(0, start)
                ),

              byteEnd:
                Buffer.byteLength(
                  text.slice(0, end)
                ),
            },

            features: [
              {
                $type:
                  "app.bsky.richtext.facet#link",

                uri: url[0],
              },
            ],
          },
        ];
      }
    },
  };
}

function createAdapterFixture(
  mockOptions = {}
) {
  const agent = createMockAgent(
    mockOptions
  );

  const factoryCalls = [];

  const adapter =
    createBlueskyAdapter({
      agentFactory(settings) {
        factoryCalls.push(settings);

        return agent;
      },

      richTextFactory:
        createMockRichText,

      mediaReader() {
        return Buffer.alloc(100);
      },

      now: () => fixedDate,
    });

  return {
    adapter,
    agent,
    factoryCalls,
  };
}

function createContext(
  post = createPost()
) {
  return {
    post,
    credentials,
    config,

    logger: createLogger(),

    assertAllowed() {},
  };
}

// ==================================================
// TEXT PREPARATION TESTS
// ==================================================

test("Short Bluesky text remains unchanged", () => {
  const segments =
    prepareBlueskyText(
      ["Short example."],
      0,
      config
    );

  assert.deepEqual(
    segments,
    ["Short example."]
  );
});

test("Long text is expanded into Bluesky segments", () => {
  const text =
    "This is a longer example sentence. ".repeat(30);

  const segments =
    prepareBlueskyText(
      [text],
      0,
      config
    );

  assert.ok(
    segments.length > 1
  );

  for (const segment of segments) {
    assert.ok(
      graphemeCount(segment) <= 300
    );

    assert.ok(
      utf8ByteCount(segment) <= 3000
    );
  }
});

test("Image-only content receives an empty root text segment", () => {
  assert.deepEqual(
    prepareBlueskyText(
      [],
      1,
      config
    ),
    [""]
  );
});

test("Empty content without images is rejected", () => {
  assert.throws(() => {
    prepareBlueskyText(
      [],
      0,
      config
    );
  });
});

test("URLs remain intact during automatic segmentation", () => {
  const url =
    "https://example.com/a-useful-resource";

  const text =
    "Useful information for the reader. ".repeat(12) +
    url;

  const segments =
    prepareBlueskyText(
      [text],
      0,
      config
    );

  assert.ok(
    segments.some(
      (segment) =>
        segment.includes(url)
    )
  );
});

// ==================================================
// MEDIA VALIDATION TESTS
// ==================================================

test("Supported image types are accepted", () => {
  const images = [
    createImage({
      mimeType: "image/png",
    }),

    createImage({
      mimeType: "image/jpeg",
    }),

    createImage({
      mimeType: "image/webp",
    }),
  ];

  assert.doesNotThrow(() => {
    validateBlueskyMedia(
      images,
      config
    );
  });
});

test("Oversized images are rejected", () => {
  assert.throws(() => {
    validateBlueskyMedia(
      [
        createImage({
          sizeBytes: 2_000_001,
        }),
      ],
      config
    );
  });
});

test("Images exactly at the size limit are accepted", () => {
  assert.doesNotThrow(() => {
    validateBlueskyMedia(
      [
        createImage({
          sizeBytes: 2_000_000,
        }),
      ],
      config
    );
  });
});

test("Unsupported MIME types are rejected", () => {
  assert.throws(() => {
    validateBlueskyMedia(
      [
        createImage({
          mimeType: "image/gif",
        }),
      ],
      config
    );
  });
});

test("Video media is rejected", () => {
  assert.throws(() => {
    validateBlueskyMedia(
      [
        createImage({
          type: "video",
          mimeType: "video/mp4",
        }),
      ],
      config
    );
  });
});

test("More than four images are rejected", () => {
  const images = Array.from(
    { length: 5 },
    () => createImage()
  );

  assert.throws(() => {
    validateBlueskyMedia(
      images,
      config
    );
  });
});

test("External-only images are rejected", () => {
  assert.throws(() => {
    validateBlueskyMedia(
      [
        createImage({
          absolutePath: null,

          url:
            "https://example.com/image.png",
        }),
      ],
      config
    );
  });
});

// ==================================================
// AUTHENTICATION TESTS
// ==================================================

test("Bluesky adapter uses the supplied credentials", async () => {
  const {
    adapter,
    agent,
  } = createAdapterFixture();

  await adapter.prepare(
    createContext()
  );

  assert.deepEqual(
    agent.calls.login,
    [
      {
        identifier:
          credentials.identifier,

        password:
          credentials.app_password,
      },
    ]
  );
});

test("Authenticated sessions are reused for the same account", async () => {
  const {
    adapter,
    agent,
  } = createAdapterFixture();

  await adapter.prepare(
    createContext()
  );

  await adapter.prepare(
    createContext(
      createPost({
        id: "second-post",
      })
    )
  );

  assert.equal(
    agent.calls.login.length,
    1
  );
});

test("Different accounts create separate authenticated agents", async () => {
  const agents = [];

  const adapter =
    createBlueskyAdapter({
      agentFactory() {
        const agent =
          createMockAgent();

        agents.push(agent);

        return agent;
      },

      richTextFactory:
        createMockRichText,
    });

  await adapter.prepare(
    createContext()
  );

  await adapter.prepare({
    ...createContext(
      createPost({
        accountId: "edge_studio",
      })
    ),

    credentials: {
      identifier:
        "edge-example.bsky.social",

      app_password:
        "another-test-password",
    },
  });

  assert.equal(agents.length, 2);

  assert.notEqual(
    agents[0],
    agents[1]
  );

  assert.equal(
    agents[0].calls.login[0].identifier,
    "example.bsky.social"
  );

  assert.equal(
    agents[1].calls.login[0].identifier,
    "edge-example.bsky.social"
  );
});

test("Invalid images are rejected before authentication", async () => {
  const {
    adapter,
    agent,
  } = createAdapterFixture();

  await assert.rejects(() => {
    return adapter.prepare(
      createContext(
        createPost({
          media: [
            createImage({
              sizeBytes: 2_000_001,
            }),
          ],
        })
      )
    );
  });

  assert.equal(
    agent.calls.login.length,
    0
  );
});

test("Authentication errors are sanitized", async () => {
  const {
    adapter,
  } = createAdapterFixture({
    failLogin: true,
  });

  await assert.rejects(
    () => adapter.prepare(
      createContext()
    ),

    /Bluesky authentication failed/
  );
});

// ==================================================
// PREPARATION TESTS
// ==================================================

test("Preparation never publishes visible posts", async () => {
  const {
    adapter,
    agent,
  } = createAdapterFixture();

  await adapter.prepare(
    createContext(
      createPost({
        posts: [
          "Root post.",
          "Example reply.",
        ],

        media: [
          createImage(),
        ],
      })
    )
  );

  assert.equal(
    agent.calls.post.length,
    0
  );
});

test("Images are attached to the root segment only", async () => {
  const {
    adapter,
    agent,
  } = createAdapterFixture();

  const prepared =
    await adapter.prepare(
      createContext(
        createPost({
          posts: [
            "Root post.",
            "First reply.",
          ],

          media: [
            createImage(),
          ],
        })
      )
    );

  assert.equal(
    prepared.length,
    2
  );

  assert.equal(
    agent.calls.upload.length,
    1
  );

  assert.equal(
    prepared[0].embed.$type,
    "app.bsky.embed.images"
  );

  assert.equal(
    prepared[0].embed.images[0].alt,
    "Example image description."
  );

  assert.equal(
    prepared[1].embed,
    undefined
  );
});

test("Images are uploaded with their MIME type", async () => {
  const {
    adapter,
    agent,
  } = createAdapterFixture();

  await adapter.prepare(
    createContext(
      createPost({
        media: [
          createImage({
            mimeType: "image/jpeg",
          }),
        ],
      })
    )
  );

  assert.equal(
    agent.calls.upload[0].options.encoding,
    "image/jpeg"
  );
});

test("Rich-text facets are prepared for URLs", async () => {
  const {
    adapter,
  } = createAdapterFixture();

  const prepared =
    await adapter.prepare(
      createContext(
        createPost({
          posts: [
            "Explore https://example.com",
          ],
        })
      )
    );

  assert.equal(
    prepared[0].facets[0]
      .features[0].uri,

    "https://example.com"
  );
});

test("Image upload failure prevents visible publication", async () => {
  const {
    adapter,
    agent,
  } = createAdapterFixture({
    failUpload: true,
  });

  await assert.rejects(
    () => adapter.prepare(
      createContext(
        createPost({
          media: [
            createImage(),
          ],
        })
      )
    ),

    /Bluesky image upload failed/
  );

  assert.equal(
    agent.calls.post.length,
    0
  );
});

// ==================================================
// PUBLICATION TESTS
// ==================================================

test("Root publication returns a URI and CID", async () => {
  const {
    adapter,
    agent,
  } = createAdapterFixture();

  const context =
    createContext();

  const prepared =
    await adapter.prepare(
      context
    );

  const result =
    await adapter.publishSegment({
      ...context,

      segment: prepared[0],

      index: 0,

      root: null,

      previous: null,
    });

  assert.ok(
    result.uri.startsWith("at://")
  );

  assert.ok(result.cid);

  const record =
    agent.calls.post[0];

  assert.equal(
    record.$type,
    "app.bsky.feed.post"
  );

  assert.equal(
    record.text,
    "Example Bluesky post."
  );

  assert.equal(
    record.createdAt,
    fixedDate.toISOString()
  );

  assert.equal(
    record.reply,
    undefined
  );
});

test("Replies reference the root and previous publication", async () => {
  const {
    adapter,
    agent,
  } = createAdapterFixture();

  const context = createContext(
    createPost({
      posts: [
        "Root post.",
        "First reply.",
        "Second reply.",
      ],
    })
  );

  const prepared =
    await adapter.prepare(
      context
    );

  const root =
    await adapter.publishSegment({
      ...context,

      segment: prepared[0],

      index: 0,

      root: null,

      previous: null,
    });

  const firstReply =
    await adapter.publishSegment({
      ...context,

      segment: prepared[1],

      index: 1,

      root,

      previous: root,
    });

  await adapter.publishSegment({
    ...context,

    segment: prepared[2],

    index: 2,

    root,

    previous: firstReply,
  });

  const thirdRecord =
    agent.calls.post[2];

  assert.deepEqual(
    thirdRecord.reply.root,
    root
  );

  assert.deepEqual(
    thirdRecord.reply.parent,
    firstReply
  );

  assert.equal(
    agent.calls.login.length,
    1
  );
});

test("Invalid reply references are rejected before publication", async () => {
  const {
    adapter,
    agent,
  } = createAdapterFixture();

  const context =
    createContext();

  const prepared =
    await adapter.prepare(
      context
    );

  await assert.rejects(
    () => adapter.publishSegment({
      ...context,

      segment: prepared[0],

      index: 1,

      root: null,

      previous: null,
    }),

    /Invalid Bluesky publication reference/
  );

  assert.equal(
    agent.calls.post.length,
    0
  );
});

test("Publication requests are not automatically retried", async () => {
  const {
    adapter,
    agent,
  } = createAdapterFixture({
    failPublish: true,
  });

  const context =
    createContext();

  const prepared =
    await adapter.prepare(
      context
    );

  await assert.rejects(
    () => adapter.publishSegment({
      ...context,

      segment: prepared[0],

      index: 0,

      root: null,

      previous: null,
    }),

    /Bluesky publication request failed/
  );

  assert.equal(
    agent.calls.post.length,
    1
  );
});

test("Invalid API publication responses are rejected", async () => {
  const {
    adapter,
  } = createAdapterFixture({
    invalidPublishResponse: true,
  });

  const context =
    createContext();

  const prepared =
    await adapter.prepare(
      context
    );

  await assert.rejects(
    () => adapter.publishSegment({
      ...context,

      segment: prepared[0],

      index: 0,

      root: null,

      previous: null,
    }),

    /Invalid Bluesky publication reference/
  );
});

test("Scheduling safeguard runs before visible publication", async () => {
  const {
    adapter,
    agent,
  } = createAdapterFixture();

  const context =
    createContext();

  const prepared =
    await adapter.prepare(
      context
    );

  await assert.rejects(
    () => adapter.publishSegment({
      ...context,

      segment: prepared[0],

      index: 0,

      root: null,

      previous: null,

      assertAllowed() {
        throw new Error(
          "Publishing window closed."
        );
      },
    }),

    /Publishing window closed/
  );

  assert.equal(
    agent.calls.post.length,
    0
  );
});

// ==================================================
// REQUEST TIMEOUT TESTS
// ==================================================

test("Timed fetch supplies an abort signal", async () => {
  let receivedSignal;

  const timedFetch = createTimedFetch(
    1000,

    async (input, options) => {
      receivedSignal =
        options.signal;

      return new Response("OK");
    }
  );

  await timedFetch(
    "https://example.com"
  );

  assert.ok(
    receivedSignal instanceof AbortSignal
  );
});

test("Timed fetch preserves an existing abort signal", async () => {
  const controller =
    new AbortController();

  let receivedSignal;

  const timedFetch = createTimedFetch(
    1000,

    async (input, options) => {
      receivedSignal =
        options.signal;

      return new Response("OK");
    }
  );

  await timedFetch(
    "https://example.com",

    {
      signal: controller.signal,
    }
  );

  controller.abort();

  assert.equal(
    receivedSignal.aborted,
    true
  );
});

test("Timed fetch aborts a pending request", async () => {
  const timedFetch = createTimedFetch(
    20,

    async (input, { signal }) => {
      return new Promise(
        (resolve, reject) => {
          // Keep the test event loop active
          // while waiting for the abort signal.

          const timer = setTimeout(
            () => resolve(
              new Response("Late response")
            ),
            1000
          );

          signal.addEventListener(
            "abort",

            () => {
              clearTimeout(timer);

              reject(signal.reason);
            },

            { once: true }
          );
        }
      );
    }
  );

  await assert.rejects(
    () => timedFetch(
      "https://example.com"
    ),

    {
      name: "TimeoutError",
    }
  );
});
