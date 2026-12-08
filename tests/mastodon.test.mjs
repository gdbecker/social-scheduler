
import test from "node:test";
import assert from "node:assert/strict";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  normalizeMastodonInstance,
  getMastodonFallbackLimits,
  parseMastodonInstanceLimits,
  mastodonCharacterCount,
  prepareMastodonText,
  validateMastodonMedia,
  createMastodonIdempotencyKey,
  verifyMastodonCredentials,
  createMastodonAdapter,
} from "../scripts/platforms/mastodon.mjs";

// ==================================================
// TEST CONFIGURATION
// ==================================================

const baseConfig = loadConfig();

const credentials = {
  instance_url: "https://mastodon.example",
  access_token: "test-only-mastodon-token",
};

const fixedDate = new Date(
  "2027-01-05T14:22:00Z"
);

// ==================================================
// TEST FIXTURES
// ==================================================

function createTestConfig() {
  return structuredClone(baseConfig);
}

function createLogger() {
  return {
    info() {},
    warn() {},
    error() {},
    success() {},
    section() {},
    summary() {},
    runtime() {},
  };
}

function createImage(overrides = {}) {
  return {
    type: "image",

    path: "media/example.png",

    absolutePath:
      "/test-fixtures/example.png",

    url: null,

    mimeType: "image/png",

    sizeBytes: 100,

    alt: "Example Mastodon image.",

    ...overrides,
  };
}

function createPost(overrides = {}) {
  return {
    id: "mastodon-test-001",

    accountId: "garretts_dev_desk",

    displayName: "Garrett's Dev Desk",

    platform: "mastodon",

    scheduledAt: fixedDate,

    posts: [
      "Example Mastodon publication.",
    ],

    media: [],

    alt: [],

    status: "queued",

    options: {
      visibility: "public",
      spoilerText: "",
      sensitive: false,
    },

    ...overrides,
  };
}

