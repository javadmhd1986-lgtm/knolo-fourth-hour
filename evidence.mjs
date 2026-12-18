import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { mountKnowledgeImageV5 } from "@knolo/core";
import { assess, documentFor, parsePolicy, queriesFor, sources } from "./terms.mjs";

const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const snapshot = (name) => fileURLToPath(new URL("./snapshot/" + name, import.meta.url));
const cli = fileURLToPath(new URL("./node_modules/@knolo/cli/bin/knolo.mjs", import.meta.url));
const expected = sources.flatMap((source) =>
  queriesFor(source).map(([lang, query]) => ({
    source,
    query,
    bundle: source.id + "-" + lang + ".receipt.json",
  })),
);

export function readSnapshot() {
  return {
    pack: readFileSync(snapshot("skills.v5")),
    proof: JSON.parse(readFileSync(snapshot("validation.json"), "utf8")),
    bundles: new Map(expected.map(({ bundle }) => [bundle, readFileSync(snapshot(bundle))])),
  };
}

// An independent price table catches boundary, crew and equipment errors even
// when both documents happen to give the same wrong total.
export function checkGrid(policies) {
  const outcomes = [];
  for (let hours = 2; hours <= 8; hours++)
    for (let crew = 1; crew <= 6; crew++)
      for (const kit of [false, true]) {
        const row = { hours, crew, kit };
        const verdict = assess(policies, row);
        const rates = hours < 4 ? [3800, 3800] : hours === 4 ? [3800, 3200] : [3200, 3200];
        const options = ["counter", "calendar"].map((source, i) => {
          const unitFils = rates[i] + (kit ? 700 : 0);
          return { source, unitFils, visitFils: unitFils * crew * hours };
        });
        assert.deepEqual(verdict.options, options);
        assert.equal(verdict.status, hours === 4 ? "ASK" : "AGREE");
        if (hours === 4) {
          assert(!("visitFils" in verdict));
          assert.match(verdict.en, /\?$/);
          assert.match(verdict.ar, /؟$/);
        } else assert.equal(verdict.visitFils, options[0].visitFils);
        assert.deepEqual(assess([...policies].reverse(), row), {
          ...verdict,
          options: [...options].reverse(),
        });
        outcomes.push({ ...row, ...verdict });
      }
  const counts = {
    cases: outcomes.length,
    ask: outcomes.filter((x) => x.status === "ASK").length,
    agree: outcomes.filter((x) => x.status === "AGREE").length,
  };
  const witness = outcomes.find((c) => c.hours === 4 && c.crew === 2 && c.kit);
  return { counts, witness };
}

// Check the application-level claim separately from Knolo's CLI replay.
// Paths and expected queries come from the fixture, never from validation.json.
export function checkClaims({ pack, proof, bundles }) {
  const { pin, report } = proof;
  assert.equal(digest(pack), pin.sha256, "Unexpected pack digest");
  const image = mountKnowledgeImageV5(pack);
  assert.equal(image.stateRoot, pin.stateRoot);
  assert.equal(image.objects.length, 2);
  assert.equal(report.length, expected.length);
  const policies = new Map();
  for (const { source, query, bundle } of expected) {
    const entry = report.find((r) => r.bundle === bundle);
    assert(entry, "Missing " + bundle);
    const { verified, citation } = entry;
    const bytes = bundles.get(bundle);
    assert.equal(entry.source, source.id);
    assert.equal(entry.query, query);
    assert.equal(citation.bundleSha256, "sha256-" + digest(bytes));
    const { receipt: r } = JSON.parse(bytes);
    assert.equal(r.query, query);
    assert.equal(r.receiptId, verified.receiptId);
    for (const record of [r, verified, citation.pack]) {
      assert.equal(record.byteSha256, pin.sha256);
      assert.equal(record.stateRoot, pin.stateRoot);
    }
    assert.equal(verified.ok, true);
    assert.equal(verified.decision, "allow");
    assert.equal(r.authorization.decision, "allow");
    assert.equal(r.hitCount, 1);
    assert.equal(r.returned.length, 1);
    const [{ objectId, start, end }] = r.returned;
    assert.deepEqual(r.queryResult.hits, [{ objectId, kind: "chunk" }]);
    const chunk = image.objects.find((obj) => obj.id === objectId);
    assert(chunk && chunk.kind === "chunk", "Missing chunk for " + query);
    assert.equal(start, 0);
    assert.equal(end, chunk.bytes.length);
    const path = "snippets/" + source.id + "/SKILL.md";
    assert.equal(chunk.meta.path, path);
    assert.equal(chunk.meta.scope, "skills");
    const text = new TextDecoder("utf-8", { fatal: true }).decode(chunk.bytes);
    assert.equal(
      text,
      "source: " + path + "\nlocator: lines 1-11\n\n" + documentFor(source).trimEnd(),
    );
    const policy = parsePolicy(text);
    assert.equal(policy.id, source.id);
    if (policies.has(source.id)) assert.deepEqual(policies.get(source.id), { objectId, policy });
    policies.set(source.id, { objectId, policy });
  }
  const rules = Array.from(policies.values(), (v) => v.policy);
  const { counts, witness } = checkGrid(rules);
  assert.deepEqual(counts, proof.counts);
  assert.deepEqual(witness, proof.witness);
  return rules;
}

export function verifySnapshot() {
  const data = readSnapshot();
  const policies = checkClaims(data);
  for (const { bundle } of expected) {
    const entry = data.proof.report.find((r) => r.bundle === bundle);
    for (const [op, key] of [
      ["verify", "verified"],
      ["cite", "citation"],
    ]) {
      const output = execFileSync(
        process.execPath,
        [cli, "receipt", op, snapshot(bundle), "--pack", snapshot("skills.v5")],
        { encoding: "utf8", timeout: 15000, windowsHide: true },
      );
      assert.deepEqual(JSON.parse(output), entry[key]);
    }
  }
  return { policies, ...data.proof };
}
