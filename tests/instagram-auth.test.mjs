
import test from "node:test";
import assert from "node:assert/strict";

import {
  getInstagramAppConfig,
  getInstagramCredentials,
  normalizeInstagramId,
  createInstagramAuthorizationUrl,
  createInstagramOAuthState,
  parseInstagramAuthorizationCallback,
  exchangeInstagramCode,
  exchangeInstagramLongLivedToken,
  refreshInstagramToken,
  getInstagramTokenExpiration,
  requestInstagramGraph,
  verifyInstagramAccount,
} from "../scripts/shared/instagram-api.mjs";

import {
  parseTokenArguments,
  getTokenVariableNames,
  getScopesForPurpose,
} from "../scripts/auth/get_instagram_token.mjs";

// ==================================================
// FIXTURES
// ==================================================

const USER_ID = "17841401234567890";

const env = {
  INSTAGRAM_APP_ID: "123456789",

  INSTAGRAM_APP_SECRET:
    "fake-app-secret",

  INSTAGRAM_REDIRECT_URI:
    "https://localhost/",

  INSTAGRAM_API_VERSION:
    "v25.0",

  INSTAGRAM_GDD_USER_ID:
    USER_ID,

  INSTAGRAM_GDD_USERNAME:
    "gdd_example",

  INSTAGRAM_GDD_ACCESS_TOKEN:
    "fake-publishing-token",

  INSTAGRAM_GDD_ANALYTICS_ACCESS_TOKEN:
    "fake-analytics-token",
};

const app = getInstagramAppConfig(env);

// ==================================================
// CONFIGURATION
// ==================================================

test("Instagram identifiers remain strings", () => {
  assert.equal(
    normalizeInstagramId(USER_ID),
    USER_ID
  );

  assert.throws(
    () => normalizeInstagramId(
      Number(USER_ID)
    )
  );
});

test("Publishing and analytics credentials remain separate", () => {
  const publishing =
    getInstagramCredentials(
      "garretts_dev_desk",
      { env }
    );

  const analytics =
    getInstagramCredentials(
      "garretts_dev_desk",
      {
        env,
        purpose: "analytics",
      }
    );

  assert.equal(
    publishing.accessToken,
    "fake-publishing-token"
  );

  assert.equal(
    analytics.accessToken,
    "fake-analytics-token"
  );
});

test("Missing analytics tokens never fall back to publishing tokens", () => {
  assert.throws(
    () => getInstagramCredentials(
      "garretts_dev_desk",
      {
        env: {
          ...env,
          INSTAGRAM_GDD_ANALYTICS_ACCESS_TOKEN: "",
        },
        purpose: "analytics",
      }
    )
  );
});

// ==================================================
// AUTHORIZATION URL
// ==================================================

test("Instagram OAuth state is unique", () => {
  assert.notEqual(
    createInstagramOAuthState(),
    createInstagramOAuthState()
  );
});

test("Authorization URLs contain the requested scopes and state", () => {
  const url = new URL(
    createInstagramAuthorizationUrl({
      appId: app.appId,
      redirectUri: app.redirectUri,
      state: "test-state",
      scopes:
        getScopesForPurpose("combined"),
    })
  );

  assert.equal(
    url.origin,
    "https://www.instagram.com"
  );

  assert.equal(
    url.pathname,
    "/oauth/authorize"
  );

  assert.equal(
    url.searchParams.get("state"),
    "test-state"
  );

  assert.equal(
    url.searchParams.get("force_reauth"),
    "true"
  );

  assert.ok(
    url.searchParams
      .get("scope")
      .includes(
        "instagram_business_content_publish"
      )
  );

  assert.ok(
    url.searchParams
      .get("scope")
      .includes(
        "instagram_business_manage_insights"
      )
  );

  assert.equal(
    url.href.includes(app.appSecret),
    false
  );
});

test("Analytics authorization does not request publishing", () => {
  assert.equal(
    getScopesForPurpose("analytics")
      .includes(
        "instagram_business_content_publish"
      ),
    false
  );
});

// ==================================================
// CALLBACK VALIDATION
// ==================================================

function parseCallback(callbackUrl) {
  return parseInstagramAuthorizationCallback({
    callbackUrl,
    redirectUri: app.redirectUri,
    expectedState: "test-state",
  });
}

test("A valid callback yields the authorization code", () => {
  assert.equal(
    parseCallback(
      "https://localhost/?code=test-code&state=test-state#_"
    ),
    "test-code"
  );
});

