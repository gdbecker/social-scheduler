
import fs from "node:fs";
import path from "node:path";

import {
  pathToFileURL,
} from "node:url";

import {
  loadConfig,
  SUPPORTED_PLATFORMS,
} from "../shared/config.mjs";

import {
  runCredentialChecks,
  assessExpiration,
} from "./check_credentials.mjs";

// ==================================================
// REPORTING CONFIGURATION
// ==================================================

export const HEALTH_STATUSES =
  Object.freeze([
    "healthy",
    "warning",
    "failed",
    "informational",
  ]);

// ==================================================
// DISCOVER REQUIRED PRODUCTION TARGETS
// ==================================================

export function getProductionHealthTargets(
  config
) {
  const accountSettings =
    config.accounts.accounts;

  const platformSettings =
    config.scheduler.platforms;

  const targets = [];

  for (
    const [account, settings]
    of Object.entries(accountSettings)
  ) {
    if (settings.enabled !== true) {
      continue;
    }

    for (
      const platform
      of SUPPORTED_PLATFORMS
    ) {
      if (
        platformSettings[platform]
          ?.enabled !== true
      ) {
        continue;
      }

      if (
        settings.platforms?.[platform]
          ?.enabled !== true
      ) {
        continue;
      }

      targets.push({
        account,

        platform,

        purpose: "publishing",
      });
    }
  }

  return targets;
}

// ==================================================
// EXPIRATION METADATA
// ==================================================

const INSTAGRAM_EXPIRATION_VARIABLES =
  Object.freeze({
    garretts_dev_desk:
      "INSTAGRAM_GDD_TOKEN_EXPIRES_AT",

    edge_studio:
      "INSTAGRAM_EDGE_TOKEN_EXPIRES_AT",
  });

function normalizeExpirationMetadata(
  value
) {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    return null;
  }

  return value.trim();
}

export function evaluateCredentialExpiration({
  name,

  value,

  now = new Date(),

  required = true,
}) {
  const expiration =
    normalizeExpirationMetadata(value);

  const assessment =
    assessExpiration(
      expiration,
      now
    );

  switch (assessment) {
    case "no_fixed_expiration":
      return {
        name,

        status: "informational",

        expiration: "never",

        detail:
          "operator_verified_no_fixed_expiration",
      };

    case "valid":
      return {
        name,

        status: "healthy",

        expiration:
          new Date(expiration)
            .toISOString(),

        detail:
          "recorded_expiration_valid",
      };

    case "expiring_soon":
      return {
        name,

        status: "warning",

        expiration:
          new Date(expiration)
            .toISOString(),

        detail:
          "recorded_expiration_within_seven_days",
      };

    case "expired":
      return {
        name,

        status: "failed",

        expiration:
          new Date(expiration)
            .toISOString(),

        detail:
          "recorded_expiration_passed",
      };

    case "invalid_date":
      return {
        name,

        status: "warning",

        expiration: null,

        detail:
          "invalid_expiration_metadata",
      };

    default:
      return {
        name,

        status:
          required
            ? "warning"
            : "informational",

        expiration: null,

        detail:
          "expiration_not_recorded",
      };
  }
}

// ==================================================
// INFRASTRUCTURE EXPIRATION METADATA
// ==================================================

export function getInfrastructureExpirationChecks({
  env = process.env,

  now = new Date(),
} = {}) {
  const definitions = [
    {
      name:
        "github_dispatch_pat",

      variable:
        "GITHUB_DISPATCH_PAT_EXPIRES_AT",
    },

    {
      name:
        "threads_secret_update_pat",

      variable:
        "THREADS_SECRET_UPDATE_PAT_EXPIRES_AT",
    },
  ];

  return definitions.map(
    ({ name, variable }) =>
      evaluateCredentialExpiration({
        name,

        value:
          env[variable],

        now,

        // Missing metadata is visible
        // without blocking initial deployment.

        required: false,
      })
  );
}

