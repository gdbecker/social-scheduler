
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  loadConfig,
  readJson,
  resolveRepositoryPath,
  validateSchedulerConfig,
} from "../scripts/shared/config.mjs";

import {
  resolveAccount,
  isPlatformEnabled,
  getCredentials,
  getRequiredEnvNames,
} from "../scripts/shared/accounts.mjs";

import {
  parseScheduledAt,
  getLocalMinutes,
  getPublishingWindow,
  getRuntimeOptions,
  evaluateSchedule,
  assertPublishingAllowed,
} from "../scripts/shared/scheduling.mjs";

import {
  graphemeCount,
  utf8ByteCount,
  textFits,
  splitLongText,
  expandPosts,
} from "../scripts/shared/text.mjs";

import {
  getMimeType,
  normalizeMedia,
  resolveMediaPath,
  validateExternalMediaUrl,
  validatePlatformMedia,
} from "../scripts/shared/media.mjs";

import {
  validateUniversalPost,
  resolvePlatformPost,
  validatePlatformPost,
  validateUniquePostIds,
} from "../scripts/shared/validation.mjs";

import {
  discoverJsonFiles,
  loadQueueFile,
  writeJsonAtomic,
  saveQueueFile,
  updatePlatformState,
  markInterruptedPublication,
} from "../scripts/shared/storage.mjs";

import {
  redact,
} from "../scripts/shared/logger.mjs";

// ==================================================
// TEST FIXTURES
// ==================================================

const config = loadConfig();

const examples = readJson(
  resolveRepositoryPath(
    "examples/example-posts.json"
  )
);

const settings =
  config.scheduler.scheduler;

const defaultOptions = {
  manualRun: false,
  dryRun: false,
  allowLatePosts: false,
  maxLatenessMinutes: 60,
};

