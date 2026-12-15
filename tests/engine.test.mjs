
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  loadQueueFile,
  writeJsonAtomic,
} from "../scripts/shared/storage.mjs";

import {
  buildPublicationTasks,
} from "../scripts/shared/queue.mjs";

import {
  createAdapterRegistry,
  createProductionRegistry,
} from "../scripts/platforms/index.mjs";

import {
  runScheduler,
  hasExecutionErrors,
} from "../scripts/post_due.mjs";

import {
  createSimulatedAdapter,
} from "./fixtures/simulated-adapter.mjs";

// ==================================================
// TEST CONFIGURATION
// ==================================================

const baseConfig = loadConfig();

const defaultOptions = {
  manualRun: true,
  dryRun: false,
  allowLatePosts: false,
  maxLatenessMinutes: 60,

  targetPlatform: "all",
  targetAccount: "all",
  targetPostId: null,
};

const defaultClock = () =>
  new Date("2027-01-05T14:22:00Z");

// ==================================================
// TEST FIXTURES
// ==================================================

function createTestConfig() {
  const config = structuredClone(
    baseConfig
  );

  // Enable platforms in this in-memory test
  // configuration only.

  for (
    const platform
    of Object.values(
      config.scheduler.platforms
    )
  ) {
    platform.enabled = true;
  }

  for (
    const account
    of Object.values(
      config.accounts.accounts
    )
  ) {
    account.enabled = true;

    for (
      const platform
      of Object.values(account.platforms)
    ) {
      platform.enabled = true;
    }
  }

  return config;
}

function createFakeEnvironment(config) {
  const env = {};

  for (
    const account
    of Object.values(
      config.accounts.accounts
    )
  ) {
    for (
      const platform
      of Object.values(account.platforms)
    ) {
      for (
        const [key, name]
        of Object.entries(platform)
      ) {
        if (key.endsWith("_env")) {
          env[name] = `test-only-${name}`;
        }
      }
    }
  }

  return env;
}

function createPost(overrides = {}) {
  return {
    id: "engine-test-001",

    account: "garretts_dev_desk",

    theme: "testing",

    series: "engine_tests",

    scheduled_at:
      "2027-01-05T09:15:00-05:00",

    posts: [
      "Example root post.",
      "Example second segment.",
    ],

    media: [],
    alt: [],

    platforms: {
      threads: {
        status: "queued",
      },

      bluesky: {
        status: "queued",
      },

      mastodon: {
        status: "queued",
      },
    },

    ...overrides,
  };
}

function createQuietLogger() {
  return {
    info() {},
    warn() {},
    error() {},
    success() {},
    section() {},
    runtime() {},
    summary() {},
  };
}

function createQueueFixture(
  t,
  items
) {
  const directory = fs.mkdtempSync(
    path.join(
      os.tmpdir(),
      "social-scheduler-engine-"
    )
  );

  t.after(() => {
    fs.rmSync(directory, {
      recursive: true,
      force: true,
    });
  });

  const filePath = path.join(
    directory,
    "queue.json"
  );

  writeJsonAtomic(
    filePath,
    items
  );

  return {
    filePath,

    read() {
      return loadQueueFile(filePath).items;
    },

    raw() {
      return fs.readFileSync(
        filePath,
        "utf8"
      );
    },

    queueLoader() {
      return {
        documents: [
          loadQueueFile(filePath),
        ],

        errors: [],
      };
    },
  };
}

function createTestRegistry() {
  return createAdapterRegistry({
    threads:
      createSimulatedAdapter(),

    bluesky:
      createSimulatedAdapter(),

    mastodon:
      createSimulatedAdapter(),
  });
}

async function execute(
  fixture,
  overrides = {}
) {
  const config =
    overrides.config ??
    createTestConfig();

  return runScheduler({
    config,

    env: createFakeEnvironment(config),

    registry: createTestRegistry(),

    queueLoader: fixture.queueLoader,

    clock: defaultClock,

    logger: createQuietLogger(),

    ...overrides,

    options: {
      ...defaultOptions,
      ...overrides.options,
    },
  });
}

