
import {
  createInterface,
} from "node:readline/promises";

import {
  stdin,
  stdout,
} from "node:process";

import path from "node:path";

import {
  pathToFileURL,
} from "node:url";

import {
  requestJson,
  createFormBody,
} from "../shared/http.mjs";

const GRAPH_HOST =
  "https://graph.threads.net";

// ==================================================
// AUTHORIZATION CODE PARSING
// ==================================================

export function parseAuthorizationCode(
  input,
  redirectUri
) {
  const value = String(input ?? "").trim();

  if (!value) {
    throw new Error(
      "Authorization code is required."
    );
  }

  // Accept a raw authorization code.

  if (!/^https?:\/\//i.test(value)) {
    return value;
  }

  // Alternatively accept the complete
  // OAuth redirect URL.

  let received;
  let expected;

  try {
    received = new URL(value);
    expected = new URL(redirectUri);

  } catch {
    throw new Error(
      "Invalid OAuth redirect URL."
    );
  }

  if (
    received.origin !== expected.origin ||
    received.pathname !== expected.pathname
  ) {
    throw new Error(
      "OAuth redirect URL does not match the configured redirect URI."
    );
  }

  if (received.searchParams.has("error")) {
    throw new Error(
      "Threads authorization was denied or failed."
    );
  }

  const code =
    received.searchParams.get("code");

  if (!code) {
    throw new Error(
      "OAuth redirect URL contains no authorization code."
    );
  }

  return code;
}

// ==================================================
// EXCHANGE AUTHORIZATION CODE
// ==================================================

export async function exchangeAuthorizationCode({
  appId,
  appSecret,
  redirectUri,
  code,
  fetchImpl = globalThis.fetch,
}) {
  for (const value of [
    appId,
    appSecret,
    redirectUri,
    code,
  ]) {
    if (
      typeof value !== "string" ||
      !value.trim()
    ) {
      throw new Error(
        "Missing Threads OAuth configuration."
      );
    }
  }

  const result = await requestJson(
    `${GRAPH_HOST}/oauth/access_token`,

    {
      method: "POST",

      headers: {
        "Content-Type":
          "application/x-www-form-urlencoded",
      },

      body: createFormBody({
        client_id: appId,

        client_secret: appSecret,

        grant_type:
          "authorization_code",

        redirect_uri: redirectUri,

        code,
      }),

      fetchImpl,
    }
  );

  if (
    typeof result.access_token !== "string" ||
    !result.access_token.trim()
  ) {
    throw new Error(
      "Threads returned no short-lived access token."
    );
  }

  return {
    accessToken:
      result.access_token,

    userId:
      result.user_id === undefined
        ? null
        : String(result.user_id),
  };
}

// ==================================================
// EXCHANGE FOR LONG-LIVED TOKEN
// ==================================================

export async function exchangeLongLivedToken({
  shortLivedToken,
  appSecret,
  fetchImpl = globalThis.fetch,
}) {
  if (
    !shortLivedToken ||
    !appSecret
  ) {
    throw new Error(
      "Short-lived token and app secret are required."
    );
  }

  const url = new URL(
    `${GRAPH_HOST}/access_token`
  );

  url.search =
    createFormBody({
      grant_type:
        "th_exchange_token",

      client_secret:
        appSecret,

      access_token:
        shortLivedToken,
    }).toString();

  const result = await requestJson(
    url,
    {
      fetchImpl,
    }
  );

  if (
    typeof result.access_token !== "string" ||
    !result.access_token.trim()
  ) {
    throw new Error(
      "Threads returned no long-lived access token."
    );
  }

  return {
    accessToken:
      result.access_token,

    expiresIn:
      Number.isFinite(result.expires_in)
        ? result.expires_in
        : null,
  };
}

// ==================================================
// VERIFY ACCOUNT IDENTITY
// ==================================================

