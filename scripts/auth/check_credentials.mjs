
import path from "node:path";

import {
  pathToFileURL,
} from "node:url";

import {
  loadConfig,
} from "../shared/config.mjs";

import {
  getAccountPlatform,
} from "../shared/accounts.mjs";

import {
  requestJson,
} from "../shared/http.mjs";

import {
  getInstagramCredentials,
  verifyInstagramAccount,
  requestInstagramGraph,
} from "../shared/instagram-api.mjs";

import {
  normalizeMastodonAnalyticsInstance,
} from "../analytics/platforms/mastodon.mjs";

// ==================================================
// HEALTH CHECK CONFIGURATION
// ==================================================

const ACCOUNTS = [
  "garretts_dev_desk",
  "edge_studio",
];

const PLATFORMS = [
  "threads",
  "bluesky",
  "mastodon",
  "instagram",
];

// ==================================================
// ARGUMENTS
// ==================================================

export function parseHealthArguments(
  args = []
) {
  const options = {
    account: "garretts_dev_desk",

    platform: "all",

    purpose: "all",
  };

  const seen = new Set();

  for (const argument of args) {
    const match =
      argument.match(
        /^--(account|platform|purpose)=(.+)$/
      );

    if (!match || seen.has(match[1])) {
      throw new Error(
        "Invalid credential check argument."
      );
    }

    const [, name, value] = match;

    seen.add(name);

    options[name] =
      value.trim();
  }

  if (
    !["all", ...ACCOUNTS]
      .includes(options.account)
  ) {
    throw new Error(
      "Unknown credential check account."
    );
  }

  if (
    !["all", ...PLATFORMS]
      .includes(options.platform)
  ) {
    throw new Error(
      "Unknown credential check platform."
    );
  }

  if (
    ![
      "all",
      "publishing",
      "analytics",
    ].includes(options.purpose)
  ) {
    throw new Error(
      "Unknown credential check purpose."
    );
  }

  return options;
}

// ==================================================
// SAFE ERROR CLASSIFICATION
// ==================================================

export function classifyCredentialError(error) {
  const status = error?.status;

  const code =
    Number(error?.apiCode);

  if (
    status === 401 ||
    [102, 190].includes(code)
  ) {
    return "authentication_failed";
  }

  if (
    status === 429 ||
    [4, 17, 32, 613, 80002].includes(code)
  ) {
    return "rate_limited";
  }

  if (
    status === 403 ||
    [10, 200].includes(code)
  ) {
    return "permission_denied";
  }

  if (
    error?.kind === "timeout" ||
    error?.name === "TimeoutError"
  ) {
    return "request_timeout";
  }

  if (
    error?.kind === "network" ||
    error?.kind === "network_error"
  ) {
    return "network_error";
  }

  if (
    Number.isInteger(status) &&
    status >= 500
  ) {
    return "server_error";
  }

  return "verification_failed";
}

// ==================================================
// TOKEN EXPIRATION CHECK
// ==================================================

export function assessExpiration(
  expiresAt,

  now = new Date()
) {
  if (!expiresAt) {
    return "unknown";
  }

  if (expiresAt === "never") {
    return "no_fixed_expiration";
  }

  const expiration =
    Date.parse(expiresAt);

  if (!Number.isFinite(expiration)) {
    return "invalid_date";
  }

  const remaining =
    expiration - now.getTime();

  if (remaining <= 0) {
    return "expired";
  }

  if (
    remaining <=
      7 * 24 * 60 * 60 * 1000
  ) {
    return "expiring_soon";
  }

  return "valid";
}

// ==================================================
// ACCOUNT CREDENTIAL MAPPING
// ==================================================

function requiredEnv(
  env,
  name
) {
  if (
    typeof name !== "string" ||
    typeof env[name] !== "string" ||
    !env[name].trim()
  ) {
    throw new Error(
      "Missing credential configuration."
    );
  }

  return env[name].trim();
}

