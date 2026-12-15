
import {
  createInterface,
} from "node:readline/promises";

import {
  stdin,
  stdout,
} from "node:process";

import {
  pathToFileURL,
} from "node:url";

import path from "node:path";

import {
  getInstagramAppConfig,
  createInstagramOAuthState,
  createInstagramAuthorizationUrl,
  parseInstagramAuthorizationCallback,
  exchangeInstagramCode,
  exchangeInstagramLongLivedToken,
  verifyInstagramAccount,
  getInstagramTokenExpiration,
  normalizeInstagramAuthMode,
  normalizeInstagramVersion,
  INSTAGRAM_PUBLISHING_SCOPES,
  INSTAGRAM_ANALYTICS_SCOPES,
  INSTAGRAM_COMBINED_SCOPES,
} from "../shared/instagram-api.mjs";

// ==================================================
// AUTHORIZATION MODES
// ==================================================

export function getScopesForPurpose(
  purpose
) {
  switch (purpose) {
    case "publishing":
      return INSTAGRAM_PUBLISHING_SCOPES;

    case "analytics":
      return INSTAGRAM_ANALYTICS_SCOPES;

    case "combined":
      return INSTAGRAM_COMBINED_SCOPES;

    default:
      throw new Error(
        "Unknown Instagram authorization purpose."
      );
  }
}

// ==================================================
// AUTHORIZATION ARGUMENTS
// ==================================================

export function parseTokenArguments(
  args = []
) {
  const options = {
    account: "garretts_dev_desk",

    purpose: "combined",

    mode: "oauth",
  };

  const seen = new Set();

  for (const argument of args) {
    const separator =
      argument.indexOf("=");

    const name =
      separator === -1
        ? argument
        : argument.slice(0, separator);

    const value =
      separator === -1
        ? null
        : argument.slice(separator + 1);

    if (seen.has(name)) {
      throw new Error(
        "Duplicate authorization argument."
      );
    }

    seen.add(name);

    switch (name) {
      case "--account":
        options.account = value;
        break;

      case "--purpose":
        options.purpose = value;
        break;

      case "--mode":
        options.mode = value;
        break;

      default:
        throw new Error(
          "Unknown Instagram authorization argument."
        );
    }
  }

  if (
    ![
      "garretts_dev_desk",
      "edge_studio",
    ].includes(options.account)
  ) {
    throw new Error(
      "Invalid Instagram account selection."
    );
  }

  getScopesForPurpose(
    options.purpose
  );

  if (
    ![
      "oauth",
      "short-lived",
      "existing-token",
    ].includes(options.mode)
  ) {
    throw new Error(
      "Invalid Instagram authorization mode."
    );
  }

  return options;
}

// ==================================================
// ENVIRONMENT VARIABLE MAPPING
// ==================================================

export function getTokenVariableNames(
  account,
  purpose
) {
  const prefix =
    account === "garretts_dev_desk"
      ? "INSTAGRAM_GDD"
      : account === "edge_studio"
        ? "INSTAGRAM_EDGE"
        : null;

  if (!prefix) {
    throw new Error(
      "Unknown Instagram account."
    );
  }

  getScopesForPurpose(purpose);

  const tokenPrefix =
    purpose === "analytics"
      ? `${prefix}_ANALYTICS`
      : prefix;

  return {
    userId:
      `${prefix}_USER_ID`,

    username:
      `${prefix}_USERNAME`,

    accessToken:
      `${tokenPrefix}_ACCESS_TOKEN`,

    expiresAt:
      `${tokenPrefix}_TOKEN_EXPIRES_AT`,
  };
}

// ==================================================
// INTERACTIVE TOKEN GENERATION
// ==================================================