export async function verifyThreadsToken({
  accessToken,
  fetchImpl = globalThis.fetch,
}) {
  if (
    typeof accessToken !== "string" ||
    !accessToken.trim()
  ) {
    throw new Error(
      "Threads access token is required."
    );
  }

  const url = new URL(
    `${GRAPH_HOST}/v1.0/me`
  );

  url.searchParams.set(
    "fields",
    "id,username"
  );

  const result = await requestJson(
    url,

    {
      headers: {
        Authorization:
          `Bearer ${accessToken}`,
      },

      fetchImpl,
    }
  );

  if (
    typeof result.id !== "string" ||
    !/^\d+$/.test(result.id) ||
    typeof result.username !== "string" ||
    !result.username.trim()
  ) {
    throw new Error(
      "Unable to verify Threads account identity."
    );
  }

  return {
    userId: result.id,

    username: result.username,
  };
}

// ==================================================
// LOCAL INTERACTIVE COMMAND
// ==================================================

async function main() {
  if (
    process.env.GITHUB_ACTIONS === "true" ||
    process.env.CI ||
    !stdin.isTTY ||
    !stdout.isTTY
  ) {
    throw new Error(
      "Token generation requires a local interactive terminal."
    );
  }

  const appId =
    process.env.THREADS_APP_ID;

  const appSecret =
    process.env.THREADS_APP_SECRET;

  const redirectUri =
    process.env.THREADS_REDIRECT_URI;

  const authCode =
    process.env.THREADS_AUTH_CODE;

  const suppliedShortToken =
    process.env.THREADS_SHORT_LIVED_TOKEN;

  if (!appSecret) {
    throw new Error(
      "Missing THREADS_APP_SECRET."
    );
  }

  if (authCode && suppliedShortToken) {
    throw new Error(
      "Supply an authorization code or short-lived token, not both."
    );
  }

  let shortLivedToken =
    suppliedShortToken;

  let expectedUserId = null;

  if (!shortLivedToken) {
    if (!appId || !redirectUri || !authCode) {
      throw new Error(
        "Authorization code exchange requires app ID, redirect URI and authorization code."
      );
    }

    const code =
      parseAuthorizationCode(
        authCode,
        redirectUri
      );

    const exchanged =
      await exchangeAuthorizationCode({
        appId,
        appSecret,
        redirectUri,
        code,
      });

    shortLivedToken =
      exchanged.accessToken;

    expectedUserId =
      exchanged.userId;
  }

  const longLived =
    await exchangeLongLivedToken({
      shortLivedToken,
      appSecret,
    });

  const identity =
    await verifyThreadsToken({
      accessToken:
        longLived.accessToken,
    });

  if (
    expectedUserId &&
    identity.userId !== expectedUserId
  ) {
    throw new Error(
      "Threads token identity does not match the authorization result."
    );
  }

  console.log("");
  console.log(
    "Threads account verified."
  );

  console.log(
    `Username: ${identity.username}`
  );

  console.log(
    `User ID: ${identity.userId}`
  );

  if (longLived.expiresIn !== null) {
    const expiry = new Date(
      Date.now() +
      longLived.expiresIn * 1000
    );

    console.log(
      `Estimated expiry: ${expiry.toISOString()}`
    );
  }

  console.log("");
  console.log(
    "Keep the token private. Never commit it to GitHub."
  );

  const rl = createInterface({
    input: stdin,
    output: stdout,
  });

  try {
    const answer = await rl.question(
      "Reveal long-lived access token in this terminal? [y/N]: "
    );

    if (answer.trim().toLowerCase() === "y") {
      console.log("");
      console.log(longLived.accessToken);
      console.log("");
    } else {
      console.log(
        "Token not displayed or saved."
      );
    }

  } finally {
    rl.close();
  }
}

// ==================================================
// COMMAND-LINE ENTRY POINT
// ==================================================

const executedDirectly =
  Boolean(process.argv[1]) &&
  import.meta.url ===
    pathToFileURL(
      path.resolve(process.argv[1])
    ).href;

if (executedDirectly) {
  main().catch((error) => {
    console.error(
      "Threads token generation failed."
    );

    console.error(
      error instanceof Error
        ? error.message
        : "Unknown authentication error."
    );

    process.exitCode = 1;
  });
}
