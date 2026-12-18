import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { syncPublicationHistory } from "../scripts/utilities/sync_publication_history.mjs";

const commit = "a".repeat(40);
const parent = "b".repeat(40);
const newer = "c".repeat(40);
const ok = (stdout = "") => ({ ok: true, stdout, status: 0 });
const fail = (status = 1) => ({ ok: false, stdout: "", status, detail: status });
const ref = (sha) => ok(`${sha}\trefs/heads/main\n`);

function fixture({ states = [], pushes = [], ancestor = false, fetchFails = false } = {}) {
  const calls = [];
  const waits = [];
  const remaining = [...states];
  const outcomes = [...pushes];
  const git = (args) => {
    calls.push(args);
    const verb = args[0] === "-c" ? args[2] : args[0];
    if (verb === "rev-parse") {
      if (args.includes("--is-shallow-repository")) return ok("true\n");
      return ok(({ HEAD: commit, "HEAD^": parent, FETCH_HEAD: newer })[args.at(-1)] + "\n");
    }
    if (verb === "ls-remote") return remaining.shift() ?? fail();
    if (verb === "push") return outcomes.shift() ?? fail();
    if (verb === "fetch") return fetchFails ? fail() : ok();
    if (verb === "merge-base") return ancestor ? ok() : fail(1);
    throw new Error(`Unexpected Git command: ${verb}`);
  };
  const go = () => syncPublicationHistory({
    git, sleep: async (ms) => waits.push(ms), log() {},
  });
  return { go, calls, waits, pushes: () => calls.filter((args) => args.includes("push")) };
}

test("normal publication history push succeeds once", async () => {
  const x = fixture({ states: [ref(parent)], pushes: [ok()] });
  assert.deepEqual(await x.go(), { commit, outcome: "pushed" });
  assert.deepEqual(x.pushes(), [["push", "origin", "HEAD:refs/heads/main"]]);
});

test("accepted push with lost HTTP/2 response is recognized without retry", async () => {
  const x = fixture({ states: [ref(parent), ref(commit)], pushes: [fail(128)] });
  assert.equal((await x.go()).outcome, "confirmed");
  assert.equal(x.pushes().length, 1);
  assert.deepEqual(x.waits, []);
});

test("already persisted commit is not pushed again", async () => {
  const x = fixture({ states: [ref(commit)] });
  assert.equal((await x.go()).outcome, "confirmed");
  assert.equal(x.pushes().length, 0);
});

test("unchanged main allows a bounded HTTP/1.1 retry", async () => {
  const x = fixture({ states: [ref(parent), ref(parent), ref(parent)], pushes: [fail(128), ok()] });
  assert.equal((await x.go()).outcome, "pushed");
  assert.deepEqual(x.pushes()[1], ["-c", "http.version=HTTP/1.1", "push", "origin", "HEAD:refs/heads/main"]);
  assert.deepEqual(x.waits, [2000]);
});

test("persistent push failures exhaust three attempts without force", async () => {
  const x = fixture({ states: Array(7).fill(ref(parent)), pushes: [fail(), fail(), fail()] });
  await assert.rejects(x.go(), /bounded retries/);
  assert.equal(x.pushes().length, 3);
  assert.deepEqual(x.waits, [2000, 4000]);
  assert.ok(x.pushes().every((args) => !args.some((arg) => arg.includes("force") || arg.startsWith("+"))));
});

test("unverified remote never permits blind push", async () => {
  const x = fixture();
  await assert.rejects(x.go(), /could not be confirmed/);
  assert.equal(x.pushes().length, 0);
});

test("malformed remote result does not permit a push", async () => {
  const x = fixture({ states: Array(4).fill(ok("not-a-sha refs/heads/main")) });
  await assert.rejects(x.go(), /could not be confirmed/);
  assert.equal(x.pushes().length, 0);
});

test("unavailable post-failure verification can recover without duplicate push", async () => {
  const x = fixture({ states: [ref(parent), fail(), fail(), ref(commit)], pushes: [fail()] });
  assert.equal((await x.go()).outcome, "confirmed");
  assert.equal(x.pushes().length, 1);
});

test("unrelated newer main blocks all pushes", async () => {
  const x = fixture({ states: [ref(newer)] });
  await assert.rejects(x.go(), /Remote main changed/);
  assert.equal(x.pushes().length, 0);
  assert.ok(x.calls.some((args) => args.includes("--unshallow")));
});

test("main advancing after a failed push blocks retries", async () => {
  const x = fixture({ states: [ref(parent), ref(newer)], pushes: [fail()] });
  await assert.rejects(x.go(), /Remote main changed/);
  assert.equal(x.pushes().length, 1);
});