test("Incorrect OAuth states are rejected", () => {
  assert.throws(
    () => parseCallback(
      "https://localhost/?code=test-code&state=wrong"
    )
  );
});

test("Unexpected redirect origins are rejected", () => {
  assert.throws(
    () => parseCallback(
      "https://example.com/?code=test-code&state=test-state"
    )
  );
});

test("Duplicate authorization codes are rejected", () => {
  assert.throws(
    () => parseCallback(
      "https://localhost/?code=a&code=b&state=test-state"
    )
  );
});

test("Denied authorization is rejected", () => {
  assert.throws(
    () => parseCallback(
      "https://localhost/?error=access_denied&state=test-state"
    )
  );
});

// ==================================================
// TOKEN EXCHANGE
// ==================================================

test("Authorization codes are exchanged using POST", async () => {
  const result =
    await exchangeInstagramCode({
      ...app,
      code: "test-code",

      async fetchImpl(input, options) {
        assert.equal(
          String(input),
          "https://api.instagram.com/oauth/access_token"
        );

        assert.equal(
          options.method,
          "POST"
        );

        assert.equal(
          options.body.get("code"),
          "test-code"
        );

        assert.equal(
          options.body.get("grant_type"),
          "authorization_code"
        );

        return Response.json({
          data: [
            {
              access_token:
                "short-token",
              user_id: USER_ID,
            },
          ],
        });
      },
    });

  assert.equal(
    result.accessToken,
    "short-token"
  );

  assert.equal(
    result.userId,
    USER_ID
  );
});

test("Long-lived exchange uses the Instagram grant", async () => {
  const result =
    await exchangeInstagramLongLivedToken({
      accessToken: "short-token",
      appSecret: app.appSecret,

      async fetchImpl(input) {
        const url = new URL(input);

        assert.equal(
          url.origin,
          "https://graph.instagram.com"
        );

        assert.equal(
          url.searchParams.get("grant_type"),
          "ig_exchange_token"
        );

        return Response.json({
          access_token: "long-token",
          token_type: "bearer",
          expires_in: 5184000,
        });
      },
    });

  assert.equal(
    result.accessToken,
    "long-token"
  );

  assert.equal(
    result.expiresIn,
    5184000
  );
});

test("Token refresh uses its dedicated grant", async () => {
  const result =
    await refreshInstagramToken({
      accessToken: "long-token",

      async fetchImpl(input) {
        const url = new URL(input);

        assert.equal(
          url.pathname,
          "/refresh_access_token"
        );

        assert.equal(
          url.searchParams.get("grant_type"),
          "ig_refresh_token"
        );

        return Response.json({
          access_token: "renewed-token",
          expires_in: 5184000,
        });
      },
    });

  assert.equal(
    result.accessToken,
    "renewed-token"
  );
});

test("Expiration is calculated from the returned lifetime", () => {
  assert.equal(
    getInstagramTokenExpiration(
      3600,
      new Date("2027-01-01T12:00:00Z")
    ),
    "2027-01-01T13:00:00.000Z"
  );

  assert.equal(
    getInstagramTokenExpiration(null),
    null
  );
});

// ==================================================
// ACCOUNT VERIFICATION
// ==================================================

test("Instagram account identity is verified", async () => {
  const result =
    await verifyInstagramAccount({
      accessToken: "test-token",
      expectedUserId: USER_ID,
      expectedUsername: "gdd_example",
      authMode: "instagram_login",

      async fetchImpl(input, options) {
        const url = new URL(input);

        assert.ok(
          url.pathname.endsWith("/me")
        );

        assert.equal(
          options.method,
          "GET"
        );

        return Response.json({
          user_id: USER_ID,
          username: "gdd_example",
        });
      },
    });

  assert.equal(
    result.userId,
    USER_ID
  );
});

test("Wrapped account identity responses are supported", async () => {
  const result =
    await verifyInstagramAccount({
      accessToken: "test-token",
      authMode: "instagram_login",

      async fetchImpl() {
        return Response.json({
          data: [
            {
              user_id: USER_ID,
              username: "gdd_example",
            },
          ],
        });
      },
    });

  assert.equal(
    result.userId,
    USER_ID
  );
});

test("Wrong Instagram usernames are rejected", async () => {
  await assert.rejects(
    () => verifyInstagramAccount({
      accessToken: "test-token",
      expectedUsername: "gdd_example",
      authMode: "instagram_login",

      async fetchImpl() {
        return Response.json({
          user_id: USER_ID,
          username: "wrong_account",
        });
      },
    }),

    /identity mismatch/
  );
});

