
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

// ==================================================
// LOAD FOUNDATION FILES
// ==================================================

function readJson(relativePath) {
  const fileUrl = new URL(
    relativePath,
    import.meta.url
  );

  return JSON.parse(
    fs.readFileSync(fileUrl, "utf8")
  );
}

const schedulerConfig = readJson(
  "../config/scheduler.json"
);

const accountConfig = readJson(
  "../config/accounts.json"
);

const examples = readJson(
  "../examples/example-posts.json"
);

const packageConfig = readJson(
  "../package.json"
);

const supportedPlatforms = [
  "threads",
  "bluesky",
  "mastodon",
  "instagram",
];

// ==================================================
// PACKAGE CONFIGURATION
// ==================================================

test("Package uses ES modules", () => {
  assert.equal(
    packageConfig.type,
    "module"
  );
});

test("Package is protected from npm publication", () => {
  assert.equal(
    packageConfig.private,
    true
  );
});

// ==================================================
// SCHEDULER CONFIGURATION
// ==================================================

test("Scheduler uses a valid timezone", () => {
  assert.doesNotThrow(() => {
    new Intl.DateTimeFormat("en-US", {
      timeZone:
        schedulerConfig.scheduler.timezone,
    });
  });
});

test("Maximum posting delay is positive", () => {
  const delay =
    schedulerConfig.scheduler.max_lateness_minutes;

  assert.ok(
    Number.isFinite(delay) && delay > 0
  );
});

test("Request timeout is positive", () => {
  const timeout =
    schedulerConfig.scheduler.request_timeout_ms;

  assert.ok(
    Number.isFinite(timeout) && timeout > 0
  );
});

test("Publishing windows are valid and ordered", () => {
  const windows =
    schedulerConfig.scheduler.publishing_windows;

  assert.ok(Array.isArray(windows));
  assert.ok(windows.length > 0);

  function toMinutes(value) {
    assert.match(
      value,
      /^(?:[01]\d|2[0-3]):[0-5]\d$/
    );

    const [hours, minutes] =
      value.split(":").map(Number);

    return hours * 60 + minutes;
  }

  let previousEnd = -1;

  for (const window of windows) {
    assert.equal(
      typeof window.name,
      "string"
    );

    const start = toMinutes(window.start);
    const end = toMinutes(window.end);

    assert.ok(
      start < end,
      `${window.name} has an invalid time range`
    );

    assert.ok(
      start >= previousEnd,
      `${window.name} overlaps a previous window`
    );

    previousEnd = end;
  }
});

test("All expected platforms are configured", () => {
  for (const platform of supportedPlatforms) {
    assert.ok(
      Object.hasOwn(
        schedulerConfig.platforms,
        platform
      )
    );

    assert.equal(
      typeof schedulerConfig.platforms[platform].enabled,
      "boolean"
    );
  }
});

// ==================================================
// ACCOUNT CONFIGURATION
// ==================================================

test("Default account exists", () => {
  const defaultAccount =
    schedulerConfig.scheduler.default_account;

  assert.ok(
    Object.hasOwn(
      accountConfig.accounts,
      defaultAccount
    )
  );
});

test("Account aliases resolve to known accounts", () => {
  for (
    const [alias, target]
    of Object.entries(accountConfig.aliases)
  ) {
    assert.ok(
      Object.hasOwn(
        accountConfig.accounts,
        target
      ),
      `Invalid alias: ${alias}`
    );
  }
});

test("Account platform configurations are valid", () => {
  for (
    const [accountName, account]
    of Object.entries(accountConfig.accounts)
  ) {
    assert.equal(
      typeof account.display_name,
      "string"
    );

    assert.equal(
      typeof account.enabled,
      "boolean"
    );

    for (
      const [platform, settings]
      of Object.entries(account.platforms)
    ) {
      assert.ok(
        supportedPlatforms.includes(platform),
        `Unknown platform for ${accountName}`
      );

      assert.equal(
        typeof settings.enabled,
        "boolean"
      );

      for (
        const [key, value]
        of Object.entries(settings)
      ) {
        if (key.endsWith("_env")) {
          assert.match(
            value,
            /^[A-Z][A-Z0-9_]*$/
          );
        }
      }
    }
  }
});

// ==================================================
// EXAMPLE CONTENT
// ==================================================