function getMappedCredentials({
  account,

  platform,

  purpose,

  config,

  env,
}) {
  const { settings } =
    getAccountPlatform(
      account,

      platform,

      config
    );

  if (platform === "bluesky") {
    return {
      identifier:
        requiredEnv(
          env,
          settings.identifier_env
        ),

      appPassword:
        requiredEnv(
          env,
          settings.app_password_env
        ),
    };
  }

  const publishingTokenName =
    settings.access_token_env;

  if (
    typeof publishingTokenName !== "string" ||
    !publishingTokenName.endsWith(
      "_ACCESS_TOKEN"
    )
  ) {
    throw new Error(
      "Invalid credential mapping."
    );
  }

  const tokenName =
    purpose === "analytics"
      ? publishingTokenName.replace(
          /_ACCESS_TOKEN$/,
          "_ANALYTICS_ACCESS_TOKEN"
        )
      : publishingTokenName;

  const accessToken =
    requiredEnv(env, tokenName);

  if (platform === "threads") {
    return {
      accessToken,

      userId:
        requiredEnv(
          env,
          settings.user_id_env
        ),
    };
  }

  if (platform === "mastodon") {
    return {
      accessToken,

      instanceUrl:
        normalizeMastodonAnalyticsInstance(
          requiredEnv(
            env,
            settings.instance_url_env
          )
        ),
    };
  }

  throw new Error(
    "Unsupported credential mapping."
  );
}

// ==================================================
// AUTHENTICATED GET REQUEST
// ==================================================

async function authenticatedGet({
  url,

  accessToken,

  fetchImpl,
}) {
  return requestJson(
    url,

    {
      method: "GET",

      headers: {
        Authorization:
          `Bearer ${accessToken}`,
      },

      timeoutMs: 30000,

      fetchImpl,
    }
  );
}

// ==================================================
// THREADS VERIFICATION
// ==================================================

async function checkThreads({
  credentials,

  config,

  fetchImpl,
}) {
  const version =
    config.scheduler.platforms
      .threads.api_version || "v1.0";

  if (!/^v\d+\.\d+$/.test(version)) {
    throw new Error(
      "Invalid Threads API version."
    );
  }

  const result =
    await authenticatedGet({
      url:
        "https://graph.threads.net/" +
        `${version}/me?fields=id,username`,

      accessToken:
        credentials.accessToken,

      fetchImpl,
    });

  if (
    result.id !== credentials.userId ||
    typeof result.username !== "string"
  ) {
    return {
      status: "failed",

      identity: null,

      detail:
        "account_identity_mismatch",
    };
  }

  return {
    status: "healthy",

    identity:
      result.username,

    detail:
      "identity_verified;scopes_not_tested",
  };
}

// ==================================================
// BLUESKY VERIFICATION
// ==================================================

async function checkBluesky({
  credentials,

  config,

  fetchImpl,
}) {
  const service =
    new URL(
      config.scheduler.platforms
        .bluesky.service_url ||
      "https://bsky.social"
    );

  // This initial implementation targets
  // the standard Bluesky login service.

  if (
    service.origin !==
      "https://bsky.social" ||
    service.username ||
    service.password ||
    service.pathname !== "/" ||
    service.search ||
    service.hash
  ) {
    throw new Error(
      "Unsupported Bluesky login service."
    );
  }

  const result =
    await requestJson(
      service.origin +
        "/xrpc/com.atproto.server.createSession",

      {
        method: "POST",

        headers: {
          "Content-Type":
            "application/json",
        },

        body:
          JSON.stringify({
            identifier:
              credentials.identifier,

            password:
              credentials.appPassword,
          }),

        timeoutMs: 30000,

        fetchImpl,
      }
    );

  if (
    typeof result.did !== "string" ||
    !result.did.startsWith("did:") ||
    typeof result.handle !== "string" ||
    typeof result.accessJwt !== "string"
  ) {
    throw new Error(
      "Invalid Bluesky session response."
    );
  }

  // Session tokens are not returned,
  // persisted, or logged.

  return {
    status: "healthy",

    identity:
      result.handle,

    detail:
      "session_authenticated",
  };
}