function createContext(
  post = createPost(),
  config = createTestConfig()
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
// MOCK INSTANCE CONFIGURATION
// ==================================================

function createInstanceResponse({
  maxCharacters = 500,

  maxMediaAttachments = 4,

  reservedCharactersPerUrl = 23,

  maxImageBytes = 8_000_000,

  altTextLimit = 1500,

  supportedMimeTypes = [
    "image/png",
    "image/jpeg",
    "image/webp",
  ],
} = {}) {
  return {
    domain: "mastodon.example",

    uri: "mastodon.example",

    title: "Test Mastodon Instance",

    version: "4.4.0",

    configuration: {
      statuses: {
        max_characters:
          maxCharacters,

        max_media_attachments:
          maxMediaAttachments,

        characters_reserved_per_url:
          reservedCharactersPerUrl,
      },

      media_attachments: {
        supported_mime_types:
          supportedMimeTypes,

        image_size_limit:
          maxImageBytes,

        description_limit:
          altTextLimit,

        image_matrix_limit:
          33_177_600,
      },
    },
  };
}

// ==================================================
// HTTP REQUEST BODY HELPERS
// ==================================================

function parseRequestBody(body) {
  if (!body) {
    return {};
  }

  if (
    body instanceof URLSearchParams ||
    body instanceof FormData
  ) {
    const values = {};

    for (const [key, value] of body.entries()) {
      if (Object.hasOwn(values, key)) {
        values[key] = Array.isArray(values[key])
          ? [...values[key], value]
          : [values[key], value];
      } else {
        values[key] = value;
      }
    }

    return values;
  }

  if (typeof body === "string") {
    try {
      return JSON.parse(body);
    } catch {
      return parseRequestBody(
        new URLSearchParams(body)
      );
    }
  }

  return body;
}

function getMediaIds(params) {
  const value =
    params.media_ids ??
    params["media_ids[]"] ??
    [];

  return Array.isArray(value)
    ? value
    : [value];
}

function getHeader(call, name) {
  return new Headers(
    call.headers
  ).get(name);
}

// ==================================================
// MOCK MASTODON API
// ==================================================

function createMockApi({
  instanceOptions = {},

  failAuthentication = false,

  failInstanceDiscovery = false,

  missingV2Instance = false,

  failUpload = false,

  failPublication = false,

  invalidPublicationResponse = false,

  delayedMedia = false,

  mediaPollsBeforeReady = 2,

  mediaNeverReady = false,
} = {}) {
  const calls = [];

  const uploadedMedia = new Map();

  let nextMediaId = 1000;
  let nextStatusId = 2000;

  async function fetchImpl(
    input,
    options = {}
  ) {
    const url = new URL(
      input instanceof Request
        ? input.url
        : input
    );

    const method =
      options.method ?? "GET";

    const params =
      parseRequestBody(options.body);

    calls.push({
      origin: url.origin,
      path: url.pathname,
      method,
      headers: options.headers,
      params,
    });

    // ----------------------------------------
    // Instance discovery
    // ----------------------------------------

    if (
      method === "GET" &&
      [
        "/api/v2/instance",
        "/api/v1/instance",
      ].includes(url.pathname)
    ) {
      if (
        missingV2Instance &&
        url.pathname === "/api/v2/instance"
      ) {
        return Response.json(
          {
            error: "Not found",
          },
          {
            status: 404,
          }
        );
      }
      if (failInstanceDiscovery) {
        return Response.json(
          {
            error:
              "Simulated discovery failure.",
          },

          { status: 503 }
        );
      }

      return Response.json(
        createInstanceResponse(
          instanceOptions
        )
      );
    }

    // ----------------------------------------
    // Account verification
    // ----------------------------------------

    if (
      method === "GET" &&
      url.pathname ===
        "/api/v1/accounts/verify_credentials"
    ) {
      if (failAuthentication) {
        return Response.json(
          {
            error:
              "Invalid access token.",
          },

          { status: 401 }
        );
      }

      const authorization = new Headers(
        options.headers
      ).get("Authorization");

      const isEdgeStudio =
        authorization === "Bearer test-only-edge-token";

      const identity = isEdgeStudio
        ? {
            id: "654321",
            username: "edge_studio",
            displayName: "Edge Studio",
          }
        : {
            id: "123456",
            username: "garretts_dev_desk",
            displayName: "Garrett's Dev Desk",
          };

      return Response.json({
        id: identity.id,

        username: identity.username,

        acct: identity.username,

        display_name: identity.displayName,

        url:
          `https://mastodon.example/@${identity.username}`,

        bot: false,
      });
    }

    // ----------------------------------------
    // Media upload
    // ----------------------------------------

    if (
      method === "POST" &&
      [
        "/api/v2/media",
        "/api/v1/media",
      ].includes(url.pathname)
    ) {
      if (failUpload) {
        return Response.json(
          {
            error:
              "Simulated upload failure.",
          },

          { status: 422 }
        );
      }

      nextMediaId += 1;

      const id =
        String(nextMediaId);

      uploadedMedia.set(id, {
        polls: 0,
        description:
          params.description ?? "",
      });

      return Response.json(
        {
          id,

          type: "image",

          url: delayedMedia
            ? null
            : `https://mastodon.example/media/${id}.png`,

          preview_url:
            `https://mastodon.example/media/${id}-preview.png`,

          description:
            params.description ?? "",
        },

        {
          status:
            delayedMedia ? 202 : 200,
        }
      );
    }

    // ----------------------------------------
    // Media readiness polling
    // ----------------------------------------

    if (
      method === "GET" &&
      /^\/api\/v1\/media\/\d+$/.test(
        url.pathname
      )
    ) {
      const id = url.pathname
        .split("/")
        .at(-1);

      const media =
        uploadedMedia.get(id);

      if (!media) {
        return Response.json(
          {
            error:
              "Media not found.",
          },

          { status: 404 }
        );
      }

      media.polls += 1;

      const ready =
        !mediaNeverReady &&
        media.polls >=
          mediaPollsBeforeReady;

      if (!ready) {
        return new Response(
          null,

          { status: 206 }
        );
      }

      return Response.json({
        id,
        type: "image",

        url:
          `https://mastodon.example/media/${id}.png`,

        description:
          media.description,
      });
    }

    // ----------------------------------------
    // Visible status publication
    // ----------------------------------------

    if (
      method === "POST" &&
      url.pathname === "/api/v1/statuses"
    ) {
      if (failPublication) {
        throw new Error(
          "Simulated ambiguous network failure."
        );
      }

      if (invalidPublicationResponse) {
        return Response.json({});
      }

      nextStatusId += 1;

      const id =
        String(nextStatusId);

      return Response.json({
        id,

        uri:
          `https://mastodon.example/users/garretts_dev_desk/statuses/${id}`,

        url:
          `https://mastodon.example/@garretts_dev_desk/${id}`,

        content:
          params.status ?? "",

        visibility:
          params.visibility ?? "public",

        in_reply_to_id:
          params.in_reply_to_id ?? null,

        sensitive:
          params.sensitive ?? false,

        spoiler_text:
          params.spoiler_text ?? "",

        created_at:
          fixedDate.toISOString(),
      });
    }

    throw new Error(
      `Unexpected mock request: ${method} ${url.pathname}`
    );
  }

  return {
    calls,
    fetchImpl,
  };
}

// ==================================================
// ADAPTER TEST FIXTURE
// ==================================================

function createFixture(options = {}) {
  const api =
    createMockApi(options);

  let currentTime =
    fixedDate.getTime();

  const adapter =
    createMastodonAdapter({
      fetchImpl: api.fetchImpl,

      clockMs:
        () => currentTime,

      now:
        () => new Date(currentTime),

      async sleepImpl(milliseconds) {
        currentTime += milliseconds;
      },

      mediaReader() {
        return Buffer.alloc(100);
      },
    });

  return {
    adapter,
    api,
  };
}

// ==================================================
// REQUEST FILTERS
// ==================================================

function publications(api) {
  return api.calls.filter(
    (call) =>
      call.method === "POST" &&
      call.path === "/api/v1/statuses"
  );
}

function uploads(api) {
  return api.calls.filter(
    (call) =>
      call.method === "POST" &&
      [
        "/api/v2/media",
        "/api/v1/media",
      ].includes(call.path)
  );
}

function mediaChecks(api) {
  return api.calls.filter(
    (call) =>
      call.method === "GET" &&
      /^\/api\/v1\/media\/\d+$/.test(
        call.path
      )
  );
}

function authenticationCalls(api) {
  return api.calls.filter(
    (call) =>
      call.path ===
        "/api/v1/accounts/verify_credentials"
  );
}

function discoveryCalls(api) {
  return api.calls.filter(
    (call) =>
      [
        "/api/v1/instance",
        "/api/v2/instance",
      ].includes(call.path)
  );
}

// ==================================================
// PUBLICATION HELPER
// ==================================================

async function publishPrepared(
  adapter,
  context,
  prepared
) {
  const records = [];

  for (
    const [index, segment]
    of prepared.entries()
  ) {
    const result =
      await adapter.publishSegment({
        ...context,

        segment,
        index,

        root:
          records[0] ?? null,

        previous:
          records.at(-1) ?? null,
      });

    records.push(result);
  }

  return records;
}

// ==================================================
// AUTHENTICATION TESTS
// ==================================================

test("Mastodon verifies the authenticated account", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  await adapter.prepare(
    createContext()
  );

  assert.equal(
    authenticationCalls(api).length,
    1
  );
});