// ==================================================
// ADAPTER REGISTRY TESTS
// ==================================================

test("Production registry contains all three platform adapters", () => {
  const registry =
    createProductionRegistry();

  assert.equal(
    registry.size,
    4
  );

  assert.equal(
    registry.has("bluesky"),
    true
  );

  assert.equal(
    registry.has("threads"),
    true
  );

  assert.equal(
    registry.has("mastodon"),
    true
  );

  assert.equal(
    registry.has("instagram"),
    true
  );
});

test("Invalid adapter interfaces are rejected", () => {
  assert.throws(() => {
    createAdapterRegistry({
      bluesky: {
        prepare() {},
      },
    });
  });
});

test("Unsupported platform adapters are rejected", () => {
  assert.throws(() => {
    createAdapterRegistry({
      unknown_platform: {
        prepare() {},
        publishSegment() {},
      },
    });
  });
});

// ==================================================
// QUEUE ORDERING AND TARGET FILTERS
// ==================================================

test("Publication tasks are sorted by scheduled time", () => {
  const config = createTestConfig();

  const first = createPost({
    id: "first",

    scheduled_at:
      "2027-01-05T09:30:00-05:00",
  });

  const second = createPost({
    id: "second",

    scheduled_at:
      "2027-01-05T09:15:00-05:00",
  });

  const result = buildPublicationTasks(
    [
      {
        filePath: "queue.json",
        items: [first, second],
      },
    ],
    config,
    defaultOptions
  );

  assert.equal(
    result.tasks.length,
    6
  );

  assert.equal(
    result.tasks[0].id,
    "second"
  );

  assert.equal(
    result.tasks.at(-1).id,
    "first"
  );
});

test("Platform-specific timestamps control task ordering", () => {
  const config = createTestConfig();

  const item = createPost();

  item.platforms.bluesky.scheduled_at =
    "2027-01-05T09:45:00-05:00";

  const result = buildPublicationTasks(
    [
      {
        filePath: "queue.json",
        items: [item],
      },
    ],
    config,
    defaultOptions
  );

  assert.equal(
    result.tasks.at(-1).platform,
    "bluesky"
  );
});

test("Platform filter selects only the intended destination", () => {
  const config = createTestConfig();

  const result = buildPublicationTasks(
    [
      {
        filePath: "queue.json",
        items: [createPost()],
      },
    ],
    config,
    {
      ...defaultOptions,
      targetPlatform: "bluesky",
    }
  );

  assert.equal(
    result.tasks.length,
    1
  );

  assert.equal(
    result.tasks[0].platform,
    "bluesky"
  );
});

test("Account filter supports legacy account aliases", () => {
  const config = createTestConfig();

  const items = [
    createPost({
      id: "gdd-post",
    }),

    createPost({
      id: "edge-post",
      account: "edge_studio",
    }),
  ];

  const result = buildPublicationTasks(
    [
      {
        filePath: "queue.json",
        items,
      },
    ],
    config,
    {
      ...defaultOptions,

      targetAccount:
        "garrett_dev_desk",
    }
  );

  assert.equal(
    result.tasks.length,
    3
  );

  assert.ok(
    result.tasks.every(
      (task) =>
        task.accountId ===
        "garretts_dev_desk"
    )
  );
});

test("Post ID filter selects one content entry", () => {
  const config = createTestConfig();

  const result = buildPublicationTasks(
    [
      {
        filePath: "queue.json",

        items: [
          createPost({ id: "first" }),
          createPost({ id: "second" }),
        ],
      },
    ],

    config,

    {
      ...defaultOptions,
      targetPostId: "second",
    }
  );

  assert.equal(
    result.tasks.length,
    3
  );

  assert.ok(
    result.tasks.every(
      (task) => task.id === "second"
    )
  );
});

// ==================================================
// SUCCESSFUL PUBLICATION TESTS
// ==================================================

