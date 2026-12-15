# Instagram Publishing

## Overview

Social Scheduler supports Instagram publishing through
Meta's Instagram API with Unified Login.

The integration reuses the existing publication engine,
Cloudflare scheduling infrastructure, account configuration,
media validation, and publication history.

## Supported Formats

- Single JPEG image.
- Image carousel containing 2–10 JPEG images.
- H.264 MP4 Reel.

Instagram publications use one caption and one publication
segment.

A carousel produces one published parent media ID.

## Authentication

Instagram publishing uses a Unified Login system-user
access token and assigned Instagram professional account.

Required Garrett's Dev Desk GitHub Secrets:

- INSTAGRAM_GDD_USER_ID
- INSTAGRAM_GDD_USERNAME
- INSTAGRAM_GDD_ACCESS_TOKEN

Application secrets and analytics credentials are not
required for ordinary publishing requests.

## Operational Controls

The global Instagram configuration must be enabled.

GitHub repository variables:

- INSTAGRAM_PUBLISHING_ENABLED
- INSTAGRAM_AUTOMATION_ENABLED

When publishing is enabled but automation is disabled,
only explicitly targeted manual Instagram workflows with
a content ID can publish.

When both variables are enabled, Instagram becomes
eligible during ordinary scheduled workflow executions.

Existing global scheduler controls remain applicable.

## Media Delivery

Media files are initially stored in the public GitHub
repository.

The adapter constructs public HTTPS media URLs pinned
to the workflow checkout commit.

The full MEDIA_COMMIT_SHA environment variable is required.

See docs/instagram-content.md for compatibility limits,
media preparation and offline validation.

## Publication Process

1. Validate the caption and media.
2. Verify Instagram account identity.
3. Resolve commit-pinned media URLs.
4. Create media containers.
5. Poll container processing status.
6. Persist pending publication evidence.
7. Recheck scheduling eligibility.
8. Publish the completed container.
9. Record the published media ID.

Carousel child containers are created in attachment order.

The carousel parent is the only container published
as the final social media publication.

## Failure Handling

Media container creation is separate from publication.

The adapter does not automatically retry failed
publication requests.

Ambiguous publication attempts must be reconciled before
any manual retry.

Container IDs are not interchangeable with published
media IDs.

Container polling and overall preparation time are bounded.

Pending publication evidence is persisted locally before
the publication request.

Remote persistence depends on successful workflow
completion and Git history updates.

## Testing

    npm run test:instagram
    npm run test:instagram-all
    npm test

Adapter tests use synthetic credentials and mocked API
responses.

Live verification should proceed in this order:

1. Single image.
2. Image carousel.
3. Reel.
4. Automatic scheduled publication.

## Credential Maintenance

Use the local credential health utility:

    npm run credentials:check -- --platform=instagram

Verify token expiration independently.

System-user tokens without a fixed expiration date can
still be revoked or lose access to their assigned assets.

Do not use legacy Instagram Login refresh endpoints with
Unified Login system-user access tokens.

## Analytics

Instagram publication identifiers are retained in the
universal publication history.

Dedicated Instagram Insights collection will be added
in the subsequent analytics milestone.