test("Mastodon authentication uses a bearer token", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  await adapter.prepare(
    createContext()
  );

  const call =
    authenticationCalls(api)[0];

  assert.equal(
    getHeader(call, "Authorization"),

    `Bearer ${credentials.access_token}`
  );
});

test("Invalid credentials prevent visible publication", async () => {
  const {
    adapter,
    api,
  } = createFixture({
    failAuthentication: true,
  });

  await assert.rejects(
    () => adapter.prepare(
      createContext()
    )
  );

  assert.equal(
    publications(api).length,
    0
  );
});

test("Non-HTTPS instance URLs are rejected", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  await assert.rejects(
    () => adapter.prepare({
      ...createContext(),

      credentials: {
        ...credentials,

        instance_url:
          "http://mastodon.example",
      },
    })
  );

  assert.equal(
    publications(api).length,
    0
  );
});

// ==================================================
// INSTANCE DISCOVERY TESTS
// ==================================================

test("Mastodon discovers server-specific limits", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  await adapter.prepare(
    createContext()
  );

  assert.ok(
    discoveryCalls(api).length >= 1
  );
});

test("Smaller instance text limits cause additional segmentation", async () => {
  const {
    adapter,
  } = createFixture({
    instanceOptions: {
      maxCharacters: 100,
    },
  });

  const context = createContext(
    createPost({
      posts: [
        "This is a useful example sentence. ".repeat(10).trim(),
      ],
    })
  );

  const prepared =
    await adapter.prepare(context);

  assert.ok(
    prepared.length > 1
  );

  for (const segment of prepared) {
    assert.ok(
      Array.from(segment.text).length <= 100
    );
  }
});