// ==================================================
// MASTODON VERIFICATION
// ==================================================

async function checkMastodon({
  credentials,

  fetchImpl,
}) {
  const result =
    await authenticatedGet({
      url:
        credentials.instanceUrl +
        "/api/v1/accounts/verify_credentials",

      accessToken:
        credentials.accessToken,

      fetchImpl,
    });

  if (
    typeof result.id !== "string" ||
    typeof result.username !== "string"
  ) {
    throw new Error(
      "Invalid Mastodon account response."
    );
  }

  return {
    status: "healthy",

    identity:
      result.acct ??
      result.username,

    detail:
      "account_authenticated;scopes_not_tested",
  };
}

// ==================================================
// INSTAGRAM VERIFICATION
// ==================================================

export async function checkInstagram({
  credentials,

  purpose,

  fetchImpl,

  now = new Date(),
}) {
  const identity =
    await verifyInstagramAccount({
      accessToken:
        credentials.accessToken,

      apiVersion:
        credentials.apiVersion,

      authMode:
        credentials.authMode,

      expectedUserId:
        credentials.userId,

      expectedUsername:
        credentials.username,

      fetchImpl,
    });

  const expiration =
    assessExpiration(
      credentials.expiresAt,

      now
    );

  const graph = (
    endpoint,
    params = {}
  ) =>
    requestInstagramGraph({
      endpoint,

      params,

      accessToken:
        credentials.accessToken,

      apiVersion:
        credentials.apiVersion,

      authMode:
        credentials.authMode,

      fetchImpl,
    });

  let detail;

  // ----------------------------------------
  // Publishing capability probe
  // ----------------------------------------

  if (purpose === "publishing") {
    const result =
      await graph(
        `${identity.userId}/content_publishing_limit`
      );

    if (!Array.isArray(result.data)) {
      throw new Error(
        "Unexpected publishing limit response."
      );
    }

    detail =
      "identity_verified;publishing_limit_accessible";

  } else {
    // --------------------------------------
    // Analytics capability probe
    // --------------------------------------

    const media =
      await graph(
        `${identity.userId}/media`,

        {
          fields: "id",

          limit: 1,
        }
      );

    if (!Array.isArray(media.data)) {
      throw new Error(
        "Unexpected Instagram media response."
      );
    }

    const sample =
      media.data[0];

    if (!sample) {
      return {
        status: "warning",

        identity:
          identity.username,

        detail:
          "identity_verified;no_media_for_insights_test",

        expiration,
      };
    }

    if (
      typeof sample.id !== "string" ||
      !/^\d+$/.test(sample.id)
    ) {
      throw new Error(
        "Invalid Instagram media identifier."
      );
    }

    const insights =
      await graph(
        `${sample.id}/insights`,

        {
          metric: "reach",
        }
      );

    if (!Array.isArray(insights.data)) {
      throw new Error(
        "Unexpected Instagram Insights response."
      );
    }

    detail =
      insights.data.length > 0
        ? "identity_verified;insights_accessible"
        : "identity_verified;insights_empty";

    if (insights.data.length === 0) {
      return {
        status: "warning",

        identity:
          identity.username,

        detail,

        expiration,
      };
    }
  }

  return {
    status:
      [
        "expired",
        "expiring_soon",
        "invalid_date",
      ].includes(expiration)
        ? "warning"
        : "healthy",

    identity:
      identity.username,

    detail,

    expiration,
  };
}

// ==================================================
// SINGLE CREDENTIAL CHECK
// ==================================================

