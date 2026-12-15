
import {
  requestJson,
} from "./http.mjs";

import {
  randomBytes,
} from "node:crypto";

// ==================================================
// INSTAGRAM API CONFIGURATION
// ==================================================

export const INSTAGRAM_GRAPH_HOST =
  "https://graph.instagram.com";

export const INSTAGRAM_AUTH_HOST =
  "https://www.instagram.com";

export const INSTAGRAM_TOKEN_HOST =
  "https://api.instagram.com";

export const DEFAULT_INSTAGRAM_API_VERSION =
  "v25.0";

export const INSTAGRAM_PUBLISHING_SCOPES =
  Object.freeze([
    "instagram_business_basic",

    "instagram_business_content_publish",
  ]);

export const INSTAGRAM_ANALYTICS_SCOPES =
  Object.freeze([
    "instagram_business_basic",

    "instagram_business_manage_insights",
  ]);

export const INSTAGRAM_COMBINED_SCOPES =
  Object.freeze([
    ...new Set([
      ...INSTAGRAM_PUBLISHING_SCOPES,

      ...INSTAGRAM_ANALYTICS_SCOPES,
    ]),
  ]);

export const INSTAGRAM_UNIFIED_GRAPH_HOST =
  "https://graph.facebook.com";

export const DEFAULT_INSTAGRAM_AUTH_MODE =
  "unified_login";

export function normalizeInstagramAuthMode(
  value = DEFAULT_INSTAGRAM_AUTH_MODE
) {
  if (
    ![
      "unified_login",
      "instagram_login",
    ].includes(value)
  ) {
    throw new Error(
      "Unsupported Instagram authentication mode."
    );
  }

  return value;
}

// ==================================================
// BASIC VALIDATION
// ==================================================

function requireString(
  value,
  label
) {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    throw new Error(
      `Missing or invalid ${label}.`
    );
  }

  return value.trim();
}

export function normalizeInstagramId(
  value
) {
  const id = requireString(
    value,

    "Instagram identifier"
  );

  if (!/^\d+$/.test(id)) {
    throw new Error(
      "Invalid Instagram identifier."
    );
  }

  return id;
}

export function normalizeInstagramVersion(
  value =
    DEFAULT_INSTAGRAM_API_VERSION
) {
  if (
    typeof value !== "string" ||
    !/^v\d+\.\d+$/.test(value)
  ) {
    throw new Error(
      "Invalid Instagram API version."
    );
  }

  return value;
}

function normalizeRedirectUri(value) {
  const url = new URL(
    requireString(
      value,

      "Instagram redirect URI"
    )
  );

  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new Error(
      "Instagram redirect URI must use HTTPS."
    );
  }

  return url.href;
}

// ==================================================
// APPLICATION CONFIGURATION
// ==================================================

export function getInstagramAppConfig(
  env = process.env
) {
  return {
    appId:
      normalizeInstagramId(
        env.INSTAGRAM_APP_ID
      ),

    appSecret:
      requireString(
        env.INSTAGRAM_APP_SECRET,

        "Instagram App Secret"
      ),

    redirectUri:
      normalizeRedirectUri(
        env.INSTAGRAM_REDIRECT_URI
      ),

    apiVersion:
      normalizeInstagramVersion(
        env.INSTAGRAM_API_VERSION ||
          DEFAULT_INSTAGRAM_API_VERSION
      ),
  };
}

// ==================================================
// ACCOUNT CONFIGURATION
// ==================================================

const ACCOUNT_PREFIXES = Object.freeze({
  garretts_dev_desk:
    "INSTAGRAM_GDD",

  edge_studio:
    "INSTAGRAM_EDGE",
});

export function getInstagramCredentials(
  account,

  {
    purpose = "publishing",

    env = process.env,
  } = {}
) {
  const canonicalAccount =
    account === "garrett_dev_desk"
      ? "garretts_dev_desk"
      : account;

  if (
    !Object.hasOwn(
      ACCOUNT_PREFIXES,

      canonicalAccount
    )
  ) {
    throw new Error(
      "Unknown Instagram account."
    );
  }

  if (
    ![
      "publishing",
      "analytics",
    ].includes(purpose)
  ) {
    throw new Error(
      "Unknown Instagram credential purpose."
    );
  }

  const prefix =
    ACCOUNT_PREFIXES[
      canonicalAccount
    ];

  const tokenPrefix =
    purpose === "analytics"
      ? `${prefix}_ANALYTICS`
      : prefix;

  return {
    accountId:
      canonicalAccount,

    userId:
      normalizeInstagramId(
        env[`${prefix}_USER_ID`]
      ),

    username:
      requireString(
        env[`${prefix}_USERNAME`],

        "Instagram username"
      ).replace(/^@/, ""),

    accessToken:
      requireString(
        env[`${tokenPrefix}_ACCESS_TOKEN`],

        `${tokenPrefix}_ACCESS_TOKEN`
      ),

    expiresAt:
      env[`${tokenPrefix}_TOKEN_EXPIRES_AT`] ||
      null,

    apiVersion:
      normalizeInstagramVersion(
        env.INSTAGRAM_API_VERSION ||
          DEFAULT_INSTAGRAM_API_VERSION
      ),

    authMode:
      normalizeInstagramAuthMode(
        env.INSTAGRAM_AUTH_MODE ||
          DEFAULT_INSTAGRAM_AUTH_MODE
      ),
  };
}

