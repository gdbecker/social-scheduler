
import test from "node:test";
import assert from "node:assert/strict";

import {
  loadConfig,
} from "../scripts/shared/config.mjs";

import {
  parseAuthorizationCode,
  exchangeAuthorizationCode,
  exchangeLongLivedToken,
  verifyThreadsToken,
} from "../scripts/auth/get_threads_token.mjs";

import {
  refreshThreadsToken,
  getRefreshTargets,
  createGitHubSecretUpdater,
  refreshAllThreadsTokens,
} from "../scripts/auth/refresh_threads_tokens.mjs";

const baseConfig = loadConfig();

function createTestConfig() {
  const config =
    structuredClone(baseConfig);

  for (
    const account
    of Object.values(
      config.accounts.accounts
    )
  ) {
    account.enabled = true;

    account.platforms.threads.enabled =
      true;
  }

  return config;
}

function createLogger() {
  return {
    info() {},
    warn() {},
    error() {},
    success() {},
    summary() {},
  };
}

// ==================================================
// AUTHORIZATION CODE PARSING
// ==================================================

test("Raw authorization codes are accepted", () => {
  assert.equal(
    parseAuthorizationCode(
      "example-auth-code",
      "https://localhost/"
    ),

    "example-auth-code"
  );
});

test("Authorization codes are extracted from matching redirect URLs", () => {
  assert.equal(
    parseAuthorizationCode(
      "https://localhost/?code=example-auth-code",
      "https://localhost/"
    ),

    "example-auth-code"
  );
});

test("Unexpected redirect origins are rejected", () => {
  assert.throws(() => {
    parseAuthorizationCode(
      "https://example.com/?code=example",
      "https://localhost/"
    );
  });
});

test("Redirect URLs without codes are rejected", () => {
  assert.throws(() => {
    parseAuthorizationCode(
      "https://localhost/",
      "https://localhost/"
    );
  });
});

// ==================================================
// TOKEN EXCHANGE
// ==================================================

test("Authorization code exchange uses the correct endpoint and form body", async () => {
  const result =
    await exchangeAuthorizationCode({
      appId: "example-app",

      appSecret:
        "example-secret",

      redirectUri:
        "https://localhost/",

      code:
        "example-auth-code",

      async fetchImpl(input, options) {
        assert.equal(
          String(input),

          "https://graph.threads.net/oauth/access_token"
        );

        assert.equal(
          options.method,
          "POST"
        );

        assert.equal(
          options.body.get("grant_type"),
          "authorization_code"
        );

        assert.equal(
          options.body.get("code"),
          "example-auth-code"
        );

        return Response.json({
          access_token:
            "test-short-token",

          user_id:
            "123456",
        });
      },
    });

  assert.equal(
    result.accessToken,
    "test-short-token"
  );

  assert.equal(
    result.userId,
    "123456"
  );
});

test("Short-lived tokens can be exchanged for long-lived tokens", async () => {
  const result =
    await exchangeLongLivedToken({
      shortLivedToken:
        "test-short-token",

      appSecret:
        "test-app-secret",

      async fetchImpl(input) {
        const url = new URL(input);

        assert.equal(
          url.pathname,
          "/access_token"
        );

        assert.equal(
          url.searchParams.get("grant_type"),
          "th_exchange_token"
        );

        return Response.json({
          access_token:
            "test-long-token",

          expires_in:
            5_184_000,
        });
      },
    });

  assert.equal(
    result.accessToken,
    "test-long-token"
  );

  assert.equal(
    result.expiresIn,
    5_184_000
  );
});

test("Missing long-lived token responses are rejected", async () => {
  await assert.rejects(
    () => exchangeLongLivedToken({
      shortLivedToken:
        "test-short-token",

      appSecret:
        "test-app-secret",

      async fetchImpl() {
        return Response.json({});
      },
    })
  );
});

// ==================================================
// ACCOUNT VERIFICATION
// ==================================================

test("Token identity is verified through the me endpoint", async () => {
  const identity =
    await verifyThreadsToken({
      accessToken:
        "test-access-token",

      async fetchImpl(input, options) {
        const url = new URL(input);

        assert.equal(
          url.pathname,
          "/v1.0/me"
        );

        assert.equal(
          options.headers.Authorization,
          "Bearer test-access-token"
        );

        return Response.json({
          id: "123456",

          username:
            "example_account",
        });
      },
    });

  assert.deepEqual(
    identity,

    {
      userId: "123456",

      username:
        "example_account",
    }
  );
});

// ==================================================
// TOKEN REFRESH
// ==================================================

test("Token renewal uses the Threads refresh grant", async () => {
  const result =
    await refreshThreadsToken({
      accessToken:
        "test-old-token",

      async fetchImpl(input) {
        const url = new URL(input);

        assert.equal(
          url.pathname,
          "/refresh_access_token"
        );

        assert.equal(
          url.searchParams.get("grant_type"),
          "th_refresh_token"
        );

        return Response.json({
          access_token:
            "test-refreshed-token",

          expires_in:
            5_184_000,
        });
      },
    });

  assert.equal(
    result.accessToken,
    "test-refreshed-token"
  );
});

test("Expired tokens are reported safely", async () => {
  await assert.rejects(
    () => refreshThreadsToken({
      accessToken:
        "test-expired-token",

      async fetchImpl() {
        return Response.json(
          {
            error: {
              code: 190,

              message:
                "Simulated expired token details.",
            },
          },

          { status: 400 }
        );
      },
    }),

    (error) => {
      assert.equal(
        error.apiCode,
        190
      );

      assert.ok(
        !error.message.includes(
          "test-expired-token"
        )
      );

      return true;
    }
  );
});