async function checkOne({
  account,

  platform,

  purpose,

  config,

  env,

  fetchImpl,

  optional = false,
}) {
  const base = {
    account,

    platform,

    purpose,
  };

  let credentials;

  try {
    credentials =
      platform === "instagram"
        ? getInstagramCredentials(
            account,

            {
              purpose,
              env,
            }
          )
        : getMappedCredentials({
            account,
            platform,
            purpose,
            config,
            env,
          });

  } catch {
    return {
      ...base,

      status:
        optional
          ? "skipped"
          : "failed",

      detail:
        "credential_not_configured",
    };
  }

  try {
    let result;

    const context = {
      credentials,

      config,

      purpose,

      fetchImpl,
    };

    switch (platform) {
      case "threads":
        result =
          await checkThreads(context);
        break;

      case "bluesky":
        result =
          await checkBluesky(context);
        break;

      case "mastodon":
        result =
          await checkMastodon(context);
        break;

      case "instagram":
        result =
          await checkInstagram(context);
        break;

      default:
        throw new Error(
          "Unsupported health check."
        );
    }

    return {
      ...base,

      ...result,
    };

  } catch (error) {
    return {
      ...base,

      status: "failed",

      detail:
        classifyCredentialError(error),

      httpStatus:
        Number.isSafeInteger(error?.status)
          ? error.status
          : null,

      apiCode:
        Number.isSafeInteger(error?.apiCode)
          ? error.apiCode
          : null,
    };
  }
}

// ==================================================
// COMPLETE HEALTH CHECK
// ==================================================

export async function runCredentialChecks({
  config = loadConfig(),

  options = {},

  env = process.env,

  fetchImpl = globalThis.fetch,
} = {}) {
  const selectedAccount =
    options.account ??
    "garretts_dev_desk";

  const selectedPlatform =
    options.platform ?? "all";

  const selectedPurpose =
    options.purpose ?? "all";

  const accounts =
    selectedAccount === "all"
      ? ACCOUNTS
      : [selectedAccount];

  const platforms =
    selectedPlatform === "all"
      ? PLATFORMS
      : [selectedPlatform];

  const purposes =
    selectedPurpose === "all"
      ? ["publishing", "analytics"]
      : [selectedPurpose];

  const results = [];

  for (const account of accounts) {
    for (const platform of platforms) {
      for (const purpose of purposes) {
        if (
          platform === "bluesky" &&
          purpose === "analytics"
        ) {
          results.push({
            account,

            platform,

            purpose,

            status: "not_required",

            detail:
              "public_analytics_api",
          });

          continue;
        }

        const optional =
          selectedPlatform === "all" &&
          (
            platform === "instagram" ||
            purpose === "analytics" ||
            account === "edge_studio"
          );

        results.push(
          await checkOne({
            account,
            platform,
            purpose,
            config,
            env,
            fetchImpl,
            optional,
          })
        );
      }
    }
  }

  return results;
}

// ==================================================
// CLI EXECUTION
// ==================================================

async function main() {
  const options =
    parseHealthArguments(
      process.argv.slice(2)
    );

  console.log("");
  console.log(
    "Social Scheduler Credential Health"
  );

  console.log(
    "No content will be published."
  );

  const results =
    await runCredentialChecks({
      options,
    });

  console.table(
    results.map(
      (result) => ({
        account:
          result.account,

        platform:
          result.platform,

        purpose:
          result.purpose,

        status:
          result.status,

        identity:
          result.identity ?? "",

        expiration:
          result.expiration ?? "",

        detail:
          result.detail,

        httpStatus:
          result.httpStatus ?? "",

        apiCode:
          result.apiCode ?? "",
      })
    )
  );

  const failed =
    results.filter(
      (result) =>
        result.status === "failed"
    ).length;

  const warnings =
    results.filter(
      (result) =>
        result.status === "warning"
    ).length;

  console.log(
    `Failed checks: ${failed}`
  );

  console.log(
    `Warnings: ${warnings}`
  );

  if (failed > 0) {
    process.exitCode = 1;
  }
}

const isDirectExecution =
  process.argv[1] &&
  import.meta.url ===
    pathToFileURL(
      path.resolve(process.argv[1])
    ).href;

if (isDirectExecution) {
  main().catch(() => {
    console.error(
      "Credential health check could not complete."
    );

    process.exitCode = 1;
  });
}