// ==================================================
// OAUTH AUTHORIZATION
// ==================================================

export function createInstagramOAuthState() {
  return randomBytes(24)
    .toString("hex");
}

export function createInstagramAuthorizationUrl({
  appId,

  redirectUri,

  scopes =
    INSTAGRAM_COMBINED_SCOPES,

  state,
}) {
  const validScopes =
    new Set(
      INSTAGRAM_COMBINED_SCOPES
    );

  if (
    !Array.isArray(scopes) ||
    scopes.length === 0 ||
    scopes.some(
      (scope) =>
        !validScopes.has(scope)
    )
  ) {
    throw new Error(
      "Invalid Instagram OAuth scopes."
    );
  }

  const url = new URL(
    `${INSTAGRAM_AUTH_HOST}/oauth/authorize`
  );

  url.searchParams.set(
    "client_id",

    normalizeInstagramId(appId)
  );

  url.searchParams.set(
    "redirect_uri",

    normalizeRedirectUri(
      redirectUri
    )
  );

  url.searchParams.set(
    "scope",

    [...new Set(scopes)]
      .join(",")
  );

  url.searchParams.set(
    "response_type",
    "code"
  );

  url.searchParams.set(
    "enable_fb_login",
    "0"
  );

  url.searchParams.set(
    "force_reauth",
    "true"
  );

  url.searchParams.set(
    "state",

    requireString(
      state,

      "OAuth state"
    )
  );

  return url.href;
}

// ==================================================
// AUTHORIZATION CALLBACK VALIDATION
// ==================================================

export function parseInstagramAuthorizationCallback({
  callbackUrl,

  redirectUri,

  expectedState,
}) {
  const callback =
    new URL(
      requireString(
        callbackUrl,

        "Instagram callback URL"
      )
    );

  const redirect =
    new URL(
      normalizeRedirectUri(
        redirectUri
      )
    );

  if (
    callback.origin !== redirect.origin ||
    callback.pathname !== redirect.pathname ||
    callback.username ||
    callback.password
  ) {
    throw new Error(
      "Instagram callback redirect mismatch."
    );
  }

  for (
    const [key, value]
    of redirect.searchParams
  ) {
    if (
      callback.searchParams.get(key) !==
      value
    ) {
      throw new Error(
        "Instagram callback query mismatch."
      );
    }
  }

  if (
    callback.searchParams.has("error")
  ) {
    throw new Error(
      "Instagram authorization was denied or failed."
    );
  }

  if (
    callback.searchParams.getAll("state")
      .length !== 1 ||
    callback.searchParams.get("state") !==
      requireString(
        expectedState,

        "Expected OAuth state"
      )
  ) {
    throw new Error(
      "Instagram OAuth state mismatch."
    );
  }

  if (
    callback.searchParams.getAll("code")
      .length !== 1
  ) {
    throw new Error(
      "Instagram callback must contain one authorization code."
    );
  }

  return requireString(
    callback.searchParams.get("code"),

    "Instagram authorization code"
  );
}

// ==================================================
// TOKEN RESPONSE NORMALIZATION
// ==================================================

function normalizeTokenResponse(
  response
) {
  let token = response;

  // Support a single wrapped token response.

  if (Array.isArray(response?.data)) {
    if (
      response.data.length !== 1 ||
      response.access_token
    ) {
      throw new Error(
        "Ambiguous Instagram token response."
      );
    }

    token = response.data[0];
  }

  const accessToken =
    requireString(
      token?.access_token,

      "Instagram access token"
    );

  const expiresIn =
    Number.isSafeInteger(
      token?.expires_in
    ) &&
    token.expires_in > 0
      ? token.expires_in
      : null;

  return {
    accessToken,

    // Do not convert large identifiers from
    // potentially imprecise JavaScript numbers.

    userId:
      typeof token.user_id === "string" &&
      /^\d+$/.test(token.user_id)
        ? token.user_id
        : Number.isSafeInteger(token.user_id) &&
          token.user_id > 0
          ? String(token.user_id)
          : null,

    expiresIn,

    tokenType:
      typeof token.token_type === "string"
        ? token.token_type
        : null,
  };
}

// ==================================================
// SHORT-LIVED TOKEN EXCHANGE
// ==================================================