test("The read helper rejects publishing endpoints", async () => {
  await assert.rejects(
    () => requestInstagramGraph({
      endpoint:
        `${USER_ID}/media_publish`,

      accessToken: "test-token",

      async fetchImpl() {
        assert.fail(
          "Unexpected network request."
        );
      },
    })
  );
});

// ==================================================
// CLI OPTIONS
// ==================================================

test("Authorization defaults to combined GDD access", () => {
  const options =
    parseTokenArguments([]);

  assert.equal(
    options.account,
    "garretts_dev_desk"
  );

  assert.equal(
    options.purpose,
    "combined"
  );
});

test("Analytics authorization maps to dedicated variables", () => {
  const names =
    getTokenVariableNames(
      "garretts_dev_desk",
      "analytics"
    );

  assert.equal(
    names.accessToken,
    "INSTAGRAM_GDD_ANALYTICS_ACCESS_TOKEN"
  );
});

test("Invalid authorization modes are rejected", () => {
  assert.throws(
    () => parseTokenArguments([
      "--mode=unknown",
    ])
  );
});

test("Unified Login discovers assigned Instagram accounts", async () => {
  const result =
    await verifyInstagramAccount({
      authMode: "unified_login",

      accessToken: "test-token",

      apiVersion: "v25.0",

      expectedUserId: USER_ID,

      expectedUsername: "gdd_example",

      async fetchImpl(input, options) {
        const url = new URL(input);

        assert.equal(
          url.origin,
          "https://graph.facebook.com"
        );

        assert.equal(
          url.pathname,
          "/v25.0/me/assigned_instagram_accounts"
        );

        assert.equal(
          options.method,
          "GET"
        );

        assert.equal(
          new Headers(options.headers)
            .get("Authorization"),
          "Bearer test-token"
        );

        return Response.json({
          data: [
            {
              id: USER_ID,
              username: "gdd_example",
            },
          ],
        });
      },
    });

  assert.equal(
    result.userId,
    USER_ID
  );

  assert.equal(
    result.username,
    "gdd_example"
  );
});

test("Unified Login selects the intended assigned account", async () => {
  const result =
    await verifyInstagramAccount({
      authMode: "unified_login",

      accessToken: "test-token",

      expectedUsername:
        "gdd_example",

      async fetchImpl() {
        return Response.json({
          data: [
            {
              id: "99999",
              username: "other_account",
            },
            {
              id: USER_ID,
              username: "gdd_example",
            },
          ],
        });
      },
    });

  assert.equal(
    result.userId,
    USER_ID
  );
});

test("Unified Login rejects an unassigned Instagram account", async () => {
  await assert.rejects(
    () => verifyInstagramAccount({
      authMode: "unified_login",

      accessToken: "test-token",

      expectedUserId: USER_ID,

      expectedUsername: "gdd_example",

      async fetchImpl() {
        return Response.json({
          data: [
            {
              id: "99999",
              username: "other_account",
            },
          ],
        });
      },
    }),

    /identity mismatch/
  );
});

test("Unified Login rejects ambiguous account discovery", async () => {
  await assert.rejects(
    () => verifyInstagramAccount({
      authMode: "unified_login",

      accessToken: "test-token",

      async fetchImpl() {
        return Response.json({
          data: [
            {
              id: USER_ID,
              username: "gdd_example",
            },
            {
              id: "99999",
              username: "other_account",
            },
          ],
        });
      },
    }),

    /ambiguous account/
  );
});

test("Unified Login media reads use the Facebook Graph host", async () => {
  await requestInstagramGraph({
    endpoint: `${USER_ID}/media`,

    authMode: "unified_login",

    accessToken: "test-token",

    async fetchImpl(input) {
      const url = new URL(input);

      assert.equal(
        url.origin,
        "https://graph.facebook.com"
      );

      assert.equal(
        url.searchParams.has("access_token"),
        false
      );

      return Response.json({
        data: [],
      });
    },
  });
});

test("Legacy Instagram Login retains its original Graph host", async () => {
  await requestInstagramGraph({
    endpoint: "me",

    authMode: "instagram_login",

    accessToken: "test-token",

    async fetchImpl(input) {
      assert.equal(
        new URL(input).origin,
        "https://graph.instagram.com"
      );

      return Response.json({
        user_id: USER_ID,
        username: "gdd_example",
      });
    },
  });
});

test("Unified Login is the default credential mode", () => {
  const credentials =
    getInstagramCredentials(
      "garretts_dev_desk",
      { env }
    );

  assert.equal(
    credentials.authMode,
    "unified_login"
  );
});