test("Example content is a nonempty JSON array", () => {
  assert.ok(Array.isArray(examples));
  assert.ok(examples.length > 0);
});

test("Example post identifiers are unique", () => {
  const ids = new Set();

  for (const item of examples) {
    assert.equal(typeof item.id, "string");
    assert.ok(item.id.trim());

    assert.ok(
      !ids.has(item.id),
      `Duplicate content ID: ${item.id}`
    );

    ids.add(item.id);
  }
});

test("Example posts reference valid accounts", () => {
  for (const item of examples) {
    const canonicalAccount =
      accountConfig.aliases[item.account] ??
      item.account ??
      schedulerConfig.scheduler.default_account;

    assert.ok(
      Object.hasOwn(
        accountConfig.accounts,
        canonicalAccount
      ),
      `Unknown account for ${item.id}`
    );
  }
});

function assertValidTimestamp(value) {
  assert.equal(typeof value, "string");

  assert.match(
    value,
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
  );

  assert.ok(
    Number.isFinite(Date.parse(value))
  );
}

test("Example timestamps include timezone offsets", () => {
  for (const item of examples) {
    assertValidTimestamp(item.scheduled_at);
  }
});

test("Example posts use per-platform publication statuses", () => {
  for (const item of examples) {
    assert.ok(
      !Object.hasOwn(item, "status"),
      "Top-level status is not supported"
    );

    assert.ok(
      item.platforms &&
      typeof item.platforms === "object" &&
      !Array.isArray(item.platforms)
    );

    const platforms =
      Object.entries(item.platforms);

    assert.ok(platforms.length > 0);

    for (const [platform, settings] of platforms) {
      assert.ok(
        supportedPlatforms.includes(platform)
      );

      assert.equal(
        settings.status,
        "queued"
      );
    }
  }
});

test("Example content contains valid text and media arrays", () => {
  for (const item of examples) {
    assert.ok(Array.isArray(item.posts));
    assert.ok(Array.isArray(item.media));
    assert.ok(Array.isArray(item.alt));

    for (const text of item.posts) {
      assert.equal(typeof text, "string");
      assert.ok(text.trim());
    }

    assert.ok(
    Array.isArray(item.posts),
    `${item.id}: posts must be an array`
  );

  assert.ok(
    Array.isArray(item.media),
    `${item.id}: media must be an array`
  );

  assert.ok(
    Array.isArray(item.alt),
    `${item.id}: alt must be an array`
  );

  // Validate shared text content.

  for (const post of item.posts) {
    assert.ok(
      typeof post === "string" &&
      post.trim().length > 0,

      `${item.id}: invalid shared post text`
    );
  }

  // Validate effective content for every configured platform.

  for (
    const [platform, settings]
    of Object.entries(item.platforms)
  ) {
    const effectivePosts =
      settings.posts ?? item.posts;

    const effectiveMedia =
      settings.media ?? item.media;

    const effectiveAlt =
      settings.alt ?? item.alt;

    assert.ok(
      Array.isArray(effectivePosts),

      `${item.id}.${platform}: posts must be an array`
    );

    assert.ok(
      Array.isArray(effectiveMedia),

      `${item.id}.${platform}: media must be an array`
    );

    assert.ok(
      Array.isArray(effectiveAlt),

      `${item.id}.${platform}: alt must be an array`
    );

    assert.ok(
      effectivePosts.length > 0 ||
      effectiveMedia.length > 0,

      `${item.id}.${platform}: no publication content`
    );

    for (const post of effectivePosts) {
      assert.ok(
        typeof post === "string" &&
        post.trim().length > 0,

        `${item.id}.${platform}: invalid post text`
      );
    }
  }
  }
});

test("Example platform overrides are valid", () => {
  for (const item of examples) {
    for (
      const settings
      of Object.values(item.platforms)
    ) {
      if (
        Object.hasOwn(
          settings,
          "scheduled_at"
        )
      ) {
        assertValidTimestamp(
          settings.scheduled_at
        );
      }

      if (
        Object.hasOwn(
          settings,
          "posts"
        )
      ) {
        assert.ok(
          Array.isArray(settings.posts)
        );

        for (const text of settings.posts) {
          assert.equal(
            typeof text,
            "string"
          );

          assert.ok(text.trim());
        }
      }
    }
  }
});