test("Refresh targets are resolved from account configuration", () => {
  const config =
    createTestConfig();

  const targets =
    getRefreshTargets(config);

  assert.ok(
    targets.some(
      (target) =>
        target.accountId ===
        "garretts_dev_desk"
    )
  );

  assert.ok(
    targets.some(
      (target) =>
        target.accountId ===
        "edge_studio"
    )
  );
});

test("Disabled accounts are excluded from token maintenance", () => {
  const config =
    createTestConfig();

  config.accounts.accounts
    .edge_studio.enabled =
      false;

  const targets =
    getRefreshTargets(config);

  assert.ok(
    !targets.some(
      (target) =>
        target.accountId ===
        "edge_studio"
    )
  );
});

// ==================================================
// GITHUB SECRET UPDATES
// ==================================================

test("GitHub secrets are supplied via stdin rather than command arguments", () => {
  const calls = [];

  const updater =
    createGitHubSecretUpdater({
      repository:
        "example/social-scheduler",

      pat:
        "test-only-pat",

      spawnImpl(command, args, options) {
        calls.push({
          command,
          args,
          options,
        });

        return {
          status: 0,
          stdout: "",
        };
      },
    });

  updater.preflight();

  updater.setSecret(
    "THREADS_EXAMPLE_ACCESS_TOKEN",
    "test-new-token"
  );

  const update =
    calls.at(-1);

  assert.equal(
    update.command,
    "gh"
  );

  assert.equal(
    update.options.input,
    "test-new-token"
  );

  assert.ok(
    !update.args.includes(
      "test-new-token"
    )
  );
});

test("GitHub secret update errors do not expose raw CLI output", () => {
  const updater =
    createGitHubSecretUpdater({
      repository:
        "example/social-scheduler",

      pat:
        "test-only-pat",

      spawnImpl() {
        return {
          status: 1,

          stderr:
            "Sensitive test output.",
        };
      },
    });

  assert.throws(
    () => updater.preflight(),

    (error) => {
      assert.ok(
        !error.message.includes(
          "Sensitive"
        )
      );

      return true;
    }
  );
});

// ==================================================
// COMPLETE RENEWAL LIFECYCLE
// ==================================================

function createRefreshFixture({
  wrongIdentity = false,

  failFirstAccount = false,
} = {}) {
  const config =
    createTestConfig();

  const env = {};

  const identities = new Map();

  const updates = [];

  const calls = [];

  const targets =
    getRefreshTargets(config);

  for (
    const [index, target]
    of targets.entries()
  ) {
    const userId =
      String(1000 + index);

    const token =
      `test-token-${index}`;

    env[target.userIdEnv] =
      userId;

    env[target.secretName] =
      token;

    identities.set(
      token,
      userId
    );
  }

  async function fetchImpl(input, options) {
    const url = new URL(input);

    calls.push(url.pathname);

    if (
      url.pathname ===
      "/refresh_access_token"
    ) {
      const oldToken =
        url.searchParams.get(
          "access_token"
        );

      if (
        failFirstAccount &&
        oldToken === "test-token-0"
      ) {
        return Response.json(
          {
            error: {
              code: 190,
            },
          },

          { status: 400 }
        );
      }

      const newToken =
        `${oldToken}-refreshed`;

      identities.set(
        newToken,

        wrongIdentity
          ? "999999"
          : identities.get(oldToken)
      );

      return Response.json({
        access_token:
          newToken,

        expires_in:
          5_184_000,
      });
    }

    if (
      url.pathname ===
      "/v1.0/me"
    ) {
      const token =
        options.headers.Authorization
          .replace("Bearer ", "");

      return Response.json({
        id: identities.get(token),

        username:
          "example_account",
      });
    }

    throw new Error(
      "Unexpected authentication request."
    );
  }

  const updater = {
    preflight() {},

    setSecret(name, value) {
      updates.push({
        name,
        value,
      });
    },
  };

  return {
    config,
    env,
    fetchImpl,
    updater,
    updates,
    calls,

    logger:
      createLogger(),
  };
}

test("Configured accounts are refreshed independently", async () => {
  const fixture =
    createRefreshFixture();

  const result =
    await refreshAllThreadsTokens(
      fixture
    );

  assert.equal(result.refreshed, 2);
  assert.equal(result.failed, 0);

  assert.equal(
    fixture.updates.length,
    2
  );
});

test("Wrong refreshed account identity prevents secret replacement", async () => {
  const fixture =
    createRefreshFixture({
      wrongIdentity: true,
    });

  const result =
    await refreshAllThreadsTokens(
      fixture
    );

  assert.equal(result.refreshed, 0);
  assert.equal(result.failed, 2);

  assert.equal(
    fixture.updates.length,
    0
  );
});

test("One failed account does not block renewal of other accounts", async () => {
  const fixture =
    createRefreshFixture({
      failFirstAccount: true,
    });

  const result =
    await refreshAllThreadsTokens(
      fixture
    );

  assert.equal(result.refreshed, 1);
  assert.equal(result.failed, 1);

  assert.equal(
    fixture.updates.length,
    1
  );
});

test("GitHub preflight failure prevents token refresh requests", async () => {
  const fixture =
    createRefreshFixture();

  fixture.updater.preflight = () => {
    throw new Error(
      "Simulated GitHub permission failure."
    );
  };

  await assert.rejects(
    () => refreshAllThreadsTokens(
      fixture
    )
  );

  assert.equal(
    fixture.calls.length,
    0
  );
});