// ==================================================
// SANITIZED RESULT NORMALIZATION
// ==================================================

const KNOWN_DETAILS =
  new Set([
    "identity_verified;scopes_not_tested",

    "session_authenticated",

    "account_authenticated;scopes_not_tested",

    "identity_verified;publishing_limit_accessible",

    "credential_not_configured",

    "account_identity_mismatch",

    "authentication_failed",

    "permission_denied",

    "rate_limited",

    "request_timeout",

    "network_error",

    "server_error",

    "verification_failed",
  ]);

function normalizeHealthResult(
  target,
  result
) {
  const validStatus =
    [
      "healthy",
      "warning",
      "failed",
    ].includes(result?.status);

  return {
    ...target,

    status:
      validStatus
        ? result.status
        : "failed",

    detail:
      KNOWN_DETAILS.has(result?.detail)
        ? result.detail
        : "unexpected_verification_result",

    httpStatus:
      Number.isSafeInteger(
        result?.httpStatus
      )
        ? result.httpStatus
        : null,

    apiCode:
      Number.isSafeInteger(
        result?.apiCode
      )
        ? result.apiCode
        : null,
  };
}

// ==================================================
// REPORT SUMMARY
// ==================================================

export function summarizeProductionHealth(
  checks
) {
  const counts = {
    healthy: 0,

    warning: 0,

    failed: 0,

    informational: 0,
  };

  for (const check of checks) {
    if (
      Object.hasOwn(
        counts,
        check.status
      )
    ) {
      counts[check.status] += 1;

    } else {
      counts.failed += 1;
    }
  }

  return {
    total: checks.length,

    ...counts,

    requiresAttention:
      counts.failed > 0 ||
      counts.warning > 0,
  };
}

// ==================================================
// COMPLETE PRODUCTION CHECK
// ==================================================

export async function runProductionHealth({
  config = loadConfig(),

  env = process.env,

  now = new Date(),

  fetchImpl = globalThis.fetch,

  checkRunner = runCredentialChecks,
} = {}) {
  const targets =
    getProductionHealthTargets(
      config
    );

  const checks = [];

  // --------------------------------------
  // Required publishing credentials
  // --------------------------------------

  for (const target of targets) {
    let normalized;

    try {
      const results =
        await checkRunner({
          config,

          env,

          fetchImpl,

          options: {
            account:
              target.account,

            platform:
              target.platform,

            purpose:
              "publishing",
          },
        });

      if (
        !Array.isArray(results) ||
        results.length !== 1
      ) {
        throw new Error(
          "Unexpected health result."
        );
      }

      const result = results[0];

      if (
        result.account !== target.account ||
        result.platform !== target.platform ||
        result.purpose !== "publishing"
      ) {
        throw new Error(
          "Credential target mismatch."
        );
      }

      normalized =
        normalizeHealthResult(
          target,
          result
        );

    } catch {
      normalized = {
        ...target,

        status: "failed",

        detail:
          "verification_failed",

        httpStatus: null,

        apiCode: null,
      };
    }

    checks.push(normalized);

    // ------------------------------------
    // Instagram expiration metadata
    // ------------------------------------

    if (target.platform === "instagram") {
      const variable =
        INSTAGRAM_EXPIRATION_VARIABLES[
          target.account
        ];

      const expiration =
        evaluateCredentialExpiration({
          name:
            "instagram_access_token",

          value:
            variable
              ? env[variable]
              : null,

          now,

          required: true,
        });

      checks.push({
        account:
          target.account,

        platform:
          "instagram",

        purpose:
          "expiration_metadata",

        ...expiration,
      });
    }
  }

  // --------------------------------------
  // GitHub PAT expiration metadata
  // --------------------------------------

  for (
    const expiration
    of getInfrastructureExpirationChecks({
      env,
      now,
    })
  ) {
    checks.push({
      account: "infrastructure",

      platform: "github",

      purpose:
        "expiration_metadata",

      ...expiration,
    });
  }

  // Avoid presenting an empty publishing
  // configuration as a successful check.

  if (targets.length === 0) {
    checks.push({
      account:
        "configuration",

      platform:
        "scheduler",

      purpose:
        "publishing",

      status:
        "failed",

      detail:
        "no_enabled_production_targets",
    });
  }

  return {
    checked_at:
      now.toISOString(),

    production_targets:
      targets.length,

    checks,

    summary:
      summarizeProductionHealth(
        checks
      ),
  };
}

