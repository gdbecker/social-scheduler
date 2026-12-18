// Synchronize the publication-history commit created by the workflow.
// This utility never publishes content, changes a queue, rebases, or force-pushes.
import { spawnSync } from "node:child_process";

const SHA = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const remoteRef = "refs/heads/main";
const http1 = ["-c", "http.version=HTTP/1.1"];

export function runGit(args) {
  const result = spawnSync("git", args, {
    encoding: "utf8",
    timeout: 45_000,
    killSignal: "SIGKILL",
    maxBuffer: 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  // Do not emit raw Git output: it can contain credential-bearing URLs.
  return {
    ok: result.status === 0 && !result.error,
    stdout: result.stdout ?? "",
    detail: result.error?.code ?? result.signal ?? result.status ?? "unknown",
    status: result.status,
  };
}

function localSha(git, ref) {
  const result = git(["rev-parse", "--verify", ref]);
  const sha = result.stdout.trim();
  if (!result.ok || !SHA.test(sha)) {
    throw new Error(`Could not resolve local Git reference ${ref}.`);
  }
  return sha;
}

// Check the actual remote, never the potentially stale origin/main cache.
// If main advanced, fetch only main and prove the local commit is an ancestor.
// Shallow Actions checkouts need complete history for that proof.
function remoteState(git, commit, parent) {
  const remote = git([...http1, "ls-remote", "--exit-code", "origin", remoteRef]);
  const fields = remote.stdout.trim().split(/\s+/);
  if (!remote.ok || fields.length !== 2 || !SHA.test(fields[0]) ||
      fields[1] !== remoteRef) return "unknown";
  if (fields[0] === commit) return "confirmed";
  if (fields[0] === parent) return "unchanged";

  const shallow = git(["rev-parse", "--is-shallow-repository"]);
  const flag = shallow.stdout.trim();
  if (!shallow.ok || !["true", "false"].includes(flag)) return "unknown";
  const fetched = git([
    ...http1, "fetch", "--no-tags",
    ...(flag === "true" ? ["--unshallow"] : []),
    "origin", remoteRef,
  ]);
  if (!fetched.ok) return "unknown";

  const head = localSha(git, "FETCH_HEAD");
  const ancestry = git(["merge-base", "--is-ancestor", commit, head]);
  if (ancestry.ok) return "confirmed";
  if (ancestry.status !== 1) return "unknown";
  // An unexpected remote head must not be overwritten or merged automatically.
  return "changed";
}

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

export async function syncPublicationHistory({
  git = runGit,
  sleep = delay,
  log = console.log,
} = {}) {
  const commit = localSha(git, "HEAD");
  const parent = localSha(git, "HEAD^");
  log(`Synchronizing publication history commit ${commit}.`);

  // First push uses the normal Git transport. Subsequent pushes use HTTP/1.1.
  // A successful push is definitive. A failed push is ambiguous until checked.
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    if (attempt > 1) {
      await sleep(2_000 * 2 ** (attempt - 2));
    }

    // Also verify before every retry. If verification is unavailable, do not
    // push blindly. Try verification again within the same bounded budget.
    const before = remoteState(git, commit, parent);
    if (before === "confirmed") {
      log("Publication history already confirmed on remote main.");
      return { commit, outcome: "confirmed" };
    }
    if (before === "changed") {
      throw new Error("Remote main changed during publication. Recovery required; no force-push or rebase attempted.");
    }
    if (before !== "unchanged") {
      log(`Remote state could not be verified (attempt ${attempt}/3); not pushing.`);
      continue;
    }

    const push = git([
      ...(attempt === 1 ? [] : http1),
      "push", "origin", "HEAD:refs/heads/main",
    ]);
    if (push.ok) {
      log(`Publication history push accepted (attempt ${attempt}/3).`);
      return { commit, outcome: "pushed" };
    }

    log(`Git push failed (attempt ${attempt}/3; code ${push.detail}). Checking remote before retry.`);
    const after = remoteState(git, commit, parent);
    if (after === "confirmed") {
      log("Publication history confirmed remotely despite the push error.");
      return { commit, outcome: "confirmed" };
    }
    if (after === "changed") {
      throw new Error("Remote main changed during publication. Recovery required; no force-push or rebase attempted.");
    }
  }

  // Last verification, even if previous reads failed or the final push timed out.
  if (remoteState(git, commit, parent) === "confirmed") {
    log("Publication history confirmed on final remote verification.");
    return { commit, outcome: "confirmed" };
  }
  throw new Error("Publication history could not be confirmed after bounded retries. Pause publishing and reconcile the recovery artifact; do not rerun publishing.");
}

if (import.meta.main) {
  try {
    if (process.env.DRY_RUN !== "false") {
      throw new Error("Publication history synchronization requires DRY_RUN=false.");
    }
    await syncPublicationHistory();
  } catch (error) {
    // Messages generated above are deliberately free of credentials.
    console.error(`Publication history synchronization failed: ${error.message}`);
    process.exitCode = 1;
  }
}