test("Instance attachment limits are respected", async () => {
  const {
    adapter,
    api,
  } = createFixture({
    instanceOptions: {
      maxMediaAttachments: 1,
    },
  });

  await assert.rejects(
    () => adapter.prepare(
      createContext(
        createPost({
          media: [
            createImage(),
            createImage(),
          ],
        })
      )
    )
  );

  assert.equal(
    uploads(api).length,
    0
  );

  assert.equal(
    publications(api).length,
    0
  );
});

// ==================================================
// TEXT PREPARATION TESTS
// ==================================================

test("Short Mastodon text remains unchanged", async () => {
  const {
    adapter,
  } = createFixture();

  const prepared =
    await adapter.prepare(
      createContext()
    );

  assert.equal(
    prepared.length,
    1
  );

  assert.equal(
    prepared[0].text,
    "Example Mastodon publication."
  );
});

test("Long Mastodon text is automatically segmented", async () => {
  const {
    adapter,
  } = createFixture();

  const prepared =
    await adapter.prepare(
      createContext(
        createPost({
          posts: [
            "A longer example sentence. ".repeat(40).trim(),
          ],
        })
      )
    );

  assert.ok(
    prepared.length > 1
  );

  for (const segment of prepared) {
    assert.ok(
      Array.from(segment.text).length <= 500
    );
  }
});

test("Long URLs use the instance URL character allowance", async () => {
  const {
    adapter,
  } = createFixture();

  const url =
    "https://example.com/" +
    "a".repeat(700);

  const text =
    "A useful resource: " + url;

  const prepared =
    await adapter.prepare(
      createContext(
        createPost({
          posts: [text],
        })
      )
    );

  assert.equal(
    prepared.length,
    1
  );

  assert.equal(
    prepared[0].text,
    text
  );
});

test("URLs remain intact when text is segmented", async () => {
  const {
    adapter,
  } = createFixture();

  const url =
    "https://example.com/useful-resource";

  const text =
    "An example sentence with useful information. ".repeat(20) +
    url;

  const prepared =
    await adapter.prepare(
      createContext(
        createPost({
          posts: [text],
        })
      )
    );

  assert.ok(
    prepared.length > 1
  );

  assert.ok(
    prepared.some(
      (segment) =>
        segment.text.includes(url)
    )
  );
});

test("Unicode graphemes are not broken during segmentation", async () => {
  const {
    adapter,
  } = createFixture();

  const emoji = "👨‍👩‍👧‍👦";

  const text =
    emoji.repeat(300);

  const prepared =
    await adapter.prepare(
      createContext(
        createPost({
          posts: [text],
        })
      )
    );

  assert.equal(
    prepared
      .map((segment) => segment.text)
      .join(""),

    text
  );
});

test("Empty content without media is rejected", async () => {
  const {
    adapter,
  } = createFixture();

  await assert.rejects(
    () => adapter.prepare(
      createContext(
        createPost({
          posts: [],
          media: [],
        })
      )
    )
  );
});