async function main() {
  if (!stdin.isTTY || !stdout.isTTY) {
    throw new Error(
      "Instagram authorization requires an interactive Terminal."
    );
  }

  const options =
    parseTokenArguments(
      process.argv.slice(2)
    );

  const authMode =
    normalizeInstagramAuthMode(
      process.env.INSTAGRAM_AUTH_MODE ||
        "unified_login"
    );

  if (
    authMode === "unified_login" &&
    options.mode !== "existing-token"
  ) {
    throw new Error(
      "Unified Login requires a dashboard-generated " +
      "token. Use --mode=existing-token."
    );
  }

  const appConfig =
    options.mode === "existing-token"
      ? {
          apiVersion:
            normalizeInstagramVersion(
              process.env.INSTAGRAM_API_VERSION ||
                "v25.0"
            ),
        }
      : getInstagramAppConfig();

  const variableNames =
    getTokenVariableNames(
      options.account,
      options.purpose
    );

  const readline =
    createInterface({
      input: stdin,

      output: stdout,
    });

  try {
    console.log("");
    console.log("Instagram Authorization");
    console.log("==============================");

    console.log(
      `Account: ${options.account}`
    );

    console.log(
      `Purpose: ${options.purpose}`
    );

    console.log(
      `Mode: ${options.mode}`
    );

    console.log(
      "Use a private Terminal session."
    );

    console.log(
      "Do not share callback URLs or token output."
    );

    // Confirm the intended account before
    // accepting any returned credential.

    const expectedUsername = (
      process.env[variableNames.username] ||
      await readline.question(
        "Expected Instagram username: "
      )
    ).trim().replace(/^@/, "");

    if (!expectedUsername) {
      throw new Error(
        "An expected Instagram username is required."
      );
    }

    let token;

    // --------------------------------------
    // OAuth authorization
    // --------------------------------------

    if (options.mode === "oauth") {
      const state =
        createInstagramOAuthState();

      const authorizationUrl =
        createInstagramAuthorizationUrl({
          appId:
            appConfig.appId,

          redirectUri:
            appConfig.redirectUri,

          scopes:
            getScopesForPurpose(
              options.purpose
            ),

          state,
        });

      console.log("");
      console.log(
        "Open this URL in your browser:"
      );

      console.log("");
      console.log(authorizationUrl);
      console.log("");

      const callbackUrl =
        await readline.question(
          "Paste the complete redirected URL: "
        );

      const code =
        parseInstagramAuthorizationCallback({
          callbackUrl,

          redirectUri:
            appConfig.redirectUri,

          expectedState:
            state,
        });

      const shortLived =
        await exchangeInstagramCode({
          ...appConfig,

          code,
        });

      token =
        await exchangeInstagramLongLivedToken({
          accessToken:
            shortLived.accessToken,

          appSecret:
            appConfig.appSecret,
        });
    }

    // --------------------------------------
    // Dashboard-generated short-lived token
    // --------------------------------------

    if (
      options.mode === "short-lived"
    ) {
      const shortLivedToken =
        await readline.question(
          "Paste the short-lived Instagram token: "
        );

      token =
        await exchangeInstagramLongLivedToken({
          accessToken:
            shortLivedToken.trim(),

          appSecret:
            appConfig.appSecret,
        });
    }

    // --------------------------------------
    // Existing token verification
    // --------------------------------------

    if (
      options.mode === "existing-token"
    ) {
      const existingToken =
        await readline.question(
          "Paste the existing Instagram token: "
        );

      if (!existingToken.trim()) {
        throw new Error(
          "An Instagram token is required."
        );
      }

      token = {
        accessToken:
          existingToken.trim(),

        expiresIn: null,
      };
    }

    // --------------------------------------
    // Verify account identity
    // --------------------------------------

    const identity =
      await verifyInstagramAccount({
        accessToken:
          token.accessToken,

        apiVersion:
          appConfig.apiVersion,

        authMode,

        expectedUserId:
          process.env[
            variableNames.userId
          ] || undefined,

        expectedUsername,
      });

    const expiresAt =
      getInstagramTokenExpiration(
        token.expiresIn
      );

    console.log("");
    console.log(
      "Account identity verified."
    );

    console.log(
      `Username: ${identity.username}`
    );

    console.log(
      `User ID: ${identity.userId}`
    );

    console.log(
      `Expires: ${expiresAt ?? "Unknown"}`
    );

    console.log("");
    console.log(
      "Identity verification does not establish " +
      "publishing or Insights permissions."
    );

    const confirmation =
      await readline.question(
        "Display the credential for local .env setup? (yes/no): "
      );

    if (
      confirmation.trim().toLowerCase() !==
      "yes"
    ) {
      console.log(
        "Token output declined."
      );

      return;
    }

    // Tokens are only displayed after
    // explicit interactive confirmation.

    console.log("");
    console.log(
      "Copy the following into your local .env:"
    );

    console.log("");

    console.log(
      `${variableNames.userId}=${identity.userId}`
    );

    console.log(
      `${variableNames.username}=${identity.username}`
    );

    console.log(
      `${variableNames.accessToken}=${token.accessToken}`
    );

    console.log(
      `${variableNames.expiresAt}=${expiresAt ?? ""}`
    );

    console.log("");
    console.log(
      "No files have been changed."
    );

    console.log(
      "Never commit these credentials to Git."
    );

  } finally {
    readline.close();
  }
}

// ==================================================
// DIRECT EXECUTION
// ==================================================

const isDirectExecution =
  process.argv[1] &&
  import.meta.url ===
    pathToFileURL(
      path.resolve(process.argv[1])
    ).href;

if (isDirectExecution) {
  main().catch((error) => {
    // Do not print arbitrary exceptions from
    // authorization or token exchange requests.

    const status =
      Number.isSafeInteger(error?.status)
        ? error.status
        : "unknown";

    const apiCode =
      Number.isSafeInteger(error?.apiCode)
        ? error.apiCode
        : "unknown";

    console.error(
      "Instagram authorization failed."
    );

    console.error(
      `HTTP status: ${status}`
    );

    console.error(
      `API code: ${apiCode}`
    );

    console.error(
      "Verify application configuration, redirect URI, " +
      "account identity and authorization permissions."
    );

    console.error(
      "For Unified Login, generate a token in the " +
      "Meta dashboard and use --mode=existing-token."
    );

    process.exitCode = 1;
  });
}
