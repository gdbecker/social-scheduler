# Credential Maintenance and Production Health

## Overview

Social Scheduler supports independent local and production
credential health verification.

Health checks do not publish social media content, modify
publication history, or automatically replace credentials.

## Local Credential Checks

Check all locally configured GDD credentials:

    npm run credentials:check

Check a specific platform:

    npm run credentials:check -- --platform=instagram

Check publishing credentials only:

    npm run credentials:check -- --purpose=publishing

Check analytics credentials only:

    npm run credentials:check -- --purpose=analytics

Local checks use the local environment configuration.

They do not verify the encrypted values stored in GitHub
Secrets.

## Production Credential Checks

Run production-style verification locally:

    npm run credentials:production

Run against actual GitHub production credentials:

    gh workflow run credential-health.yml --ref main

Production verification discovers enabled publishing
accounts and platforms from the scheduler configuration.

Missing credentials for enabled production targets are
reported as failures.

Production verification does not require analytics tokens.

## Automatic Monitoring

The credential-health.yml workflow runs daily at 12:37 UTC.

Automatic monitoring is controlled by:

    SOCIAL_CREDENTIAL_HEALTH_ENABLED

Manual execution remains available when the scheduled
monitoring variable is disabled.

The workflow uses read-only repository permissions.

GitHub Actions job summaries retain sanitized verification
results and operator-maintained expiration metadata.

Warnings and failures produce a nonzero process exit code.

## Notification Testing

Run an intentional workflow failure:

    gh workflow run credential-health.yml --ref main -f simulate_failure=true

The simulation does not access social media credentials or
make social media API requests.

Configure GitHub Actions notifications separately.

## Health Statuses

healthy:

The requested credential verification or expiration
metadata check passed.

warning:

A credential or expiration record requires attention.

failed:

Authentication, configuration, verification, or expiration
metadata indicates an actionable issue.

informational:

Additional context that does not independently indicate
a credential failure.

Successful authentication does not guarantee that all
platform publishing permissions are available.

## Threads

Production publishing tokens are stored in GitHub Secrets.

The existing weekly token renewal workflow remains
responsible for maintaining eligible long-lived tokens.

Password changes, authorization revocation, and other
security events can invalidate existing access tokens.

Invalidated credentials may require manual authorization.

Generate a replacement token using:

    npm run tokens:get

Update the relevant GitHub publishing secret.

Update the local publishing credential separately.

Analytics credentials may require independent replacement.

## Bluesky

Publishing uses account-specific app passwords.

If authentication fails, verify the configured identifier
and generate a replacement app password if necessary.

Update the appropriate GitHub Secret and local environment
variable.

Public Bluesky analytics does not require an app password.

## Mastodon

Publishing uses account-specific access tokens and
configured instance URLs.

Verify instance availability, token validity, and required
application permissions.

Replace revoked or expired tokens as necessary.

Local analytics credentials remain independent.

## Instagram

Instagram uses Unified Login system-user credentials.

Verify token identity, validity, assigned Instagram assets,
granted permissions, and expiration using Meta's developer
tools.

Do not use legacy Instagram Login refresh endpoints for
Unified Login system-user tokens.

Validate a replacement dashboard-generated token:

    npm run tokens:instagram:get -- --purpose=combined --mode=existing-token

Check local publishing and analytics access:

    npm run credentials:check -- --platform=instagram

Replace the production GitHub Secret only after verifying
the intended account and permissions.

## Expiration Metadata

The following variables contain credential expiration
metadata, not credential values:

- GITHUB_DISPATCH_PAT_EXPIRES_AT
- THREADS_SECRET_UPDATE_PAT_EXPIRES_AT
- INSTAGRAM_GDD_TOKEN_EXPIRES_AT
- INSTAGRAM_EDGE_TOKEN_EXPIRES_AT

Use ISO 8601 timestamps for fixed expiration dates.

Use never only when no fixed expiration has been
independently verified.

Update expiration metadata whenever a credential is replaced.

Expiration records do not independently establish that
a credential remains valid.

Recorded expiration within seven days produces a warning.

A recorded expiration that has passed produces a failure.

Missing required Instagram expiration metadata produces
a warning.

Missing optional infrastructure expiration metadata is
reported as informational.

## Cloudflare Dispatch PAT

The GitHub dispatch credential is stored in Cloudflare
Worker Secrets.

Successful workflow dispatches provide operational
evidence that the credential is functioning.

The production health workflow monitors its recorded
expiration but does not retrieve the actual Worker Secret.

Replace the credential before its expiration date.

## Threads Secret Update PAT

The secret update credential is stored in GitHub Secrets.

Successful weekly Threads token renewal provides
operational evidence of the credential's functionality.

The health workflow does not modify GitHub Secrets to
verify this credential.

## Recovery Procedure

1. Review the failed credential or expiration check.
2. Distinguish authentication failures from transient
   service, permission, and configuration errors.
3. Pause affected publishing operations if appropriate.
4. Regenerate credentials only when necessary.
5. Verify replacement credentials locally.
6. Update production secrets.
7. Update expiration metadata.
8. Run the production credential health workflow.
9. Reconcile any failed or uncertain publication history.
10. Resume affected publishing operations.

Never blindly requeue an uncertain publication.

## Security

Do not commit environment files or credential values.

Production health reports must not contain access tokens,
session tokens, application passwords, or raw API responses.

The GitHub repository and its workflow logs are public.

Credential health monitoring does not grant repository
write permissions or execute publishing operations.

## Current Limitations

Health checks are periodic rather than continuous.

Credentials can become invalid between successful checks.

Some platforms only support identity verification without
attempting actual publishing.

Infrastructure expiration metadata is manually maintained.

GitHub notification delivery depends on account settings,
workflow actors, and platform availability.

No automatic publishing suspension or credential
replacement is performed.

## Testing

    npm run test:credentials
    npm run test:production-credentials
    npm test