// ==================================================
// MEDIA VALIDATION TESTS
// ==================================================

test("Media-only content is supported", async () => {
  const {
    adapter,
  } = createFixture();

  const prepared =
    await adapter.prepare(
      createContext(
        createPost({
          posts: [],

          media: [
            createImage(),
          ],
        })
      )
    );

  assert.equal(
    prepared.length,
    1
  );

  assert.equal(
    prepared[0].text,
    ""
  );
});

test("Unsupported media formats are rejected", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  await assert.rejects(
    () => adapter.prepare(
      createContext(
        createPost({
          media: [
            createImage({
              mimeType: "image/gif",
            }),
          ],
        })
      )
    )
  );

  assert.equal(
    uploads(api).length,
    0
  );
});

test("Unsupported server MIME types are rejected", async () => {
  const {
    adapter,
    api,
  } = createFixture({
    instanceOptions: {
      supportedMimeTypes: [
        "image/jpeg",
      ],
    },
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
    )
  );

  assert.equal(
    uploads(api).length,
    0
  );
});

test("Oversized images are rejected", async () => {
  const {
    adapter,
    api,
  } = createFixture({
    instanceOptions: {
      maxImageBytes: 1000,
    },
  });

  await assert.rejects(
    () => adapter.prepare(
      createContext(
        createPost({
          media: [
            createImage({
              sizeBytes: 1001,
            }),
          ],
        })
      )
    )
  );

  assert.equal(
    uploads(api).length,
    0
  );
});

test("External-only images are rejected", async () => {
  const {
    adapter,
  } = createFixture();

  await assert.rejects(
    () => adapter.prepare(
      createContext(
        createPost({
          media: [
            createImage({
              path: null,

              absolutePath: null,

              url:
                "https://example.com/image.png",
            }),
          ],
        })
      )
    )
  );
});

// ==================================================
// MEDIA UPLOAD TESTS
// ==================================================

test("Images are uploaded using multipart form data", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  await adapter.prepare(
    createContext(
      createPost({
        media: [
          createImage(),
        ],
      })
    )
  );

  const calls =
    uploads(api);

  assert.equal(
    calls.length,
    1
  );

  assert.ok(
    calls[0].params.file instanceof Blob
  );

  assert.equal(
    calls[0].params.file.type,
    "image/png"
  );
});

test("Image alt text is submitted as a description", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  await adapter.prepare(
    createContext(
      createPost({
        media: [
          createImage({
            alt: "A useful dashboard preview.",
          }),
        ],
      })
    )
  );

  assert.equal(
    uploads(api)[0].params.description,
    "A useful dashboard preview."
  );
});

test("Multiple images are uploaded individually", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  await adapter.prepare(
    createContext(
      createPost({
        media: [
          createImage(),
          createImage(),
        ],
      })
    )
  );

  assert.equal(
    uploads(api).length,
    2
  );
});

test("Asynchronous media processing is polled until ready", async () => {
  const {
    adapter,
    api,
  } = createFixture({
    delayedMedia: true,

    mediaPollsBeforeReady: 2,
  });

  await adapter.prepare(
    createContext(
      createPost({
        media: [
          createImage(),
        ],
      })
    )
  );

  assert.ok(
    mediaChecks(api).length >= 2
  );

  assert.equal(
    publications(api).length,
    0
  );
});

test("Media upload failure prevents visible publication", async () => {
  const {
    adapter,
    api,
  } = createFixture({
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
    )
  );

  assert.equal(
    publications(api).length,
    0
  );
});

// ==================================================
// PUBLICATION CONTRACT TESTS
// ==================================================

test("Preparation never publishes a visible status", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  await adapter.prepare(
    createContext()
  );

  assert.equal(
    publications(api).length,
    0
  );
});

test("Root publication returns a Mastodon status ID", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const context =
    createContext();

  const prepared =
    await adapter.prepare(context);

  const records =
    await publishPrepared(
      adapter,
      context,
      prepared
    );

  assert.equal(
    publications(api).length,
    1
  );

  assert.equal(
    records[0].id,
    "2001"
  );
});