test("One entry can publish independently to three platforms", async (t) => {
  const fixture = createQueueFixture(
    t,
    [createPost()]
  );

  const summary = await execute(
    fixture
  );

  const [item] = fixture.read();

  assert.equal(summary.posted, 3);

  assert.equal(
    summary.publishedSegments,
    6
  );

  assert.equal(
    item.platforms.threads.status,
    "posted"
  );

  assert.equal(
    item.platforms.bluesky.status,
    "posted"
  );

  assert.equal(
    item.platforms.mastodon.status,
    "posted"
  );

  assert.equal(
    hasExecutionErrors(summary),
    false
  );
});

test("Bluesky reply segments receive root and parent references", async (t) => {
  const fixture = createQueueFixture(
    t,

    [
      createPost({
        posts: [
          "Root post.",
          "First reply.",
          "Second reply.",
        ],

        platforms: {
          bluesky: {
            status: "queued",
          },
        },
      }),
    ]
  );

  const adapter =
    createSimulatedAdapter();

  const registry =
    createAdapterRegistry({
      bluesky: adapter,
    });

  await execute(
    fixture,
    { registry }
  );

  const calls = adapter.calls.publish;

  assert.equal(calls.length, 3);

  assert.equal(calls[0].root, null);

  assert.equal(calls[0].previous, null);

  assert.equal(
    calls[1].root.uri,
    calls[2].root.uri
  );

  assert.notEqual(
    calls[1].previous.uri,
    calls[2].previous.uri
  );
});

test("Successful posts are not published again", async (t) => {
  const fixture = createQueueFixture(
    t,
    [createPost()]
  );

  const registry =
    createTestRegistry();

  const first = await execute(
    fixture,
    { registry }
  );

  const second = await execute(
    fixture,
    { registry }
  );

  assert.equal(first.posted, 3);
  assert.equal(second.posted, 0);
  assert.equal(second.tasks, 0);

  assert.equal(
    registry.get("bluesky")
      .calls.publish.length,
    2
  );
});

// ==================================================
// PLATFORM ISOLATION TESTS
// ==================================================

test("Preparation failure does not block other platforms", async (t) => {
  const fixture = createQueueFixture(
    t,
    [createPost()]
  );

  const registry =
    createAdapterRegistry({
      threads:
        createSimulatedAdapter({
          failPreparation: true,
        }),

      bluesky:
        createSimulatedAdapter(),

      mastodon:
        createSimulatedAdapter(),
    });

  const summary = await execute(
    fixture,
    { registry }
  );

  const [item] = fixture.read();

  assert.equal(
    item.platforms.threads.status,
    "error"
  );

  assert.equal(
    item.platforms.bluesky.status,
    "posted"
  );

  assert.equal(
    item.platforms.mastodon.status,
    "posted"
  );

  assert.equal(summary.error, 1);
  assert.equal(summary.posted, 2);

  assert.equal(
    hasExecutionErrors(summary),
    true
  );
});

test("Targeted publication leaves unselected platforms queued", async (t) => {
  const fixture = createQueueFixture(
    t,
    [createPost()]
  );

  const summary = await execute(
    fixture,
    {
      options: {
        targetPlatform: "bluesky",
      },
    }
  );

  const [item] = fixture.read();

  assert.equal(summary.posted, 1);

  assert.equal(
    item.platforms.bluesky.status,
    "posted"
  );

  assert.equal(
    item.platforms.threads.status,
    "queued"
  );

  assert.equal(
    item.platforms.mastodon.status,
    "queued"
  );
});

test("Disabled platforms remain queued", async (t) => {
  const fixture = createQueueFixture(
    t,
    [createPost()]
  );

  const config = createTestConfig();

  config.scheduler.platforms.threads.enabled =
    false;

  const summary = await execute(
    fixture,
    { config }
  );

  const [item] = fixture.read();

  assert.equal(summary.disabled, 1);

  assert.equal(
    item.platforms.threads.status,
    "queued"
  );

  assert.equal(
    item.platforms.bluesky.status,
    "posted"
  );
});

