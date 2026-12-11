# Social Scheduler — Account Setup

## Overview

Social Scheduler supports multiple publishing accounts through
centralized account configuration and environment-based credentials.

Each account can independently enable or disable Threads, Bluesky,
and Mastodon.

The original project configuration includes Garrett's Dev Desk
and Edge Studio.

## 1. Configure an Account

Account definitions are stored in:

`config/accounts.json`

Each account specifies its enabled state, display name, platform
availability, and corresponding environment variable names.

Adding an account requires:

1. Creating the relevant social media accounts.
2. Obtaining platform API credentials.
3. Adding or updating the account configuration.
4. Defining the environment variable mappings.
5. Configuring local or GitHub-hosted credentials.
6. Performing controlled integration tests.

Never place credential values directly inside the configuration file.

## 2. Environment Variables

### Threads

| Variable | Purpose |
| --- | --- |
| THREADS_GARRETTS_DEV_DESK_USER_ID | GDD numeric user ID |
| THREADS_GARRETTS_DEV_DESK_ACCESS_TOKEN | GDD long-lived token |
| THREADS_EDGE_STUDIO_USER_ID | Edge numeric user ID |
| THREADS_EDGE_STUDIO_ACCESS_TOKEN | Edge long-lived token |

### Bluesky

| Variable | Purpose |
| --- | --- |
| BLUESKY_GDD_IDENTIFIER | GDD handle or identifier |
| BLUESKY_GDD_APP_PASSWORD | GDD application password |
| BLUESKY_EDGE_IDENTIFIER | Edge handle or identifier |
| BLUESKY_EDGE_APP_PASSWORD | Edge application password |

### Mastodon

| Variable | Purpose |
| --- | --- |
| MASTODON_GDD_INSTANCE_URL | GDD home server |
| MASTODON_GDD_ACCESS_TOKEN | GDD application token |
| MASTODON_EDGE_INSTANCE_URL | Edge home server |
| MASTODON_EDGE_ACCESS_TOKEN | Edge application token |

### Credential Maintenance

| Variable | Purpose |
| --- | --- |
| THREADS_SECRET_UPDATE_PAT | GitHub secret renewal PAT |

Only configured and enabled account-platform combinations need
corresponding credentials.

## 3. Local Development

Create a local environment file from the provided template:

```bash
cp -n .env.example .env
chmod 600 .env
```

Populate the necessary credential values.

Verify that Git ignores the actual environment file:

```bash
git check-ignore -v .env
git ls-files .env
```

The second command should return nothing.

Recommended local defaults:

```dotenv
DRY_RUN=true
REFRESH_THREADS_TOKENS=false
TARGET_PLATFORM=all
TARGET_ACCOUNT=all
TARGET_POST_ID=
ALLOW_LATE_POSTS=false
MAX_LATENESS_MINUTES=60
```

## 4. Threads Authentication

### Meta Application Setup

Create or use an existing Meta developer application with the
Threads API publishing capability.

The application and associated Threads accounts must have the
appropriate authorization and publishing permissions.

Typical required scopes:

- `threads_basic`
- `threads_content_publish`

Configure an OAuth redirect URI in the Meta application settings.

The redirect URI used during authorization and token exchange
must match the configured value.

See the official Threads API documentation for current application
setup, access requirements, and OAuth instructions.

### Obtain a Long-Lived Token

The local token utility supports:

- Authorization code exchange.
- Short-lived token exchange.
- Long-lived token generation.
- Account identity verification.

Command:

```bash
npm run tokens:get
```

Relevant local environment variables:

```dotenv
THREADS_APP_ID=
THREADS_APP_SECRET=
THREADS_REDIRECT_URI=
THREADS_AUTH_CODE=
THREADS_SHORT_LIVED_TOKEN=
```

Supply an authorization code or an existing short-lived token,
not both.

The utility is intended for an interactive local terminal.

It does not implement a complete state-validated OAuth authorization
client.

If the resulting token is displayed, handle it privately and
store it securely.

### Verify the Account

Confirm that the returned Threads user ID belongs to the intended
publishing account.

The user ID and access token must correspond to the same account.

### Token Maintenance

Threads long-lived access tokens require periodic renewal.

The production workflow requests renewal every Sunday at
6:17 AM Eastern Time.

Renewal requires an eligible, unexpired long-lived token.

The script:

1. Discovers enabled Threads account configurations.
2. Checks GitHub CLI access.
3. Verifies the existing token identity.
4. Requests renewal.
5. Verifies the renewed token identity.
6. Updates the corresponding GitHub Secret.

An expired or revoked token may require new authorization.

## 5. Bluesky Authentication

Bluesky uses application passwords rather than the primary account
password.

Sign into the intended Bluesky account and locate its application
password settings.

Create a dedicated application password for Social Scheduler.

Configure the corresponding identifier and application password
environment variables.

Example configuration using placeholders:

```dotenv
BLUESKY_GDD_IDENTIFIER=example.bsky.social
BLUESKY_GDD_APP_PASSWORD=
```

Repeat for other configured accounts.

Application passwords can be revoked independently of the primary
account password.

No periodic application-password renewal workflow is implemented.

## 6. Mastodon Authentication

Mastodon accounts belong to individual servers, also called instances.

Choose a server whose community standards permit your intended
publishing activity.

Create an account and verify it through the server's normal
registration process.

### Application Access Token

Many Mastodon installations expose application registration under
Preferences or Settings, usually in a Development section.

Create an application named Social Scheduler.

Request the permissions needed by the implementation:

- `read:accounts`
- `write:statuses`
- `write:media`

Additional read permissions may be needed for future reconciliation
features, but should not be granted unnecessarily.

Obtain the application access token.

Example configuration:

```dotenv
MASTODON_GDD_INSTANCE_URL=https://mastodon.social
MASTODON_GDD_ACCESS_TOKEN=
```

Use the actual server on which your account is registered.

Verify that the token corresponds to the intended account.

Server interfaces and authentication requirements may vary.
Use the server's supported OAuth flow if personal access tokens
are not directly available.

No automatic Mastodon token renewal workflow is implemented.

## 7. GitHub Repository Secrets

Navigate to:

Settings > Secrets and variables > Actions > Secrets

Create the repository secrets corresponding to the configured
account credentials.

The complete original configuration supports twelve publishing
credential secrets and one Threads renewal PAT.

Unused account-platform combinations should remain disabled.

GitHub Secrets are separate from ordinary repository variables.

## 8. GitHub Personal Access Token

Automatic Threads token renewal requires a GitHub credential
that can update Actions repository secrets.

Create a fine-grained PAT restricted to the scheduler repository.

Recommended permissions:

- Repository Secrets: Read and write.
- Repository Metadata: Read.
- No additional permissions unless required.

Store the PAT under:

`THREADS_SECRET_UPDATE_PAT`

The built-in GitHub Actions token is used separately for committing
publication history.

Track the PAT expiration date.

The Threads token maintenance workflow does not renew the GitHub PAT.

## 9. Operational Variables

Navigate to:

Settings > Secrets and variables > Actions > Variables

Configure:

| Variable | Initial Value |
| --- | --- |
| SOCIAL_PUBLISHING_ENABLED | false |
| SOCIAL_SCHEDULE_ENABLED | false |
| THREADS_TOKEN_REFRESH_ENABLED | false |

Enable live operations only after successful verification.

## 10. Credential Verification

Before enabling an account:

1. Confirm the account exists.
2. Confirm that the credential belongs to the intended account.
3. Verify required publishing permissions.
4. Perform a local dry run.
5. Perform a targeted live test.
6. Repeat the targeted test through GitHub Actions.
7. Verify publication history was saved.

A successful dry run does not verify authentication.

## 11. Credential Security

- Never commit access tokens or passwords.
- Never include credentials in queue entries.
- Do not expose tokens in screenshots or logs.
- Avoid unnecessary OAuth scopes.
- Use dedicated application credentials where practical.
- Revoke obsolete credentials after migration.
- Keep local environment files private.
- Rotate compromised credentials immediately.

The public repository may contain content, media, account identifiers,
and publication history.

Credentials must remain outside that public data.

## 12. Official References

- Threads API: https://developers.facebook.com/docs/threads/
- Bluesky documentation: https://docs.bsky.app/
- Mastodon documentation: https://docs.joinmastodon.org/
- GitHub documentation: https://docs.github.com/

## Local Analytics Credentials

Social Scheduler supports optional read-only analytics
collection.

Analytics credentials are independent of production
publishing credentials where supported.

### Threads

Required analytics scopes:

- threads_basic
- threads_manage_insights

Local environment variables:

- THREADS_GARRETTS_DEV_DESK_ANALYTICS_ACCESS_TOKEN
- THREADS_EDGE_STUDIO_ANALYTICS_ACCESS_TOKEN

Existing configured Threads user IDs are reused for
identity verification.

The automated production Threads renewal workflow does
not automatically renew dedicated local analytics tokens.

Refresh or reauthorize these credentials as needed.

### Bluesky

No additional credentials are required for public
analytics collection.

Existing publishing application passwords are not used
by the public analytics adapter.

### Mastodon

Recommended analytics scopes:

- read:accounts
- read:statuses

Local environment variables:

- MASTODON_GDD_ANALYTICS_ACCESS_TOKEN
- MASTODON_EDGE_ANALYTICS_ACCESS_TOKEN

The configured Mastodon instance URLs are reused.

Dedicated analytics tokens should not be granted write
permissions unnecessarily.

### Security

Analytics tokens remain in the ignored local .env file.

They are not required in GitHub Secrets or Cloudflare.

Verify token ownership and maintain credential expiration
records privately.

Do not revoke or replace working publishing credentials
when troubleshooting analytics access.