function createPost() {
  return {
    id: "shared-test-001",
    account: "garretts_dev_desk",
    scheduled_at:
      "2027-01-05T09:15:00-05:00",

    posts: [
      "Example publication."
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
  };
}

function createTempDirectory(t) {
  const directory = fs.mkdtempSync(
    path.join(
      os.tmpdir(),
      "social-scheduler-"
    )
  );

  t.after(() => {
    fs.rmSync(directory, {
      recursive: true,
      force: true,
    });
  });

  return directory;
}

// ==================================================
// CONFIGURATION TESTS
// ==================================================

test("Central configuration loads successfully", () => {
  assert.equal(
    config.scheduler.schema_version,
    1
  );

  assert.equal(
    config.accounts.schema_version,
    1
  );
});

test("Repository traversal is rejected", () => {
  assert.throws(() => {
    resolveRepositoryPath("../example.json");
  });
});

test("Overlapping windows are rejected", () => {
  const invalid = structuredClone(
    config.scheduler
  );

  invalid.scheduler.publishing_windows[1].start =
    "09:30";

  assert.throws(() => {
    validateSchedulerConfig(invalid);
  });
});

// ==================================================
// ACCOUNT TESTS
// ==================================================

test("GDD is resolved as the default account", () => {
  assert.equal(
    resolveAccount(undefined, config).id,
    "garretts_dev_desk"
  );
});

test("Legacy GDD alias is resolved", () => {
  assert.equal(
    resolveAccount(
      "garrett_dev_desk",
      config
    ).id,
    "garretts_dev_desk"
  );
});

test("Edge Studio account is resolved", () => {
  assert.equal(
    resolveAccount(
      "edge_studio",
      config
    ).id,
    "edge_studio"
  );
});

test("Unknown accounts are rejected", () => {
  assert.throws(() => {
    resolveAccount("unknown_account", config);
  });
});

test("Globally disabled platforms cannot publish", () => {
  const testConfig = structuredClone(config);

  testConfig.scheduler.platforms.bluesky.enabled =
    false;

  const result = isPlatformEnabled(
    "garretts_dev_desk",
    "bluesky",
    testConfig
  );

  assert.equal(result.enabled, false);
});

test("Account-level platform disablement is respected", () => {
  const testConfig = structuredClone(config);

  testConfig.scheduler.platforms.bluesky.enabled =
    true;

  testConfig.accounts.accounts
    .garretts_dev_desk.platforms.bluesky.enabled =
    false;

  assert.equal(
    isPlatformEnabled(
      "garretts_dev_desk",
      "bluesky",
      testConfig
    ).enabled,
    false
  );
});

test("Credential names are resolved without secrets", () => {
  const names = getRequiredEnvNames(
    "garretts_dev_desk",
    "bluesky",
    config
  );

  assert.ok(
    names.includes("BLUESKY_GDD_IDENTIFIER")
  );

  assert.ok(
    names.includes("BLUESKY_GDD_APP_PASSWORD")
  );
});

test("Credentials can be loaded from an injected environment", () => {
  const credentials = getCredentials(
    "garretts_dev_desk",
    "bluesky",
    config,
    {
      BLUESKY_GDD_IDENTIFIER:
        "example.bsky.social",

      BLUESKY_GDD_APP_PASSWORD:
        "test-only-password",
    }
  );

  assert.equal(
    credentials.identifier,
    "example.bsky.social"
  );

  assert.equal(
    credentials.app_password,
    "test-only-password"
  );
});

test("Missing credentials cause a validation error", () => {
  assert.throws(() => {
    getCredentials(
      "edge_studio",
      "bluesky",
      config,
      {}
    );
  });
});

// ==================================================
// TIMESTAMP TESTS
// ==================================================

test("Explicit Eastern offsets are parsed correctly", () => {
  const timestamp = parseScheduledAt(
    "2027-01-05T09:15:00-05:00"
  );

  assert.equal(
    timestamp.toISOString(),
    "2027-01-05T14:15:00.000Z"
  );
});

test("Missing timezone offsets are rejected", () => {
  assert.throws(() => {
    parseScheduledAt(
      "2027-01-05T09:15:00"
    );
  });
});

test("Invalid calendar dates are rejected", () => {
  assert.throws(() => {
    parseScheduledAt(
      "2027-02-30T09:15:00-05:00"
    );
  });
});

test("Leap day is accepted in a leap year", () => {
  assert.doesNotThrow(() => {
    parseScheduledAt(
      "2028-02-29T09:15:00-05:00"
    );
  });
});

// ==================================================
// TIMEZONE TESTS
// ==================================================

test("Winter UTC time converts to Eastern correctly", () => {
  assert.equal(
    getLocalMinutes(
      new Date("2027-01-05T14:17:00Z"),
      "America/New_York"
    ),
    557
  );
});

test("Summer UTC time converts to Eastern correctly", () => {
  assert.equal(
    getLocalMinutes(
      new Date("2027-07-05T13:17:00Z"),
      "America/New_York"
    ),
    557
  );
});

test("Morning publishing window is recognized", () => {
  const window = getPublishingWindow(
    settings,
    new Date("2027-01-05T14:22:00Z")
  );

  assert.equal(
    window.name,
    "morning"
  );
});

test("Publishing window excludes its ending minute", () => {
  const window = getPublishingWindow(
    settings,
    new Date("2027-01-05T15:00:00Z")
  );

  assert.equal(window, null);
});

// ==================================================
// SCHEDULING DECISION TESTS
// ==================================================

function evaluateAt(now, overrides = {}) {
  return evaluateSchedule({
    scheduledAt:
      "2027-01-05T09:15:00-05:00",

    settings,

    options: {
      ...defaultOptions,
      ...overrides,
    },

    now: new Date(now),
  });
}

test("Future posts remain ineligible", () => {
  assert.equal(
    evaluateAt(
      "2027-01-05T14:00:00Z"
    ).status,
    "future"
  );
});

test("Due posts inside publishing windows are eligible", () => {
  assert.equal(
    evaluateAt(
      "2027-01-05T14:22:00Z"
    ).eligible,
    true
  );
});

test("Due posts outside windows are deferred", () => {
  assert.equal(
    evaluateAt(
      "2027-01-05T14:16:00Z"
    ).status,
    "deferred"
  );
});

test("Overdue posts are marked as missed", () => {
  assert.equal(
    evaluateAt(
      "2027-01-05T17:07:00Z"
    ).status,
    "missed"
  );
});

test("Manual runs bypass publishing windows", () => {
  assert.equal(
    evaluateAt(
      "2027-01-05T14:16:00Z",
      {
        manualRun: true,
      }
    ).eligible,
    true
  );
});

test("Manual runs retain lateness restrictions", () => {
  assert.equal(
    evaluateAt(
      "2027-01-05T17:07:00Z",
      {
        manualRun: true,
      }
    ).status,
    "missed"
  );
});

test("Explicit late override permits overdue manual publishing", () => {
  assert.equal(
    evaluateAt(
      "2027-01-05T17:07:00Z",
      {
        manualRun: true,
        allowLatePosts: true,
      }
    ).eligible,
    true
  );
});

test("Scheduled runtime cannot enable late override", () => {
  const options = getRuntimeOptions(
    config,
    {
      GITHUB_EVENT_NAME: "schedule",
      ALLOW_LATE_POSTS: "true",
    }
  );

  assert.equal(
    options.allowLatePosts,
    false
  );
});

test("Ineligible publication safeguard throws", () => {
  assert.throws(() => {
    assertPublishingAllowed({
      scheduledAt:
        "2027-01-05T09:15:00-05:00",

      settings,
      options: defaultOptions,

      now: new Date(
        "2027-01-05T14:16:00Z"
      ),
    });
  });
});

// ==================================================
// TEXT PROCESSING TESTS
// ==================================================

test("Emoji sequences use grapheme-aware counting", () => {
  assert.equal(
    graphemeCount("👨‍👩‍👧‍👦"),
    1
  );
});

test("Combining accents count as one grapheme", () => {
  assert.equal(
    graphemeCount("e\u0301"),
    1
  );
});

test("UTF-8 bytes are counted independently", () => {
  assert.equal(
    utf8ByteCount("😀"),
    4
  );
});

test("Short text remains unchanged", () => {
  assert.deepEqual(
    splitLongText(
      "Short example.",
      {
        maxLength: 300,
      }
    ),
    ["Short example."]
  );
});

test("Long text is split within configured limits", () => {
  const text =
    "This is a test sentence. ".repeat(40);

  const segments = splitLongText(
    text,
    {
      maxLength: 300,
      maxBytes: 3000,
    }
  );

  assert.ok(segments.length > 1);

  for (const segment of segments) {
    assert.ok(
      textFits(segment, {
        maxLength: 300,
        maxBytes: 3000,
      })
    );
  }
});

test("URLs remain intact during text splitting", () => {
  const url =
    "https://example.com/a-long-resource-path";

  const text =
    "Some useful information. ".repeat(11) +
    url;

  const segments = splitLongText(
    text,
    {
      maxLength: 300,
    }
  );

  assert.ok(
    segments.some(
      (segment) => segment.includes(url)
    )
  );
});

test("Overlong individual URLs are rejected", () => {
  const url =
    "https://example.com/" +
    "a".repeat(400);

  assert.throws(() => {
    splitLongText(url, {
      maxLength: 300,
    });
  });
});

test("Unicode text also respects byte limits", () => {
  const segments = splitLongText(
    "😀".repeat(100),
    {
      maxLength: 300,
      maxBytes: 100,
    }
  );

  for (const segment of segments) {
    assert.ok(
      utf8ByteCount(segment) <= 100
    );
  }

  assert.equal(
    segments.join(""),
    "😀".repeat(100)
  );
});

test("Automatic splitting can be disabled", () => {
  assert.throws(() => {
    expandPosts(
      ["a".repeat(501)],
      {
        maxLength: 500,
        autoSplit: false,
      }
    );
  });
});

test("Explicit text segments retain their order", () => {
  assert.deepEqual(
    expandPosts(
      [
        "First post",
        "Second post",
      ],
      {
        maxLength: 300,
      }
    ),
    [
      "First post",
      "Second post",
    ]
  );
});

// ==================================================
// MEDIA TESTS
// ==================================================

test("Common image MIME types are recognized", () => {
  assert.equal(
    getMimeType("example.PNG"),
    "image/png"
  );

  assert.equal(
    getMimeType("example.jpg"),
    "image/jpeg"
  );
});

test("Unsupported file extensions are rejected", () => {
  assert.throws(() => {
    getMimeType("example.exe");
  });
});

test("Media outside configured media directory is rejected", () => {
  assert.throws(() => {
    resolveMediaPath(
      "package.json",
      config
    );
  });
});

test("Missing local media files are rejected", () => {
  assert.throws(() => {
    normalizeMedia(
      ["media/nonexistent-test-image.png"],
      [],
      config
    );
  });
});

test("External HTTPS media is normalized", () => {
  const media = normalizeMedia(
    [
      {
        type: "image",
        url: "https://example.com/image.png",
        alt: "Example image",
      },
    ],
    [],
    config
  );

  assert.equal(
    media[0].type,
    "image"
  );

  assert.equal(
    media[0].alt,
    "Example image"
  );

  assert.equal(
    media[0].absolutePath,
    null
  );
});

test("Non-HTTPS media URLs are rejected", () => {
  assert.throws(() => {
    validateExternalMediaUrl(
      "http://example.com/image.png"
    );
  });
});

test("Bluesky rejects external-only media", () => {
  const media = normalizeMedia(
    [
      {
        type: "image",
        url: "https://example.com/image.png",
      },
    ],
    [],
    config
  );

  assert.throws(() => {
    validatePlatformMedia(
      media,
      "bluesky",
      config
    );
  });
});

test("Platform attachment limits are enforced", () => {
  const media = Array.from(
    { length: 5 },
    () => ({
      type: "image",
      absolutePath: "/example/image.png",
    })
  );

  assert.throws(() => {
    validatePlatformMedia(
      media,
      "bluesky",
      config
    );
  });
});

// ==================================================
// CONTENT VALIDATION TESTS
// ==================================================

test("Foundation examples pass universal validation", () => {
  for (const item of examples) {
    assert.doesNotThrow(() => {
      validateUniversalPost(
        item,
        config
      );
    });
  }
});

test("Legacy top-level publication status is rejected", () => {
  const item = createPost();

  item.status = "queued";

  assert.throws(() => {
    validateUniversalPost(item, config);
  });
});

test("Platform-specific timestamp overrides are inherited", () => {
  const item = createPost();

  item.platforms.bluesky.scheduled_at =
    "2027-01-05T09:25:00-05:00";

  const resolved = resolvePlatformPost(
    item,
    "bluesky",
    config
  );

  assert.equal(
    resolved.scheduledAt.toISOString(),
    "2027-01-05T14:25:00.000Z"
  );
});

test("Platform-specific text does not modify shared text", () => {
  const item = createPost();

  item.platforms.mastodon.posts = [
    "Custom Mastodon text. #IndieDev",
  ];

  const resolved = validatePlatformPost(
    item,
    "mastodon",
    config
  );

  assert.equal(
    resolved.posts[0],
    "Custom Mastodon text. #IndieDev"
  );

  assert.equal(
    item.posts[0],
    "Example publication."
  );
});

test("An explicit empty media override removes shared attachments", () => {
  const item = createPost();

  item.media = [
    "media/example.png",
  ];

  item.alt = [
    "Shared image",
  ];

  item.platforms.bluesky.media = [];

  const resolved = validatePlatformPost(
    item,
    "bluesky",
    config
  );

  assert.deepEqual(resolved.media, []);
  assert.deepEqual(resolved.alt, []);
});

test("A platform must be explicitly selected", () => {
  const item = createPost();

  delete item.platforms.mastodon;

  assert.throws(() => {
    resolvePlatformPost(
      item,
      "mastodon",
      config
    );
  });
});

test("Invalid publication statuses are rejected", () => {
  const item = createPost();

  item.platforms.bluesky.status =
    "invalid_status";

  assert.throws(() => {
    validateUniversalPost(item, config);
  });
});

test("Queued posts with publication history are rejected", () => {
  const item = createPost();

  item.platforms.bluesky.posted_at =
    "2027-01-05T14:20:00Z";

  assert.throws(() => {
    validatePlatformPost(
      item,
      "bluesky",
      config
    );
  });
});

test("Duplicate global post IDs are rejected", () => {
  const documents = [
    {
      filePath: "posts/a.json",
      items: [createPost()],
    },
    {
      filePath: "posts/b.json",
      items: [createPost()],
    },
  ];

  assert.throws(() => {
    validateUniquePostIds(documents);
  });
});

// ==================================================
// STORAGE TESTS
// ==================================================

test("Queue files are discovered recursively", (t) => {
  const directory = createTempDirectory(t);

  const nested = path.join(
    directory,
    "nested"
  );

  fs.mkdirSync(nested);

  fs.writeFileSync(
    path.join(directory, "a.json"),
    "[]"
  );

  fs.writeFileSync(
    path.join(nested, "b.json"),
    "[]"
  );

  fs.writeFileSync(
    path.join(directory, "ignore.txt"),
    "ignore"
  );

  assert.equal(
    discoverJsonFiles(directory).length,
    2
  );
});

test("Atomic persistence writes valid JSON", (t) => {
  const directory = createTempDirectory(t);

  const file = path.join(
    directory,
    "queue.json"
  );

  writeJsonAtomic(file, [createPost()]);

  const document = loadQueueFile(file);

  assert.equal(
    document.items.length,
    1
  );

  assert.equal(
    document.items[0].id,
    "shared-test-001"
  );
});

test("Dry-run storage does not modify queue files", (t) => {
  const directory = createTempDirectory(t);

  const file = path.join(
    directory,
    "queue.json"
  );

  const item = createPost();

  writeJsonAtomic(file, [item]);

  const original = fs.readFileSync(
    file,
    "utf8"
  );

  const document = loadQueueFile(file);

  document.items[0].platforms.bluesky.status =
    "posted";

  saveQueueFile(
    document,
    {
      dryRun: true,
    }
  );

  assert.equal(
    fs.readFileSync(file, "utf8"),
    original
  );
});

test("Publication statuses are independent by platform", () => {
  const item = createPost();

  updatePlatformState(
    item,
    "bluesky",
    "posted",
    {
      posted_at:
        "2027-01-05T14:20:00Z",
    }
  );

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

test("Interrupted publications become uncertain", () => {
  const item = createPost();

  item.platforms.bluesky.status =
    "publishing";

  assert.equal(
    markInterruptedPublication(
      item,
      "bluesky"
    ),
    true
  );

  assert.equal(
    item.platforms.bluesky.status,
    "uncertain"
  );
});

test("Publication updates cannot overwrite content", () => {
  const item = createPost();

  assert.throws(() => {
    updatePlatformState(
      item,
      "bluesky",
      "posted",
      {
        posts: ["Unintended replacement"],
      }
    );
  });
});

// ==================================================
// LOGGING TESTS
// ==================================================

test("Logger redacts configured credential values", () => {
  const result = redact(
    "Authentication value: example-secret-123",
    {
      BLUESKY_GDD_APP_PASSWORD:
        "example-secret-123",
    }
  );

  assert.ok(
    result.includes("[REDACTED]")
  );

  assert.ok(
    !result.includes("example-secret-123")
  );
});

test("Logger redacts bearer authorization values", () => {
  assert.equal(
    redact(
      "Authorization: Bearer example-token",
      {}
    ),
    "Authorization: Bearer [REDACTED]"
  );
});


test("Cloudflare dispatches are not treated as manual runs", () => {
  const runtimeConfig = loadConfig();

  const options = getRuntimeOptions(
    runtimeConfig,
    {
      GITHUB_EVENT_NAME:
        "workflow_dispatch",

      EXECUTION_SOURCE:
        "cloudflare",

      DRY_RUN:
        "false",

      ALLOW_LATE_POSTS:
        "true",
    }
  );

  assert.equal(
    options.manualRun,
    false
  );

  assert.equal(
    options.allowLatePosts,
    false
  );
});

test("Human workflow dispatches retain manual behavior", () => {
  const runtimeConfig = loadConfig();

  const options = getRuntimeOptions(
    runtimeConfig,
    {
      GITHUB_EVENT_NAME:
        "workflow_dispatch",

      EXECUTION_SOURCE:
        "manual",

      ALLOW_LATE_POSTS:
        "true",
    }
  );

  assert.equal(
    options.manualRun,
    true
  );

  assert.equal(
    options.allowLatePosts,
    true
  );
});

test("Legacy local manual commands remain compatible", () => {
  const runtimeConfig = loadConfig();

  const options = getRuntimeOptions(
    runtimeConfig,
    {
      GITHUB_EVENT_NAME:
        "workflow_dispatch",
    }
  );

  assert.equal(
    options.manualRun,
    true
  );
});

test("Native GitHub schedules remain non-manual", () => {
  const runtimeConfig = loadConfig();

  const options = getRuntimeOptions(
    runtimeConfig,
    {
      GITHUB_EVENT_NAME:
        "schedule",

      EXECUTION_SOURCE:
        "github_schedule",

      ALLOW_LATE_POSTS:
        "true",
    }
  );

  assert.equal(
    options.manualRun,
    false
  );

  assert.equal(
    options.allowLatePosts,
    false
  );
});

test("Unknown execution sources cannot enable manual overrides", () => {
  const runtimeConfig = loadConfig();

  const options = getRuntimeOptions(
    runtimeConfig,
    {
      GITHUB_EVENT_NAME:
        "workflow_dispatch",

      EXECUTION_SOURCE:
        "unexpected_source",

      ALLOW_LATE_POSTS:
        "true",
    }
  );

  assert.equal(
    options.manualRun,
    false
  );

  assert.equal(
    options.allowLatePosts,
    false
  );
});
