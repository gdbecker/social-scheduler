# Git — daily source control

## Inspect before editing
```bash
git status -sb
git branch --show-current
git remote -v
git log -5 --oneline
git fetch origin
git pull --ff-only
```
Fast-forward only refuses divergence. Scheduler workflows may advance main with publication history. If local changes or divergence, do not force-push. Review both sides.

## Review and stage
```bash
git status --short
git diff
git diff --stat
git diff -- scripts/analytics/
git add -- scripts/analytics/metrics.mjs tests/analytics.test.mjs
git add -- docs/ README.md CHANGELOG.md
git diff --cached
git diff --cached --stat
git diff --cached --name-only
```
`git add -p` stages selected hunks interactively. `git add -A` stages all changes including deletions; only after reviewing everything. Prefer exact paths for queue/media or release changes. `git restore --staged -- PATH` unstages without discarding working changes. Avoid `git restore PATH` unless deliberately discarding edits. `git diff` excludes staged changes; `--cached` shows staged changes. Untracked files appear in status, not normal diff.

## Commit and push
```bash
git commit -m "Describe the change"
git status -sb
git log -1 --oneline
git push origin main
```
Check branch first. Capture SHA via `git rev-parse HEAD`. Push only intended commits. A commit does not include files added to staging after that commit.

## Forgot files in a commit
If already pushed, prefer a new commit:
```bash
git add -- PATH_TO_MISSING_FILE
git diff --cached --name-only
git commit -m "Include missing release files"
git push origin main
```
If not pushed and not tagged, `git commit --amend --no-edit` after staging can include missing files; changes commit SHA. Do not amend a published shared commit casually. Verify release tag target separately.

## Divergence and branches
```bash
git fetch origin
git log --oneline --left-right HEAD...origin/main
git diff HEAD..origin/main -- posts/
```
For clean working tree with local unpublished commits, `git rebase origin/main` can reconcile after review. Resolve conflicts carefully: preserve confirmed remote publication IDs and state; `git add -- PATH`, `git rebase --continue`; `git rebase --abort` returns to pre-rebase state. Never blindly choose one entire queue file. If unsure, create a backup branch before reconciling: `git branch backup/pre-reconcile`. Do not rebase public history or force-push main.

```bash
git switch -c feature/example-change
git push -u origin feature/example-change
git switch main
```
Optional branch workflow for development. Production workflow is main-only.

## Temporary work and privacy
```bash
git stash push -u -m "WIP before sync"
git stash list
git stash show --stat stash@{0}
git stash apply stash@{0}
```
Apply leaves stash intact; drop only after confirming recovery. Stashes may contain sensitive tracked/untracked content; don't stash actual credentials deliberately. Ignored files normally excluded unless using -a.

```bash
git check-ignore -v .env analytics/exports/ analytics/snapshots/
git ls-files -- .env 'analytics/**'
git status --ignored --short analytics/
```
If secret was committed, rotate/revoke immediately; ignoring or deleting file does not remove history. For accidentally tracked nonsecret generated files, `git rm --cached -- PATH` stops tracking but retains local file; review and commit. Never use broad destructive resets or force pushes as a routine fix.