test("Status publication contains the prepared text", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const context =
    createContext();

  const prepared =
    await adapter.prepare(context);

  await publishPrepared(
    adapter,
    context,
    prepared
  );

  assert.equal(
    publications(api)[0].params.status,
    "Example Mastodon publication."
  );
});

test("Status publication uses bearer authentication", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const context =
    createContext();

  const prepared =
    await adapter.prepare(context);

  await publishPrepared(
    adapter,
    context,
    prepared
  );

  assert.equal(
    getHeader(
      publications(api)[0],
      "Authorization"
    ),

    `Bearer ${credentials.access_token}`
  );
});

// ==================================================
// CONNECTED REPLY TESTS
// ==================================================

test("Multiple text segments create connected replies", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const context = createContext(
    createPost({
      posts: [
        "Root status.",
        "First reply.",
        "Second reply.",
      ],
    })
  );

  const prepared =
    await adapter.prepare(context);

  const records =
    await publishPrepared(
      adapter,
      context,
      prepared
    );

  const calls =
    publications(api);

  assert.equal(
    calls.length,
    3
  );

  assert.ok(
    !calls[0].params.in_reply_to_id
  );

  assert.equal(
    calls[1].params.in_reply_to_id,
    records[0].id
  );

  assert.equal(
    calls[2].params.in_reply_to_id,
    records[1].id
  );
});

test("Images are attached to the root status only", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const context = createContext(
    createPost({
      posts: [
        "Root with image.",
        "Reply without image.",
      ],

      media: [
        createImage(),
      ],
    })
  );

  const prepared =
    await adapter.prepare(context);

  await publishPrepared(
    adapter,
    context,
    prepared
  );

  const calls =
    publications(api);

  assert.equal(
    calls.length,
    2
  );

  assert.deepEqual(
    getMediaIds(calls[0].params),
    ["1001"]
  );

  assert.equal(
    getMediaIds(calls[1].params).length,
    0
  );
});

// ==================================================
// VISIBILITY AND CONTENT OPTIONS
// ==================================================

test("Mastodon defaults to public visibility", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const context =
    createContext();

  const prepared =
    await adapter.prepare(context);

  await publishPrepared(
    adapter,
    context,
    prepared
  );

  assert.equal(
    publications(api)[0].params.visibility,
    "public"
  );
});

test("Platform-specific unlisted visibility is preserved", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const context = createContext(
    createPost({
      options: {
        visibility: "unlisted",
        spoilerText: "",
        sensitive: false,
      },
    })
  );

  const prepared =
    await adapter.prepare(context);

  await publishPrepared(
    adapter,
    context,
    prepared
  );

  assert.equal(
    publications(api)[0].params.visibility,
    "unlisted"
  );
});

test("Content warnings are included in the status request", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const context = createContext(
    createPost({
      options: {
        visibility: "public",

        spoilerText:
          "Discussion of a sensitive topic.",

        sensitive: false,
      },
    })
  );

  const prepared =
    await adapter.prepare(context);

  await publishPrepared(
    adapter,
    context,
    prepared
  );

  assert.equal(
    publications(api)[0].params.spoiler_text,
    "Discussion of a sensitive topic."
  );
});

test("Sensitive media settings are preserved", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const context = createContext(
    createPost({
      media: [
        createImage(),
      ],

      options: {
        visibility: "public",
        spoilerText: "",
        sensitive: true,
      },
    })
  );

  const prepared =
    await adapter.prepare(context);

  await publishPrepared(
    adapter,
    context,
    prepared
  );

  assert.equal(
    String(
      publications(api)[0].params.sensitive
    ),

    "true"
  );
});

test("Hashtags are preserved in published text", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const text =
    "Building useful tools. #IndieDev #BuildInPublic";

  const context = createContext(
    createPost({
      posts: [text],
    })
  );

  const prepared =
    await adapter.prepare(context);

  await publishPrepared(
    adapter,
    context,
    prepared
  );

  assert.equal(
    publications(api)[0].params.status,
    text
  );
});