export async function exchangeInstagramCode({
  appId,

  appSecret,

  redirectUri,

  code,

  fetchImpl = globalThis.fetch,
}) {
  const body = new FormData();

  body.set(
    "client_id",
    normalizeInstagramId(appId)
  );

  body.set(
    "client_secret",
    requireString(
      appSecret,
      "Instagram App Secret"
    )
  );

  body.set(
    "grant_type",
    "authorization_code"
  );

  body.set(
    "redirect_uri",
    normalizeRedirectUri(redirectUri)
  );

  body.set(
    "code",
    requireString(
      code,
      "Instagram authorization code"
    )
  );

  const response =
    await requestJson(
      `${INSTAGRAM_TOKEN_HOST}/oauth/access_token`,

      {
        method: "POST",

        headers: {
        },

        body,

        timeoutMs: 30000,

        fetchImpl,
      }
    );

  return normalizeTokenResponse(
    response
  );
}

// ==================================================
// LONG-LIVED TOKEN EXCHANGE
// ==================================================

export async function exchangeInstagramLongLivedToken({
  accessToken,

  appSecret,

  fetchImpl = globalThis.fetch,
}) {
  const url = new URL(
    `${INSTAGRAM_GRAPH_HOST}/access_token`
  );

  url.searchParams.set(
    "grant_type",

    "ig_exchange_token"
  );

  url.searchParams.set(
    "client_secret",

    requireString(
      appSecret,

      "Instagram App Secret"
    )
  );

  url.searchParams.set(
    "access_token",

    requireString(
      accessToken,

      "Instagram short-lived token"
    )
  );

  const response =
    await requestJson(
      url.href,

      {
        method: "GET",

        timeoutMs: 30000,

        fetchImpl,
      }
    );

  return normalizeTokenResponse(
    response
  );
}

// ==================================================
// LONG-LIVED TOKEN REFRESH
// ==================================================

export async function refreshInstagramToken({
  accessToken,

  fetchImpl = globalThis.fetch,
}) {
  const url = new URL(
    `${INSTAGRAM_GRAPH_HOST}/refresh_access_token`
  );

  url.searchParams.set(
    "grant_type",

    "ig_refresh_token"
  );

  url.searchParams.set(
    "access_token",

    requireString(
      accessToken,

      "Instagram long-lived token"
    )
  );

  const response =
    await requestJson(
      url.href,

      {
        method: "GET",

        timeoutMs: 30000,

        fetchImpl,
      }
    );

  return normalizeTokenResponse(
    response
  );
}

// ==================================================
// TOKEN EXPIRATION
// ==================================================

export function getInstagramTokenExpiration(
  expiresIn,

  now = new Date()
) {
  if (
    !Number.isSafeInteger(expiresIn) ||
    expiresIn <= 0
  ) {
    return null;
  }

  return new Date(
    now.getTime() +
      expiresIn * 1000
  ).toISOString();
}

// ==================================================
// AUTHENTICATED GRAPH REQUESTS
// ==================================================


export async function requestInstagramGraph({
  endpoint,

  accessToken,

  apiVersion =
    DEFAULT_INSTAGRAM_API_VERSION,

  authMode =
    DEFAULT_INSTAGRAM_AUTH_MODE,

  params = {},

  fetchImpl = globalThis.fetch,
}) {
  const mode =
    normalizeInstagramAuthMode(authMode);

  const graphHost =
    mode === "unified_login"
      ? INSTAGRAM_UNIFIED_GRAPH_HOST
      : INSTAGRAM_GRAPH_HOST;

  // Allow only the read-only endpoints
  // required by our authentication foundation.

  const allowedEndpoint =
    /^(?:me(?:\/assigned_instagram_accounts)?|\d+(?:\/(?:media|insights|content_publishing_limit))?)$/;

  if (
    typeof endpoint !== "string" ||
    !allowedEndpoint.test(endpoint)
  ) {
    throw new Error(
      "Invalid Instagram read endpoint."
    );
  }

  if (
    mode === "instagram_login" &&
    endpoint ===
      "me/assigned_instagram_accounts"
  ) {
    throw new Error(
      "Assigned account discovery requires Unified Login."
    );
  }

  const url = new URL(
    `${graphHost}/` +
    `${normalizeInstagramVersion(apiVersion)}/` +
    endpoint
  );

  for (
    const [key, value]
    of Object.entries(params)
  ) {
    if (
      value !== null &&
      value !== undefined
    ) {
      if (
        ["access_token", "appsecret_proof"]
          .includes(key)
      ) {
        throw new Error(
          "Credential parameters cannot be supplied here."
        );
      }

      url.searchParams.set(
        key,
        String(value)
      );
    }
  }

  return requestJson(
    url.href,
    {
      method: "GET",

      headers: {
        Authorization:
          `Bearer ${requireString(
            accessToken,
            "Instagram access token"
          )}`,
      },

      timeoutMs: 30000,

      fetchImpl,
    }
  );
}


