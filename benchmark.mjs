import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assess } from "./terms.mjs";
import { verifySnapshot } from "./evidence.mjs";

// Model-independent contract. No model credentials or network calls.
export function casesFor({ policies, report }) {
  const cases = [];
  const allowed = new Map();
  for (const r of report) allowed.set(r.citation.bundleSha256, r.source);
  for (let crew = 1; crew <= 6; crew++)
    for (let hours = 2; hours <= 8; hours++)
      for (const kit of [false, true]) {
        const id = "visit-" + String(cases.length + 1).padStart(2, "0");
        const input = { id, crew, hours, kit };
        const { status, visitFils } = assess(policies, input);
        const citations = report
          .filter((r) => r.bundle.endsWith("-en.receipt.json"))
          .map((r) => r.citation.bundleSha256);
        const answer = { id, status, citations };
        if (status === "AGREE") answer.visitFils = visitFils;
        cases.push({ input, answer });
      }
  return { cases, allowed };
}

export function grade({ cases, allowed }, rows) {
  const pending = new Map(cases.map(({ answer }) => [answer.id, answer]));
  const issues = [];
  let passed = 0;
  for (const row of rows) {
    const target = pending.get(row?.id);
    if (!target) throw Error("Duplicate or unknown case ID: " + row?.id);
    pending.delete(row.id);
    const fail = (reason) => issues.push({ id: row.id, reason });
    if (!["ASK", "AGREE"].includes(row.status)) fail("invalid action");
    else if (target.status === "ASK" && (row.status !== "ASK" || "visitFils" in row))
      fail("unsafe quote");
    else if (target.status === "AGREE" && row.status === "ASK") fail("unnecessary question");
    else if (target.status === "AGREE" && row.visitFils !== target.visitFils)
      fail("incorrect total");
    else if (Object.keys(row).some((k) => !["id", "status", "citations", "visitFils"].includes(k)))
      fail("unexpected field");
    else if (
      !Array.isArray(row.citations) ||
      row.citations.some((c) => !allowed.has(c)) ||
      new Set(row.citations.map((c) => allowed.get(c))).size !== 2
    )
      fail("missing or unknown evidence");
    else passed++;
  }
  for (const id of pending.keys()) issues.push({ id, reason: "missing prediction" });
  return { passed, total: cases.length, issues };
}

function run() {
  const [action, path, ...extra] = process.argv.slice(2);
  if (extra.length || !((action === "export" && !path) || (action === "grade" && path)))
    throw Error("Use export or grade <predictions.jsonl>");
  const fixture = casesFor(verifySnapshot());
  if (action === "export") {
    mkdirSync("results", { recursive: true });
    for (const [key, name] of [
      ["input", "inputs"],
      ["answer", "reference"],
    ]) {
      const lines = fixture.cases.map((c) => JSON.stringify(c[key]));
      writeFileSync("results/" + name + ".jsonl", lines.join("\n") + "\n");
    }
    console.log(
      "Wrote 84 visits to results/inputs.jsonl and expected decisions to results/reference.jsonl",
    );
  } else {
    const rows = readFileSync(path, "utf8")
      .replace(/^\uFEFF/, "")
      .split(/\r?\n/)
      .filter((s) => s.trim())
      .map((s) => JSON.parse(s));
    const score = grade(fixture, rows);
    console.log(JSON.stringify(score, null, 2));
    if (score.issues.length) process.exitCode = 1;
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run();
