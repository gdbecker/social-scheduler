# Git tags and GitHub releases

## Release preparation
Run tests, live analytics verification, credential checks, queue audit, privacy checks. Update README/CHANGELOG/docs and package versions if needed. For next version (example only):
```bash
npm version 1.3.0 --no-git-tag-version
```
Updates package and lock without automatic tag/commit; do not rerun for current v1.2.0 if already correct. Review staging, commit and push. Record intended release SHA rather than relying on moving main.

## Create retroactive annotated tag
Actual v1.2.0 release SHA supplied by Garrett: `374175c8c01023c023cfa3a7e04269aa15efb9af`.
```bash
git fetch origin
git show --no-patch 374175c8c01023c023cfa3a7e04269aa15efb9af
git tag -l v1.2.0
git ls-remote --tags origin refs/tags/v1.2.0
```
Only if tag absent and commit correct:
```bash
git tag -a v1.2.0 374175c8c01023c023cfa3a7e04269aa15efb9af \
  -m "Social Scheduler v1.2.0 - Instagram and Production Monitoring"
git rev-parse 'v1.2.0^{commit}'
git show --no-patch v1.2.0
git push origin v1.2.0
```
For future release, capture `RELEASE_COMMIT="$(git rev-parse HEAD)"` after final commit; tag that SHA after CI. Annotated tags contain message and metadata; lightweight tags are just references. Prefer annotated tags. Tags are separate from branch pushes. Pushing main does not automatically push tags.

## Inspect tags and CI
```bash
git tag --list
git tag --sort=-version:refname
git ls-remote --tags origin
gh run list --workflow tests.yml --commit 374175c8c01023c023cfa3a7e04269aa15efb9af --limit 5
```
## GitHub release
```bash
gh release create v1.2.0 --verify-tag \
  --title "Social Scheduler v1.2.0 - Instagram and Production Monitoring" \
  --notes-file V1.2.0-RELEASE-NOTES.md
gh release view v1.2.0 --web
gh release list
```
Notes file must exist; otherwise use GitHub UI or write notes file. `--verify-tag` requires existing remote tag. `gh release edit v1.2.0 --notes-file V1.2.0-RELEASE-NOTES.md` updates notes without changing commit. For draft release use `--draft` on create and publish later.

## Wrong tag (exception only)
If tag exists but points to wrong commit, first inspect local and remote tag and GitHub release. For a public release prefer a new patch version (v1.2.1) instead of rewriting history. For an unpublished or explicitly coordinated correction only:
```bash
git tag -d v1.2.0
git push origin --delete refs/tags/v1.2.0
```
These delete tag references, not branch commits; remote deletion impacts users and may affect release metadata. Do not run for an already correct tag. If a GitHub release exists, review it separately before removing/recreating tag. Then recreate annotated tag at correct SHA and push. Never use force-push tags as default. If tag was deleted on GitHub but remains local, remove stale local tag only after verifying. Avoid deleting releases unnecessarily.