test("Missing adapters leave publication tasks queued", async (t) => {
  const fixture = createQueueFixture(
    t,

    [
      createPost({
        platforms: {
          bluesky: {
            status: "queued",
          },
        },
      }),
    ]
  );

  const summary = await execute(
    fixture,
    {
      registry:
        createAdapterRegistry({}),
    }
  );

  assert.equal(
    summary.unavailable,
    1
  );

  assert.equal(
    fixture.read()[0]
      .platforms.bluesky.status,
    "queued"
  );
});

// ==================================================
// PUBLICATION FAILURE TESTS
// ==================================================

test("Ambiguous API failure becomes uncertain", async (t) => {
  const fixture = createQueueFixture(
    t,

    [
      createPost({
        platforms: {
          bluesky: {
            status: "queued",
          },
        },
      }),
    ]
  );

  const adapter =
    createSimulatedAdapter({
      failAtIndex: 1,
    });

  const registry =
    createAdapterRegistry({
      bluesky: adapter,
    });

  const summary = await execute(
    fixture,
    { registry }
  );

  const state =
    fixture.read()[0].platforms.bluesky;

  assert.equal(summary.uncertain, 1);

  assert.equal(
    state.status,
    "uncertain"
  );

  assert.equal(
    state.published_posts.length,
    1
  );

  assert.equal(
    state.pending_publication.index,
    1
  );
});

test("Uncertain publications are not automatically retried", async (t) => {
  const fixture = createQueueFixture(
    t,

    [
      createPost({
        platforms: {
          bluesky: {
            status: "uncertain",
          },
        },
      }),
    ]
  );

  const registry =
    createTestRegistry();

  const summary = await execute(
    fixture,
    { registry }
  );

  assert.equal(summary.tasks, 0);

  assert.equal(
    registry.get("bluesky")
      .calls.publish.length,
    0
  );
});

test("Invalid publication responses become uncertain", async (t) => {
  const fixture = createQueueFixture(
    t,

    [
      createPost({
        platforms: {
          bluesky: {
            status: "queued",
          },
        },
      }),
    ]
  );

  const registry =
    createAdapterRegistry({
      bluesky:
        createSimulatedAdapter({
          invalidResponseAtIndex: 0,
        }),
    });

  const summary = await execute(
    fixture,
    { registry }
  );

  assert.equal(summary.uncertain, 1);

  assert.equal(
    fixture.read()[0]
      .platforms.bluesky.status,
    "uncertain"
  );
});

test("Interrupted publications require manual verification", async (t) => {
  const fixture = createQueueFixture(
    t,

    [
      createPost({
        platforms: {
          bluesky: {
            status: "publishing",

            publishing_started_at:
              "2027-01-05T14:20:00Z",
          },
        },
      }),
    ]
  );

  const summary = await execute(
    fixture
  );

  const state =
    fixture.read()[0].platforms.bluesky;

  assert.equal(summary.uncertain, 1);

  assert.equal(
    state.status,
    "uncertain"
  );
});

test("A closed window creates a partial publication when some segments succeeded", async (t) => {
  const fixture = createQueueFixture(
    t,

    [
      createPost({
        platforms: {
          bluesky: {
            status: "queued",
          },
        },
      }),
    ]
  );

  let current = new Date(
    "2027-01-05T14:59:00Z"
  );

  const adapter =
    createSimulatedAdapter({
      onPublish() {
        current = new Date(
          "2027-01-05T15:00:00Z"
        );
      },
    });

  const registry =
    createAdapterRegistry({
      bluesky: adapter,
    });

  const summary = await execute(
    fixture,

    {
      registry,

      clock: () => current,

      options: {
        manualRun: false,
      },
    }
  );

  const state =
    fixture.read()[0].platforms.bluesky;

  assert.equal(summary.partial, 1);

  assert.equal(
    state.status,
    "partial"
  );

  assert.equal(
    state.published_posts.length,
    1
  );

  assert.equal(
    adapter.calls.publish.length,
    1
  );
});

// ==================================================
// SCHEDULING TESTS
// ==================================================

