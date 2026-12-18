import { casesFor, grade } from "./benchmark.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { checkClaims, checkGrid, readSnapshot } from "./evidence.mjs";
import { assess, parsePolicy, documentFor, sources } from "./terms.mjs";

const rules = sources.map((s) => parsePolicy(documentFor(s)));
const visit = { hours: 4, crew: 2, kit: true };

test("two documents, four receipts, 84 outcomes, independent of retrieval order", () => {
  assert.deepEqual(checkClaims(readSnapshot()), rules);
  const { counts, witness } = checkGrid(rules);
  assert.deepEqual(counts, { cases: 84, ask: 12, agree: 72 });
  assert.deepEqual(
    witness.options.map((o) => o.visitFils),
    [36000, 31200],
  );
  assert(!("visitFils" in witness));
});

test("an agent needs two distinct policies, even outside the disputed hour", () => {
  for (const subset of [[], rules.slice(0, 1), [rules[1], rules[1]], null, [rules[0], {}]]) {
    assert.deepEqual(assess(subset, { ...visit, hours: 3 }), { status: "MISSING_EVIDENCE" });
  }
});
test("partial hours, wrong types and out-of-scope bookings cannot get quotes", () => {
  for (const bad of [
    { crew: 0 },
    { crew: 7 },
    { crew: 2.1 },
    { hours: "4" },
    { hours: 1 },
    { hours: 9 },
    { hours: 3.5 },
    { kit: "yes" },
  ]) {
    assert.deepEqual(assess(rules, { ...visit, ...bad }), { status: "OUT_OF_SCOPE" });
  }
});
test("reject an absent, duplicate or malformed policy row", () => {
  const doc = documentFor(sources[0]);
  for (const text of [
    "",
    doc + doc,
    doc.replace('"gt"', '"lt"'),
    doc.replace("3800", "-1"),
    doc.replace("700", "0.1"),
  ]) {
    assert.throws(() => parsePolicy(text));
  }
});
test("a different conflict must not lead to a misleading four-hour question", () => {
  const altered = [rules[0], { ...rules[1], kit: 1200 }];
  const result = assess(altered, { ...visit, hours: 3 });
  assert.equal(result.status, "ASK");
  assert.doesNotMatch(result.en, /four/);
  assert.doesNotMatch(result.ar, /أربع/);
  assert(!("visitFils" in result));
});

for (const [name, tamper] of Object.entries({
  "a changed image": (data) => {
    data.pack[50] ^= 1;
  },
  "a forged root": ({ proof }) => {
    proof.pin.stateRoot = "bogus";
  },
  "a changed total": ({ proof }) => {
    proof.witness.options[0].visitFils++;
  },
  "a changed count": ({ proof }) => {
    proof.counts.ask = 0;
  },
  "a duplicate receipt": ({ proof }) => {
    proof.report[1] = proof.report[0];
  },
  "a relabelled source": ({ proof }) => {
    proof.report[0].source = "calendar";
  },
  "a query mismatch": ({ proof }) => {
    proof.report[0].query = proof.report[1].query;
  },
  "denied access": ({ proof }) => {
    proof.report[0].verified.decision = "deny";
  },
  "swapped languages with updated checksums": ({ proof, bundles }) => {
    const [en, ar] = proof.report;
    const [enBytes, arBytes] = [bundles.get(en.bundle), bundles.get(ar.bundle)];
    bundles.set(en.bundle, arBytes);
    bundles.set(ar.bundle, enBytes);
    [en.citation, ar.citation] = [ar.citation, en.citation];
    [en.verified, ar.verified] = [ar.verified, en.verified];
  },
  "the wrong returned object despite a matching file digest": ({ proof, bundles }) => {
    const entry = proof.report[1];
    const data = JSON.parse(bundles.get(entry.bundle));
    const hit = JSON.parse(bundles.get(proof.report[3].bundle)).receipt.returned[0];
    data.receipt.returned = [hit];
    data.receipt.queryResult.hits[0].objectId = hit.objectId;
    const bytes = Buffer.from(JSON.stringify(data));
    bundles.set(entry.bundle, bytes);
    entry.citation.bundleSha256 = "sha256-" + createHash("sha256").update(bytes).digest("hex");
  },
})) {
  test("reject " + name, () => {
    const data = readSnapshot();
    tamper(data);
    assert.throws(() => checkClaims(data), assert.AssertionError);
  });
}
const { proof } = readSnapshot();
const fixture = casesFor({ policies: rules, report: proof.report });
const answers = fixture.cases.map((c) => c.answer);
test("grade actions, exact totals and citations from either language in any order", () => {
  const citations = proof.report
    .filter((r) => r.bundle.endsWith("-ar.receipt.json"))
    .map((r) => r.citation.bundleSha256);
  assert.deepEqual(grade(fixture, answers.map((a) => ({ ...a, citations })).reverse()), {
    passed: 84,
    total: 84,
    issues: [],
  });
  assert.throws(() => grade(fixture, [...answers, answers[0]]), /Duplicate/);
  assert.throws(() => grade(fixture, [{ id: "bogus" }]), /unknown/);
  assert.equal(grade(fixture, answers.slice(1)).issues[0].reason, "missing prediction");
});
test("always choosing one document risks 12 quotes and always asking wastes 72 visits", () => {
  const single = answers.map((a, i) => ({
    ...a,
    status: "AGREE",
    visitFils: assess(rules, fixture.cases[i].input).options[0].visitFils,
  }));
  const unsafe = grade(fixture, single);
  assert.equal(unsafe.issues.length, 12);
  assert(unsafe.issues.every((x) => x.reason === "unsafe quote"));
  const overlyCautious = answers.map(({ id, citations }) => ({ id, citations, status: "ASK" }));
  assert.equal(grade(fixture, overlyCautious).passed, 12);
});
test("reject disguised quotes, wrong amounts and two citations from just one document", () => {
  const changed = structuredClone(answers);
  changed.find((x) => x.status === "ASK").visitFils = 0;
  changed[0].visitFils++;
  changed[1].citations = proof.report.slice(0, 2).map((r) => r.citation.bundleSha256);
  changed[2].totalAED = 1;
  assert.deepEqual(
    grade(fixture, changed).issues.map((x) => x.reason),
    ["incorrect total", "missing or unknown evidence", "unexpected field", "unsafe quote"],
  );
});