// ==================================================
// IDEMPOTENCY TESTS
// ==================================================

test("Status requests include an idempotency key", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const context =
    createContext();

  const prepared =
    await adapter.prepare(context);

  await publishPrepared(
    adapter,
    context,
    prepared
  );

  const key = getHeader(
    publications(api)[0],
    "Idempotency-Key"
  );

  assert.ok(
    typeof key === "string" &&
    key.trim().length > 0
  );
});

test("Different segments receive different idempotency keys", async () => {
  const {
    adapter,
    api,
  } = createFixture();

  const context = createContext(
    createPost({
      posts: [
        "Root status.",
        "Connected reply.",
      ],
    })
  );

  const prepared =
    await adapter.prepare(context);

  await publishPrepared(
    adapter,
    context,
    prepared
  );

  const keys =
    publications(api).map(
      (call) =>
        getHeader(
          call,
          "Idempotency-Key"
        )
    );

  assert.ok(keys[0]);
  assert.ok(keys[1]);

  assert.notEqual(
    keys[0],
    keys[1]
  );
});

test("Repeated preparation of the same publication produces stable idempotency keys", async () => {
  const first =
    createFixture();

  const second =
    createFixture();

  const context =
    createContext();

  const firstPrepared =
    await first.adapter.prepare(context);

  const secondPrepared =
    await second.adapter.prepare(context);

  await publishPrepared(
    first.adapter,
    context,
    firstPrepared
  );

  await publishPrepared(
    second.adapter,
    context,
    secondPrepared
  );

  const firstKey =
    getHeader(
      publications(first.api)[0],
      "Idempotency-Key"
    );

  const secondKey =
    getHeader(
      publications(second.api)[0],
      "Idempotency-Key"
    );

  assert.ok(firstKey);
  assert.ok(secondKey);

  assert.equal(
    firstKey,
    secondKey
  );
});

// ==================================================
// FAILURE AND SCHEDULING TESTS
// ==================================================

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
    () => publishPrepared(
      adapter,
      context,
      prepared
    )
  );

  assert.equal(
    publications(api).length,
    1
  );
});

test("Invalid publication responses are rejected", async () => {
  const {
    adapter,
  } = createFixture({
    invalidPublicationResponse: true,
  });

  const context =
    createContext();

  const prepared =
    await adapter.prepare(context);

  await assert.rejects(
    () => publishPrepared(
      adapter,
      context,
      prepared
    )
  );
});

