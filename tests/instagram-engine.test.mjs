
import test from "node:test";
import assert from "node:assert/strict";

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  getRuntimeOptions,
} from "../scripts/shared/scheduling.mjs";

import {
  createAdapterRegistry,
} from "../scripts/platforms/index.mjs";

import {
  runScheduler,
} from "../scripts/post_due.mjs";

const NOW =
  new Date("2027-01-05T14:20:00Z");

// ==================================================
// ENGINE FIXTURE
// ==================================================

function createFixture(
  t,

  {
    platformEnabled = true,

    runtimeEnabled = true,

    failPreparation = false,

    failPublication = false,
  } = {}
) {
  const config =
    structuredClone(
      loadConfig()
    );

  config.scheduler.platforms
    .instagram.enabled =
      platformEnabled;

  const env = {
    GITHUB_EVENT_NAME:
      "workflow_dispatch",

    EXECUTION_SOURCE:
      "manual",

    DRY_RUN:
      "false",

    TARGET_PLATFORM:
      "instagram",

    TARGET_ACCOUNT:
      "garretts_dev_desk",

    TARGET_POST_ID:
      "instagram-engine-test",

    ALLOW_LATE_POSTS:
      "false",

    INSTAGRAM_PUBLISHING_ENABLED:
      String(runtimeEnabled),

    INSTAGRAM_GDD_USER_ID:
      "12345",

    INSTAGRAM_GDD_USERNAME:
      "gdd_example",

    INSTAGRAM_GDD_ACCESS_TOKEN:
      "synthetic-token",
  };

  const directory =
    fs.mkdtempSync(
      path.join(
        os.tmpdir(),

        "instagram-engine-"
      )
    );

  t.after(() => {
    fs.rmSync(
      directory,

      {
        recursive: true,
        force: true,
      }
    );
  });

  const filePath =
    path.join(
      directory,

      "queue.json"
    );

  const items = [
    {
      id:
        "instagram-engine-test",

      account:
        "garretts_dev_desk",

      theme:
        "integration_test",

      series:
        "instagram_test",

      scheduled_at:
        "2027-01-05T09:15:00-05:00",

      posts: [
        "Synthetic engine test caption.",
      ],

      media: [
        {
          type:
            "image",

          path:
            "media/instagram/example-image.jpg",

          alt:
            "Synthetic test image.",
        },
      ],

      alt: [],

      platforms: {
        instagram: {
          status:
            "queued",

          format:
            "image",
        },
      },
    },
  ];

  fs.writeFileSync(
    filePath,

    JSON.stringify(items)
  );

  const calls = {
    prepare: 0,

    publish: 0,
  };

  const adapter = {
    async prepare() {
      calls.prepare += 1;

      if (failPreparation) {
        throw new Error(
          "Simulated preparation failure."
        );
      }

      return [
        {
          text:
            "Synthetic engine test caption.",

          creationId:
            "10001",

          format:
            "image",
        },
      ];
    },

    async publishSegment() {
      calls.publish += 1;

      // Verify that pending publication
      // evidence exists on disk before the
      // simulated remote write operation.

      const saved =
        JSON.parse(
          fs.readFileSync(
            filePath,

            "utf8"
          )
        );

      assert.equal(
        saved[0].platforms.instagram
          .status,

        "publishing"
      );

      assert.ok(
        saved[0].platforms.instagram
          .pending_publication
      );

      if (failPublication) {
        throw new Error(
          "Simulated ambiguous write failure."
        );
      }

      return {
        id:
          "20001",
      };
    },
  };

  const registry =
    createAdapterRegistry({
      instagram:
        adapter,
    });

  return {
    calls,

    async run() {
      return runScheduler({
        config,

        env,

        options:
          getRuntimeOptions(
            config,
            env
          ),

        registry,

        clock() {
          return new Date(NOW);
        },

        queueLoader() {
          return {
            documents: [
              {
                filePath,

                items:
                  JSON.parse(
                    fs.readFileSync(
                      filePath,

                      "utf8"
                    )
                  ),
              },
            ],

            errors: [],
          };
        },
      });
    },

    readState() {
      return JSON.parse(
        fs.readFileSync(
          filePath,

          "utf8"
        )
      )[0].platforms.instagram;
    },

    readFile() {
      return fs.readFileSync(
        filePath,

        "utf8"
      );
    },
  };
}

// ==================================================
// ENGINE TESTS
// ==================================================

test("Disabled Instagram configuration preserves queued content", async (t) => {
  const fixture =
    createFixture(t, {
      platformEnabled: false,
    });

  const original =
    fixture.readFile();

  await fixture.run();

  assert.equal(
    fixture.calls.prepare,
    0
  );

  assert.equal(
    fixture.calls.publish,
    0
  );

  assert.equal(
    fixture.readFile(),
    original
  );
});

test("Disabled Instagram runtime permission preserves queued content", async (t) => {
  const fixture =
    createFixture(t, {
      runtimeEnabled: false,
    });

  const original =
    fixture.readFile();

  await fixture.run();

  assert.equal(
    fixture.calls.prepare,
    0
  );

  assert.equal(
    fixture.calls.publish,
    0
  );

  assert.equal(
    fixture.readFile(),
    original
  );
});

test("Successful Instagram publication retains the remote media ID", async (t) => {
  const fixture =
    createFixture(t);

  const result =
    await fixture.run();

  const state =
    fixture.readState();

  const diagnostic =
    JSON.stringify(
      {
        calls: fixture.calls,
        state,
        result,
      },
      null,
      2
    );

  assert.equal(
    fixture.calls.prepare,
    1,
    diagnostic
  );

  assert.equal(
    fixture.calls.publish,
    1,
    diagnostic
  );

  assert.equal(
    state.status,
    "posted",
    diagnostic
  );

  assert.equal(
    state.format,
    "image"
  );

  assert.equal(
    state.published_posts.length,
    1
  );

  assert.equal(
    state.published_posts[0].id,
    "20001"
  );
});

test("Instagram preparation failures do not invoke publication", async (t) => {
  const fixture =
    createFixture(t, {
      failPreparation: true,
    });

  await fixture.run();

  assert.equal(
    fixture.calls.publish,
    0
  );

  assert.equal(
    fixture.readState().status,
    "error"
  );
});

test("Ambiguous Instagram writes are not retried automatically", async (t) => {
  const fixture =
    createFixture(t, {
      failPublication: true,
    });

  const result =
    await fixture.run();

  const diagnostic =
    JSON.stringify(
      {
        calls: fixture.calls,
        state: fixture.readState(),
        result,
      },
      null,
      2
    );

  assert.equal(
    fixture.calls.prepare,
    1,
    diagnostic
  );

  assert.equal(
    fixture.calls.publish,
    1,
    diagnostic
  );

  assert.equal(
    fixture.readState().status,
    "uncertain",
    diagnostic
  );

  await fixture.run();

  assert.equal(
    fixture.calls.publish,
    1,
    "An ambiguous publication must not be retried"
  );
});
