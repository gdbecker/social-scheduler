
import {
  spawnSync,
} from "node:child_process";

import path from "node:path";

import {
  pathToFileURL,
} from "node:url";

import {
  loadConfig,
} from "../shared/config.mjs";

import {
  requestJson,
  createFormBody,
} from "../shared/http.mjs";

import {
  createLogger,
} from "../shared/logger.mjs";

import {
  verifyThreadsToken,
} from "./get_threads_token.mjs";

const GRAPH_HOST =
  "https://graph.threads.net";

// ==================================================
// REFRESH LONG-LIVED TOKEN
// ==================================================

export async function refreshThreadsToken({
  accessToken,
  fetchImpl = globalThis.fetch,
}) {
  if (
    typeof accessToken !== "string" ||
    !accessToken.trim()
  ) {
    throw new Error(
      "Missing Threads access token."
    );
  }

  const url = new URL(
    `${GRAPH_HOST}/refresh_access_token`
  );

  url.search =
    createFormBody({
      grant_type:
        "th_refresh_token",

      access_token:
        accessToken,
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
      "Threads returned no refreshed access token."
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
// DISCOVER CONFIGURED THREADS ACCOUNTS
// ==================================================

export function getRefreshTargets(config) {
  const targets = [];

  for (
    const [accountId, account]
    of Object.entries(
      config.accounts.accounts
    )
  ) {
    const threads =
      account.platforms.threads;

    if (
      !account.enabled ||
      !threads?.enabled
    ) {
      continue;
    }

    targets.push({
      accountId,

      userIdEnv:
        threads.user_id_env,

      secretName:
        threads.access_token_env,
    });
  }

  return targets;
}

// ==================================================
// GITHUB CLI SECRET UPDATER
// ==================================================

export function createGitHubSecretUpdater({
  repository,
  pat,
  spawnImpl = spawnSync,
  env = process.env,
}) {
  if (
    typeof repository !== "string" ||
    !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(
      repository
    )
  ) {
    throw new Error(
      "Invalid GITHUB_REPOSITORY."
    );
  }

  if (
    typeof pat !== "string" ||
    !pat.trim()
  ) {
    throw new Error(
      "Missing THREADS_SECRET_UPDATE_PAT."
    );
  }

  const ghEnv = {
    ...env,

    GH_TOKEN: pat,

    GH_PROMPT_DISABLED: "1",

    GH_HOST: "github.com",
  };

  function runGh(args, input) {
    const result = spawnImpl(
      "gh",
      args,
      {
        env: ghEnv,

        input,

        encoding: "utf8",

        stdio: [
          "pipe",
          "pipe",
          "pipe",
        ],

        timeout: 30_000,
      }
    );

    if (
      result.error ||
      result.status !== 0
    ) {
      // Never print raw CLI output.

      throw new Error(
        "GitHub CLI operation failed. Check repository access and Secrets permissions."
      );
    }

    return result.stdout;
  }

  return {
    preflight() {
      runGh(["--version"]);

      runGh([
        "secret",
        "list",
        "--repo",
        repository,
        "--app",
        "actions",
      ]);
    },

    setSecret(name, value) {
      if (
        typeof name !== "string" ||
        !/^[A-Z][A-Z0-9_]*$/.test(name)
      ) {
        throw new Error(
          "Invalid GitHub Secret name."
        );
      }

      if (
        typeof value !== "string" ||
        !value.trim()
      ) {
        throw new Error(
          "Cannot store an empty access token."
        );
      }

      // Send the secret via stdin.
      // Do not place it in command arguments.

      runGh(
        [
          "secret",
          "set",
          name,
          "--repo",
          repository,
          "--app",
          "actions",
        ],

        value
      );
    },
  };
}

// ==================================================
// REFRESH ALL ENABLED THREADS ACCOUNTS
// ==================================================

export async function refreshAllThreadsTokens({
  config,
  env = process.env,
  fetchImpl = globalThis.fetch,
  updater,
  logger,
}) {
  const targets =
    getRefreshTargets(config);

  const summary = {
    refreshed: 0,
    failed: 0,
  };

  if (!targets.length) {
    logger.info(
      "No enabled Threads accounts require renewal."
    );

    return summary;
  }

  // Check GitHub connectivity before requesting
  // refreshed tokens from Meta.

  await updater.preflight();

  for (const target of targets) {
    logger.info(
      `Refreshing Threads token for ${target.accountId}.`
    );

    try {
      const accessToken =
        env[target.secretName];

      const expectedUserId =
        env[target.userIdEnv];

      if (
        typeof accessToken !== "string" ||
        !accessToken.trim()
      ) {
        throw new Error(
          "Missing existing Threads token."
        );
      }

      if (
        typeof expectedUserId !== "string" ||
        !/^\d+$/.test(expectedUserId)
      ) {
        throw new Error(
          "Missing or invalid configured Threads user ID."
        );
      }

      // Verify the existing credential before
      // requesting a refresh.

      const existingIdentity =
        await verifyThreadsToken({
          accessToken,
          fetchImpl,
        });

      if (
        existingIdentity.userId !==
        expectedUserId
      ) {
        throw new Error(
          "Existing Threads token belongs to the wrong account."
        );
      }

      const refreshed =
        await refreshThreadsToken({
          accessToken,
          fetchImpl,
        });

      // Verify the refreshed token independently.

      const refreshedIdentity =
        await verifyThreadsToken({
          accessToken:
            refreshed.accessToken,

          fetchImpl,
        });

      if (
        refreshedIdentity.userId !==
        expectedUserId
      ) {
        throw new Error(
          "Refreshed Threads token belongs to the wrong account."
        );
      }

      await updater.setSecret(
        target.secretName,
        refreshed.accessToken
      );

      summary.refreshed += 1;

      logger.success(
        `Updated ${target.secretName}.`
      );

      if (
        refreshed.expiresIn !== null
      ) {
        const expiry = new Date(
          Date.now() +
          refreshed.expiresIn * 1000
        );

        logger.info(
          `Estimated expiry: ${expiry.toISOString()}`
        );
      }

    } catch (error) {
      summary.failed += 1;

      // Never print tokens or arbitrary raw
      // API response objects.

      logger.error(
        `Threads renewal failed for ${target.accountId}.`
      );

      logger.error(
        error instanceof Error
          ? error.message
          : "Unknown token renewal failure."
      );
    }
  }

  logger.summary(summary);

  return summary;
}

// ==================================================
// COMMAND-LINE ENTRY POINT
// ==================================================

async function main() {
  const config = loadConfig();

  const logger = createLogger({
    timezone:
      config.scheduler.scheduler.timezone,
  });

  // Require an explicit live renewal opt-in.
  // DRY_RUN from the publishing engine does
  // not govern token maintenance.

  if (
    process.env.REFRESH_THREADS_TOKENS !== "true"
  ) {
    logger.warn(
      "Token renewal not enabled. No credentials were changed."
    );

    return;
  }

  const updater =
    createGitHubSecretUpdater({
      repository:
        process.env.GITHUB_REPOSITORY,

      pat:
        process.env.THREADS_SECRET_UPDATE_PAT,
    });

  logger.section(
    "Threads Token Maintenance"
  );

  logger.runtime();

  const summary =
    await refreshAllThreadsTokens({
      config,
      updater,
      logger,
    });

  if (summary.failed > 0) {
    process.exitCode = 1;
  }
}

const executedDirectly =
  Boolean(process.argv[1]) &&
  import.meta.url ===
    pathToFileURL(
      path.resolve(process.argv[1])
    ).href;

if (executedDirectly) {
  main().catch(() => {
    console.error(
      "Threads token maintenance initialization failed."
    );

    process.exitCode = 1;
  });
}
