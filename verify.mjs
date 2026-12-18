import { mkdirSync, writeFileSync, readFileSync, copyFileSync, mkdtempSync } from "node:fs";
import { join, basename, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { execFileSync, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import assert from "node:assert/strict";
import { sources, documentFor, parsePolicy, queriesFor } from "./terms.mjs";
import { checkGrid, checkClaims } from "./evidence.mjs";

const root = dirname(fileURLToPath(import.meta.url));
const tmp = join(root, ".local");
mkdirSync(tmp, { recursive: true });
const home = mkdtempSync(join(tmp, "check-"));
const read = (p) => readFileSync(p, "utf8");
const load = (p) => JSON.parse(read(p));
const save = (p, x) => writeFileSync(p, JSON.stringify(x, null, 2) + "\n");
const env = { HOME: home, USERPROFILE: home, GROK_HOME: home, PATH: process.env.PATH };
for (const k of ["SystemRoot", "WINDIR", "TEMP", "TMP", "TMPDIR"])
  if (process.env[k]) env[k] = process.env[k];
const opts = { cwd: home, env, windowsHide: true };
const binary = (pkg) =>
  join(
    root,
    "node_modules",
    "@knolo",
    pkg,
    "bin",
    pkg === "cli" ? "knolo.mjs" : "knolo-" + pkg + ".mjs",
  );
const run = (p, ...args) =>
  execFileSync(process.execPath, [binary(p), ...args], {
    ...opts,
    timeout: 25000,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
const cli = (...args) => run("cli", ...args);
const src = join(home, "snippets"),
  out = join(home, "out"),
  cfg = join(home, "build.json");
const audit = join(home, "audit"),
  mcp = join(home, "receiver.json"),
  pack = join(home, "image", "skills.v5");
for (const dir of [src, audit, dirname(pack)]) mkdirSync(dir);
for (const s of sources) {
  mkdirSync(join(src, s.id));
  writeFileSync(join(src, s.id, "SKILL.md"), documentFor(s));
}
save(cfg, {
  output: out,
  grokHome: home,
  agents: ["box"],
  agentId: "reader",
  scopes: {
    skills: { roots: [src] },
    files: { roots: [] },
    memory: { roots: [] },
    transcripts: { roots: [] },
  },
});
run("box", "build", "--config", cfg);
run("box", "export", "--config", cfg, "--out", dirname(pack), "--license", "Apache-2.0");
const pins = load(join(out, "pins.json")).scopes.skills;
assert.equal(createHash("sha256").update(readFileSync(pack)).digest("hex"), pins.sha256);
cli("verify", pack);
cli(
  "mount",
  "add",
  "sha256:" + pins.sha256,
  "--path",
  pack,
  "--policy",
  join(out, "policy.json"),
  "--config",
  mcp,
  "--id",
  "skills",
  "--agent",
  "reader",
  "--audit-dir",
  audit,
);
const proc = spawn(process.execPath, [binary("mcp"), "--config", mcp], {
  ...opts,
  stdio: ["pipe", "pipe", "inherit"],
});
const stream = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
let seq = 0;
const send = (o) => proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...o }) + "\n");
async function rpc(method, params) {
  const id = ++seq;
  send({ id, method, params });
  for (;;) {
    const { value, done } = await stream.next();
    if (done) throw Error("MCP closed early");
    const msg = JSON.parse(value);
    if (msg.id !== id) continue;
    if (msg.error || msg.result?.isError) throw Error(JSON.stringify(msg.error || msg.result));
    return msg.result;
  }
}
const timer = setTimeout(() => proc.kill(), 35000);
try {
  await rpc("initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "BoundaryTest", version: "1.0.0" },
  });
  send({ method: "notifications/initialized" });
  const facts = [],
    files = [],
    report = [];
  for (const s of sources) {
    for (const [lang, query] of queriesFor(s)) {
      const response = await rpc("tools/call", {
        name: "knolo_search",
        arguments: { query, limit: 2 },
      });
      const data = JSON.parse(response.content[0].text);
      assert.equal(data.hits.length, 1, query);
      const hit = data.hits[0];
      const fact = parsePolicy(hit.excerpt);
      assert.equal(fact.id, s.id);
      assert.equal(hit.stateRoot, pins.stateRoot);
      const receipt = join(home, s.id + "-" + lang + ".receipt.json");
      assert.match(hit.receiptId, /^qr_[a-f0-9]+$/);
      cli("receipt", "export", hit.receiptId, "--config", mcp, "--out", receipt);
      const verified = JSON.parse(cli("receipt", "verify", receipt, "--pack", pack));
      assert(verified.ok && verified.decision === "allow");
      const envelope = load(receipt).receipt;
      assert.equal(envelope.returned[0].objectId, hit.objectId);
      assert.equal(envelope.query, query);
      assert.equal(envelope.hitCount, 1);
      const citation = JSON.parse(cli("receipt", "cite", receipt, "--pack", pack));
      assert.equal(citation.pack.byteSha256, pins.sha256);
      assert.equal(citation.pack.stateRoot, pins.stateRoot);
      assert.equal(
        citation.bundleSha256,
        "sha256-" + createHash("sha256").update(readFileSync(receipt)).digest("hex"),
      );
      if (lang === "en") facts.push(fact);
      else assert.deepEqual(fact, facts.at(-1));
      report.push({ query, bundle: basename(receipt), source: s.id, verified, citation });
      files.push(receipt);
      console.log(query, verified.ok, citation.bundleSha256);
    }
  }
  const { counts, witness } = checkGrid(facts);
  const corrupt = join(home, "altered.json"),
    bundle = load(files[0]);
  bundle.pack.byteSha256 = "0".repeat(64);
  save(corrupt, bundle);
  for (const op of ["verify", "cite"])
    assert.throws(
      () => cli("receipt", op, corrupt, "--pack", pack),
      (e) => e.status > 0 && !e.signal,
    );
  const destination = join(root, "results");
  mkdirSync(destination, { recursive: true });

  const proof = {
    pin: { sha256: pins.sha256, stateRoot: pins.stateRoot },
    counts,
    witness,
    report,
  };
  assert.deepEqual(proof.pin, load(join(root, "snapshot", "validation.json")).pin);
  const bundles = new Map(files.map((path) => [basename(path), readFileSync(path)]));
  assert.deepEqual(checkClaims({ pack: readFileSync(pack), proof, bundles }), facts);
  save(join(home, "validation.json"), proof);
  for (const f of [pack, ...files, join(home, "validation.json")]) {
    const visible = readFileSync(f).toString("utf8");
    assert(!/Users[\\/]|@gmail|@hotmail|\.local[\\/]|[a-z]:\\\\|\/home\/|\/tmp\//i.test(visible));
    copyFileSync(f, join(destination, basename(f)));
  }
  console.log(counts, proof.pin);
} finally {
  clearTimeout(timer);
  proc.stdin.end();
  proc.kill();
}