test("Scheduling safeguard prevents visible publication", async () => {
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

      index: 0,

      root: null,

      previous: null,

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
// ADDITIONAL INSTANCE VALIDATION TESTS
// ==================================================

test("Mastodon instance origins are normalized", () => {
  assert.equal(
    normalizeMastodonInstance(
      "https://mastodon.example/"
    ),
    "https://mastodon.example"
  );
});

test("Insecure Mastodon instance URLs are rejected", () => {
  assert.throws(() => {
    normalizeMastodonInstance(
      "http://mastodon.example"
    );
  });
});

test("Mastodon instance URLs reject embedded credentials", () => {
  assert.throws(() => {
    normalizeMastodonInstance(
      "https://username:password@mastodon.example"
    );
  });
});

test("Invalid Mastodon instance URLs are rejected", () => {
  assert.throws(() => {
    normalizeMastodonInstance(
      "not-a-valid-url"
    );
  });
});

test("Fallback instance limits can be loaded", () => {
  const limits =
    getMastodonFallbackLimits(
      createTestConfig()
    );

  assert.ok(
    limits &&
    typeof limits === "object"
  );
});

test("Older instances fall back to the v1 discovery endpoint", async () => {
  const {
    adapter,
    api,
  } = createFixture({
    missingV2Instance: true,
  });

  await adapter.prepare(
    createContext()
  );

  const paths =
    discoveryCalls(api).map(
      (call) => call.path
    );

  assert.ok(
    paths.includes(
      "/api/v2/instance"
    )
  );

  assert.ok(
    paths.includes(
      "/api/v1/instance"
    )
  );

  assert.ok(
    paths.indexOf("/api/v2/instance") <
    paths.indexOf("/api/v1/instance")
  );
});

// ==================================================
// ADDITIONAL MEDIA SAFETY TESTS
// ==================================================

test("Media readiness polling has a bounded timeout", async () => {
  const {
    adapter,
    api,
  } = createFixture({
    delayedMedia: true,

    mediaNeverReady: true,
  });

  const config =
    createTestConfig();

  config.scheduler.platforms.mastodon
    .media_poll_interval_ms = 1000;

  config.scheduler.platforms.mastodon
    .media_poll_timeout_ms = 5000;

  await assert.rejects(
    () => adapter.prepare(
      createContext(
        createPost({
          media: [
            createImage(),
          ],
        }),
        config
      )
    )
  );

  const checks =
    mediaChecks(api).length;

  assert.ok(
    checks > 1,
    "Adapter should poll more than once."
  );

  assert.ok(
    checks <= 6,
    "Adapter should stop polling within the configured limit."
  );

  assert.equal(
    publications(api).length,
    0
  );
});

test("Images with excessive alt text are rejected", async () => {
  const {
    adapter,
    api,
  } = createFixture({
    instanceOptions: {
      altTextLimit: 1500,
    },
  });

  await assert.rejects(
    () => adapter.prepare(
      createContext(
        createPost({
          media: [
            createImage({
              alt: "a".repeat(1501),
            }),
          ],
        })
      )
    )
  );

  assert.equal(
    uploads(api).length,
    0
  );

  assert.equal(
    publications(api).length,
    0
  );
});

// ==================================================
// ADDITIONAL IDEMPOTENCY SAFETY TESTS
// ==================================================

test("Different post IDs receive different idempotency keys", async () => {
  const first =
    createFixture();

  const second =
    createFixture();

  const firstContext =
    createContext(
      createPost({
        id: "mastodon-post-first",
      })
    );

  const secondContext =
    createContext(
      createPost({
        id: "mastodon-post-second",
      })
    );

  const firstPrepared =
    await first.adapter.prepare(
      firstContext
    );

  const secondPrepared =
    await second.adapter.prepare(
      secondContext
    );

  await publishPrepared(
    first.adapter,
    firstContext,
    firstPrepared
  );

  await publishPrepared(
    second.adapter,
    secondContext,
    secondPrepared
  );

  const firstKey =
    getHeader(
      publications(first.api)[0],
      "Idempotency-Key"
    );

  const secondKey =
    getHeader(
      publications(second.api)[0],
      "Idempotency-Key"
    );

  assert.ok(firstKey);
  assert.ok(secondKey);

  assert.notEqual(
    firstKey,
    secondKey
  );
});

test("Different accounts receive different idempotency keys", async () => {
  const first =
    createFixture();

  const second =
    createFixture();

  const firstContext =
    createContext(
      createPost({
        accountId:
          "garretts_dev_desk",
      })
    );

  const secondContext = {
    ...createContext(
      createPost({
        accountId:
          "edge_studio",
      })
    ),

    credentials: {
      instance_url:
        "https://mastodon.example",

      access_token:
        "test-only-edge-token",
    },
  };

  const firstPrepared =
    await first.adapter.prepare(
      firstContext
    );

  const secondPrepared =
    await second.adapter.prepare(
      secondContext
    );

  await publishPrepared(
    first.adapter,
    firstContext,
    firstPrepared
  );

  await publishPrepared(
    second.adapter,
    secondContext,
    secondPrepared
  );

  const firstKey =
    getHeader(
      publications(first.api)[0],
      "Idempotency-Key"
    );

  const secondKey =
    getHeader(
      publications(second.api)[0],
      "Idempotency-Key"
    );

  assert.ok(firstKey);
  assert.ok(secondKey);

  assert.notEqual(
    firstKey,
    secondKey
  );
});