test("main containing the commit is confirmed even when it advanced", async () => {
  const x = fixture({ states: [ref(parent), ref(newer)], pushes: [fail()], ancestor: true });
  assert.equal((await x.go()).outcome, "confirmed");
  assert.equal(x.pushes().length, 1);
});

test("failed ancestry fetch cannot be treated as confirmed or safe to push", async () => {
  const x = fixture({ states: Array(4).fill(ref(newer)), fetchFails: true });
  await assert.rejects(x.go(), /could not be confirmed/);
  assert.equal(x.pushes().length, 0);
});

test("final remote verification can recover even when all earlier checks failed", async () => {
  const x = fixture({ states: [fail(), fail(), fail(), ref(commit)] });
  assert.equal((await x.go()).outcome, "confirmed");
  assert.equal(x.pushes().length, 0);
});

function localRepo(t) {
  const root = mkdtempSync(join(tmpdir(), "social-history-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const remote = join(root, "remote.git");
  const source = join(root, "source");
  const runner = join(root, "runner");
  mkdirSync(source);
  const env = {
    ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_TERMINAL_PROMPT: "0",
  };
  const cmd = (cwd, ...args) => execFileSync("git", args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const identity = (cwd) => {
    cmd(cwd, "config", "user.name", "Test Bot");
    cmd(cwd, "config", "user.email", "test@example.invalid");
  };
  cmd(root, "init", "--bare", "--initial-branch=main", remote);
  cmd(source, "init", "--initial-branch=main");
  identity(source);
  writeFileSync(join(source, "queue.json"), "queued\n");
  cmd(source, "add", ".");
  cmd(source, "commit", "-m", "base");
  cmd(source, "remote", "add", "origin", pathToFileURL(remote).href);
  cmd(source, "push", "origin", "main");
  cmd(root, "clone", "--depth=1", pathToFileURL(remote).href, runner);
  identity(runner);
  writeFileSync(join(runner, "queue.json"), "posted\n");
  cmd(runner, "add", ".");
  cmd(runner, "commit", "-m", "publication history");
  const git = (args) => {
    const r = spawnSync("git", args, { cwd: runner, env, encoding: "utf8" });
    return { ok: r.status === 0, stdout: r.stdout ?? "", status: r.status, detail: r.status };
  };
  return { root, runner, source, remote, cmd, git };
}

test("real shallow Git checkout: lost response after accepted push", async (t) => {
  const x = localRepo(t);
  let count = 0;
  const r = await syncPublicationHistory({
    git(args) {
      const result = x.git(args);
      if (!args.includes("push")) return result;
      assert.equal(result.ok, true);
      count += 1;
      return fail(128);
    }, sleep: async () => {}, log() {},
  });
  assert.equal(r.outcome, "confirmed");
  assert.equal(count, 1);
  assert.equal(x.cmd(x.remote, "rev-parse", "main"), r.commit);
});

test("real shallow Git checkout: advanced remote includes the history commit", async (t) => {
  const x = localRepo(t);
  x.cmd(x.runner, "push", "origin", "main");
  x.cmd(x.source, "pull", "--ff-only", "origin", "main");
  writeFileSync(join(x.source, "next.txt"), "unrelated newer content");
  x.cmd(x.source, "add", ".");
  x.cmd(x.source, "commit", "-m", "newer main");
  x.cmd(x.source, "push", "origin", "main");
  const head = x.cmd(x.remote, "rev-parse", "main");
  const r = await syncPublicationHistory({ git: x.git, sleep: async () => {}, log() {} });
  assert.equal(r.outcome, "confirmed");
  assert.equal(x.cmd(x.remote, "rev-parse", "main"), head);
  assert.notEqual(head, r.commit);
});

test("real shallow Git checkout: concurrent unrelated commit remains intact", async (t) => {
  const x = localRepo(t);
  writeFileSync(join(x.source, "next.txt"), "unrelated content");
  x.cmd(x.source, "add", ".");
  x.cmd(x.source, "commit", "-m", "concurrent main");
  x.cmd(x.source, "push", "origin", "main");
  const head = x.cmd(x.remote, "rev-parse", "main");
  await assert.rejects(syncPublicationHistory({ git: x.git, sleep: async () => {}, log() {} }), /Remote main changed/);
  assert.equal(x.cmd(x.remote, "rev-parse", "main"), head);
});

test("CLI refuses to synchronize during a dry run", () => {
  const script = new URL("../scripts/utilities/sync_publication_history.mjs", import.meta.url);
  const result = spawnSync(process.execPath, [fileURLToPath(script)], {
    env: { ...process.env, DRY_RUN: "true" }, encoding: "utf8",
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /requires DRY_RUN=false/);
});