// ==================================================
// GITHUB MARKDOWN SUMMARY
// ==================================================

function safeCell(value) {
  return String(value ?? "")
    .replace(/[|\r\n]/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

export function formatProductionHealthMarkdown(
  report
) {
  const { summary } = report;

  const lines = [
    "# Social Scheduler — Production Credential Health",

    "",

    `Checked: ${safeCell(report.checked_at)}`,

    "",

    `Publishing targets: ${report.production_targets}`,

    `Healthy checks: ${summary.healthy}`,

    `Warnings: ${summary.warning}`,

    `Failed checks: ${summary.failed}`,

    `Informational checks: ${summary.informational}`,

    "",

    "| Account | Platform | Purpose | Status | Detail | Expiration | HTTP | API code |",

    "|---|---|---|---|---|---|---|---|",
  ];

  for (const check of report.checks) {
    const cells = [
      check.account,

      check.platform,

      check.purpose,

      check.status,

      check.detail,

      check.expiration,

      check.httpStatus,

      check.apiCode,
    ].map(safeCell);

    lines.push(
      `| ${cells.join(" | ")} |`
    );
  }

  lines.push("");

  if (summary.requiresAttention) {
    lines.push(
      "**Action required:** Review failed or warning checks before the next publishing window."
    );

  } else {
    lines.push(
      "No actionable credential issues detected."
    );
  }

  lines.push(
    "",

    "Checks do not publish content or modify publication history.",

    "Expiration metadata is operator-maintained and is not an independent live token inspection.",

    "Authentication success does not guarantee every publishing permission is available.",

    ""
  );

  return lines.join("\n");
}

// ==================================================
// TERMINAL OUTPUT
// ==================================================

export function printProductionHealth(
  report,

  logger = console
) {
  logger.log("");

  logger.log(
    "Social Scheduler — Production Credential Health"
  );

  logger.log(
    "No content will be published."
  );

  logger.table(
    report.checks.map(
      (check) => ({
        account:
          check.account,

        platform:
          check.platform,

        purpose:
          check.purpose,

        status:
          check.status,

        detail:
          check.detail,

        expiration:
          check.expiration ?? "",

        httpStatus:
          check.httpStatus ?? "",

        apiCode:
          check.apiCode ?? "",
      })
    )
  );

  logger.log(
    `Publishing targets: ${report.production_targets}`
  );

  logger.log(
    `Healthy: ${report.summary.healthy}`
  );

  logger.log(
    `Warnings: ${report.summary.warning}`
  );

  logger.log(
    `Failed: ${report.summary.failed}`
  );

  logger.log(
    `Informational: ${report.summary.informational}`
  );
}

// ==================================================
// CLI EXECUTION
// ==================================================

async function main() {
  const report =
    await runProductionHealth();

  printProductionHealth(report);

  const summaryPath =
    process.env.GITHUB_STEP_SUMMARY;

  if (summaryPath) {
    fs.appendFileSync(
      summaryPath,

      formatProductionHealthMarkdown(
        report
      ),

      "utf8"
    );
  }

  // Warnings are actionable in production
  // so they also generate workflow failures.

  if (report.summary.requiresAttention) {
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
      "Production credential health check could not complete."
    );

    process.exitCode = 1;
  });
}
