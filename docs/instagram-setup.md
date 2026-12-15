# Instagram Integration — Authorization and Setup

## Overview

Social Scheduler supports an Instagram authentication
foundation for future content publishing and analytics.

The integration currently targets Instagram API with
Instagram Login and professional Instagram accounts.

Instagram is not yet enabled in the production
publishing engine.

## Account Requirements

- Instagram Business or Creator account.
- Meta developer application.
- Instagram API with Instagram Login.
- Authorized Instagram professional account.
- Registered OAuth redirect URI for OAuth mode.

A linked Facebook Page is not required for the
Instagram Login configuration.

## Permissions

Publishing:

- instagram_business_basic
- instagram_business_content_publish

Analytics:

- instagram_business_basic
- instagram_business_manage_insights

Combined authorization may be used for initial
capability verification.

Dedicated least-privilege credentials are preferred
for the completed integration.

## Local Configuration

Application variables:

- INSTAGRAM_APP_ID
- INSTAGRAM_APP_SECRET
- INSTAGRAM_REDIRECT_URI
- INSTAGRAM_API_VERSION

Garrett's Dev Desk publishing variables:

- INSTAGRAM_GDD_USER_ID
- INSTAGRAM_GDD_USERNAME
- INSTAGRAM_GDD_ACCESS_TOKEN
- INSTAGRAM_GDD_TOKEN_EXPIRES_AT

Garrett's Dev Desk analytics variables:

- INSTAGRAM_GDD_ANALYTICS_ACCESS_TOKEN
- INSTAGRAM_GDD_ANALYTICS_TOKEN_EXPIRES_AT

Equivalent INSTAGRAM_EDGE variables are reserved for
a future Edge Studio account.

Credentials must remain outside Git history.

## Instagram Unified Login

Graham Scheduler uses the Instagram API with Unified Login through Meta's Facebook Login for Business configuration.

The integration uses the Meta App ID, Meta App Secret, and Unified Login configuration ID rather than separate Instagram application credentials.

### Required permissions

- instagram_basic
- instagram_content_publish
- instagram_manage_insights

Additional advertising, messaging, and comment management permissions are not required for the intended scheduling and analytics functionality.

### Authentication

Generate an access token through the Meta developer application dashboard.

Verify the token type, expiration, granted permissions, and assigned business assets using Meta's Access Token Debugger.

Validate an existing token locally:

    npm run tokens:instagram:get -- --purpose=combined --mode=existing-token

Unified Login Graph API requests use graph.facebook.com.

Instagram account identity is established through the assigned Instagram accounts endpoint.

### Token maintenance

Unified Login can use system-user access tokens configured without a fixed expiration date.

The actual issued token's expiration must be verified independently.

Non-expiring tokens can still be revoked or lose access to assigned assets.

Legacy Instagram Login token exchange and refresh endpoints must not be used with Unified Login system-user tokens.

## Media and Content Foundation

The Instagram foundation supports offline preparation
and validation of single-image posts, image carousels,
and reels.

See docs/instagram-content.md for:

- Supported content formats.
- Caption and hashtag constraints.
- Media compatibility requirements.
- FFmpeg preparation commands.
- Offline preview instructions.
- Repository media storage considerations.

Successful authorization and offline content validation
do not establish successful live publication.

Instagram remains outside the production scheduler
platform registry until the publishing integration
has been completed.

### Capability verification

    npm run credentials:check -- --platform=instagram --purpose=publishing

    npm run credentials:check -- --platform=instagram --purpose=analytics

Successful preflight verification establishes API access but does not establish successful live media publication.

Instagram remains disabled in the production publishing engine until the publishing adapter has been implemented and tested.

## Credential Health Checks

Check Instagram publishing preflight:

    npm run credentials:check -- --platform=instagram --purpose=publishing

Check Instagram Insights access:

    npm run credentials:check -- --platform=instagram --purpose=analytics

Check all locally configured accounts and platforms:

    npm run credentials:check -- --account=all

Health checks do not publish content, modify the queue,
or automatically refresh tokens.

Bluesky publishing verification creates an authenticated
session but does not persist session credentials.

## Token Maintenance

Instagram supports long-lived tokens and token refresh.

Automatic production refresh will be implemented after
the publishing adapter has been verified.

The initial authorization utility displays expiration
information when supplied by the token exchange API.

Dashboard-generated token expiration may require separate
verification.

## Development Status

Step 15 establishes:

- OAuth authorization.
- Token exchange.
- Account identity verification.
- Token refresh foundation.
- Publishing capability preflight.
- Insights capability verification.
- Local credential health checks.
- Mocked API regression tests.

No Instagram publishing workflow is enabled yet.

## Testing

    npm run test:instagram-auth
    npm run test:credentials
    npm test