// ==================================================
// ACCOUNT IDENTITY VERIFICATION
// ==================================================


export async function verifyInstagramAccount({
  accessToken,

  apiVersion,

  authMode =
    DEFAULT_INSTAGRAM_AUTH_MODE,

  expectedUserId,

  expectedUsername,

  fetchImpl = globalThis.fetch,
}) {
  const mode =
    normalizeInstagramAuthMode(authMode);

  const normalizedExpectedUsername =
    expectedUsername
      ?.trim()
      .replace(/^@/, "")
      .toLowerCase();

  const normalizedExpectedId =
    expectedUserId
      ? normalizeInstagramId(
          expectedUserId
        )
      : null;

  let accounts;

  // ----------------------------------------
  // Unified Login
  // ----------------------------------------

  if (mode === "unified_login") {
    const response =
      await requestInstagramGraph({
        endpoint:
          "me/assigned_instagram_accounts",

        accessToken,

        apiVersion,

        authMode: mode,

        params: {
          fields: "id,username",
          limit: 100,
        },

        fetchImpl,
      });

    if (!Array.isArray(response.data)) {
      throw new Error(
        "Invalid assigned Instagram accounts response."
      );
    }

    accounts =
      response.data.map(
        (account) => ({
          userId:
            normalizeInstagramId(
              account.id
            ),

          username:
            requireString(
              account.username,
              "Instagram username"
            ),
        })
      );

    // Do not silently choose an account
    // from an incomplete discovery result.

    if (response.paging?.next) {
      throw new Error(
        "Assigned Instagram account discovery requires pagination."
      );
    }

  } else {
    // --------------------------------------
    // Legacy Instagram Login
    // --------------------------------------

    const response =
      await requestInstagramGraph({
        endpoint: "me",

        accessToken,

        apiVersion,

        authMode: mode,

        params: {
          fields: "user_id,username",
        },

        fetchImpl,
      });

    const records =
      Array.isArray(response.data)
        ? response.data
        : [response];

    if (records.length !== 1) {
      throw new Error(
        "Ambiguous Instagram account response."
      );
    }

    accounts = records.map(
      (account) => ({
        userId:
          normalizeInstagramId(
            account.user_id
          ),

        username:
          requireString(
            account.username,
            "Instagram username"
          ),
      })
    );
  }

  // ----------------------------------------
  // Confirm intended account
  // ----------------------------------------

  const matches = accounts.filter(
    (account) => {
      const idMatches =
        !normalizedExpectedId ||
        account.userId ===
          normalizedExpectedId;

      const usernameMatches =
        !normalizedExpectedUsername ||
        account.username.toLowerCase() ===
          normalizedExpectedUsername;

      return idMatches &&
        usernameMatches;
    }
  );

  if (matches.length !== 1) {
    throw new Error(
      "Instagram account identity mismatch or ambiguous account."
    );
  }

  return matches[0];
}

export async function requestInstagramPublishing({
  endpoint,

  accessToken,

  apiVersion =
    DEFAULT_INSTAGRAM_API_VERSION,

  authMode =
    DEFAULT_INSTAGRAM_AUTH_MODE,

  params = {},

  timeoutMs = 30000,

  fetchImpl = globalThis.fetch,
}) {
  const mode =
    normalizeInstagramAuthMode(authMode);

  const graphHost =
    mode === "unified_login"
      ? INSTAGRAM_UNIFIED_GRAPH_HOST
      : INSTAGRAM_GRAPH_HOST;

  // Only allow the two write operations
  // required for Instagram publication.

  if (
    typeof endpoint !== "string" ||
    !/^\d+\/(?:media|media_publish)$/
      .test(endpoint)
  ) {
    throw new Error(
      "Unsupported Instagram publishing endpoint."
    );
  }

  const url = new URL(
    `${graphHost}/` +
    `${normalizeInstagramVersion(apiVersion)}/` +
    endpoint
  );

  const body =
    new URLSearchParams();

  for (
    const [key, value]
    of Object.entries(params)
  ) {
    if (
      [
        "access_token",
        "appsecret_proof",
        "client_secret",
      ].includes(key)
    ) {
      throw new Error(
        "Credential parameters are not allowed."
      );
    }

    if (
      value !== undefined &&
      value !== null
    ) {
      body.set(
        key,
        String(value)
      );
    }
  }

  return requestJson(
    url.href,

    {
      method: "POST",

      headers: {
        Authorization:
          `Bearer ${requireString(
            accessToken,
            "Instagram access token"
          )}`,

        "Content-Type":
          "application/x-www-form-urlencoded",
      },

      body,

      timeoutMs,

      fetchImpl,
    }
  );
}