test("Overdue posts become missed independently by platform", async (t) => {
  const fixture = createQueueFixture(
    t,
    [createPost()]
  );

  const summary = await execute(
    fixture,
    {
      clock: () =>
        new Date("2027-01-05T17:07:00Z"),
    }
  );

  const [item] = fixture.read();

  assert.equal(summary.missed, 3);

  for (
    const state
    of Object.values(item.platforms)
  ) {
    assert.equal(
      state.status,
      "missed"
    );
  }
});

test("Future posts remain queued", async (t) => {
  const fixture = createQueueFixture(
    t,
    [
      createPost({
        scheduled_at:
          "2027-01-06T09:15:00-05:00",
      }),
    ]
  );

  const summary = await execute(
    fixture
  );

  assert.equal(summary.future, 3);

  assert.equal(
    fixture.read()[0]
      .platforms.bluesky.status,
    "queued"
  );
});

test("Scheduled execution outside publishing windows makes no changes", async (t) => {
  const fixture = createQueueFixture(
    t,
    [createPost()]
  );

  const original = fixture.raw();

  const summary = await execute(
    fixture,
    {
      clock: () =>
        new Date("2027-01-05T07:00:00Z"),

      options: {
        manualRun: false,
      },
    }
  );

  assert.equal(summary.posted, 0);

  assert.equal(
    fixture.raw(),
    original
  );
});

// ==================================================
// DRY-RUN TESTS
// ==================================================

test("Dry runs do not call adapters or modify JSON", async (t) => {
  const fixture = createQueueFixture(
    t,
    [createPost()]
  );

  const original = fixture.raw();

  const registry =
    createTestRegistry();

  const summary = await execute(
    fixture,
    {
      registry,

      env: {},

      options: {
        dryRun: true,
      },
    }
  );

  assert.equal(summary.previewed, 3);

  assert.equal(
    summary.previewedSegments,
    6
  );

  for (
    const adapter
    of registry.values()
  ) {
    assert.equal(
      adapter.calls.prepare.length,
      0
    );

    assert.equal(
      adapter.calls.publish.length,
      0
    );
  }

  assert.equal(
    fixture.raw(),
    original
  );
});

test("Dry runs validate future content on disabled platforms", async (t) => {
  const fixture = createQueueFixture(
    t,

    [
      createPost({
        scheduled_at:
          "2099-01-05T09:15:00-05:00",
      }),
    ]
  );

  const config = createTestConfig();

  for (
    const platform
    of Object.values(
      config.scheduler.platforms
    )
  ) {
    platform.enabled = false;
  }

  const summary = await execute(
    fixture,
    {
      config,

      registry:
        createProductionRegistry(),

      env: {},

      options: {
        dryRun: true,
      },
    }
  );

  assert.equal(summary.previewed, 3);
  assert.equal(summary.posted, 0);
});

// ==================================================
// QUEUE SAFETY TESTS
// ==================================================

test("Duplicate post IDs block execution", async (t) => {
  const fixture = createQueueFixture(
    t,

    [
      createPost({ id: "duplicate" }),
      createPost({ id: "duplicate" }),
    ]
  );

  const original = fixture.raw();

  await assert.rejects(
    () => execute(fixture),
    /Duplicate post ID/
  );

  assert.equal(
    fixture.raw(),
    original
  );
});

test("Unreadable queue files block live publishing", async (t) => {
  const fixture = createQueueFixture(
    t,
    [createPost()]
  );

  const original = fixture.raw();

  const summary = await execute(
    fixture,
    {
      queueLoader() {
        return {
          documents: [
            loadQueueFile(
              fixture.filePath
            ),
          ],

          errors: [
            {
              filePath: "broken.json",
              message: "Invalid JSON",
            },
          ],
        };
      },
    }
  );

  assert.equal(
    summary.fileErrors,
    1
  );

  assert.equal(summary.posted, 0);

  assert.equal(
    fixture.raw(),
    original
  );
});

test("Unsupported automatic recovery policies block execution", async (t) => {
  const fixture = createQueueFixture(
    t,
    [createPost()]
  );

  const config = createTestConfig();

  config.scheduler.publication
    .retry_uncertain_publications = true;

  await assert.rejects(
    () => execute(fixture, { config }),
    /Unsupported publication policy/
  );
});
