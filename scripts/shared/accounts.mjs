
import {
  SUPPORTED_PLATFORMS,
} from "./config.mjs";

// ==================================================
// ACCOUNT RESOLUTION
// ==================================================

export function resolveAccount(
  accountName,
  config
) {
  const requested =
    accountName ??
    config.scheduler.scheduler.default_account;

  if (
    typeof requested !== "string" ||
    !requested.trim()
  ) {
    throw new Error(
      "Invalid account identifier."
    );
  }

  const aliases = config.accounts.aliases;
  const accounts = config.accounts.accounts;

  const canonical = Object.hasOwn(
    aliases,
    requested
  )
    ? aliases[requested]
    : requested;

  if (!Object.hasOwn(accounts, canonical)) {
    throw new Error(
      `Unknown account: ${requested}`
    );
  }

  return {
    id: canonical,
    settings: accounts[canonical],
  };
}

// ==================================================
// PLATFORM VALIDATION
// ==================================================

export function validatePlatform(platform) {
  if (!SUPPORTED_PLATFORMS.includes(platform)) {
    throw new Error(
      `Unsupported platform: ${platform}`
    );
  }

  return platform;
}

export function getAccountPlatform(
  accountName,
  platform,
  config
) {
  validatePlatform(platform);

  const account = resolveAccount(
    accountName,
    config
  );

  const settings =
    account.settings.platforms[platform];

  if (!settings) {
    throw new Error(
      `Platform ${platform} is not configured for ${account.id}.`
    );
  }

  return {
    accountId: account.id,
    displayName: account.settings.display_name,
    settings,
  };
}

// ==================================================
// PUBLICATION ENABLEMENT
// ==================================================

export function isPlatformEnabled(
  accountName,
  platform,
  config
) {
  validatePlatform(platform);

  const account = resolveAccount(
    accountName,
    config
  );

  const globalSettings =
    config.scheduler.platforms[platform];

  const accountSettings =
    account.settings.platforms[platform];

  if (!globalSettings?.enabled) {
    return {
      enabled: false,
      reason: "Platform is globally disabled.",
    };
  }

  if (!account.settings.enabled) {
    return {
      enabled: false,
      reason: "Account is disabled.",
    };
  }

  if (!accountSettings?.enabled) {
    return {
      enabled: false,
      reason: "Platform is disabled for this account.",
    };
  }

  return {
    enabled: true,
    reason: null,
  };
}

// ==================================================
// CREDENTIAL RESOLUTION
// ==================================================

export function getRequiredEnvNames(
  accountName,
  platform,
  config
) {
  const accountPlatform = getAccountPlatform(
    accountName,
    platform,
    config
  );

  return Object.entries(
    accountPlatform.settings
  )
    .filter(([key]) => key.endsWith("_env"))
    .map(([, value]) => value);
}

export function getCredentials(
  accountName,
  platform,
  config,
  env = process.env
) {
  const accountPlatform = getAccountPlatform(
    accountName,
    platform,
    config
  );

  const credentials = {};

  for (
    const [key, envName]
    of Object.entries(accountPlatform.settings)
  ) {
    if (!key.endsWith("_env")) {
      continue;
    }

    const value = env[envName];

    if (
      typeof value !== "string" ||
      !value.trim()
    ) {
      throw new Error(
        `Missing required environment variable: ${envName}`
      );
    }

    const credentialName = key.slice(0, -4);

    credentials[credentialName] = value.trim();
  }

  return credentials;
}
