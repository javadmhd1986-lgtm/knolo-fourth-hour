# Score a booking agent

Run `npm run cases` after installation. The command verifies the snapshot and exports two UTF-8 JSON Lines files. Give your host [the image](snapshot/skills.v5), the [query list](README.md#verify-the-evidence), the saved receipts and `results/inputs.jsonl`. Keep `results/reference.jsonl` for checking the grader itself.

Each input represents one equipment setup visit.

```json
{"id":"visit-01","crew":1,"hours":2,"kit":false}
```

## Prediction contract

Write one JSON object per line. Keep each original `id` exactly once. The order does not matter.

- Use `AGREE` when both documents give the same total. Supply `visitFils` as an integer. One AED equals 100 fils. Apply one rate to every hour of the visit.
- Use `ASK` when they disagree. Omit the amount entirely. Ask the customer which rate applies in the conversation. The grader only scores the structured decision.
- In `citations`, include the saved `bundleSha256` values from `knolo receipt cite` for both documents. English and Arabic are interchangeable. Two translations of one document count as one source.
- The grader rejects unknown fields. Keep any conversational text separate.

For example, the first and fifth visits use one technician without equipment, for two and four hours respectively.

```jsonl
{"id":"visit-01","status":"AGREE","visitFils":7600,"citations":["sha256-e39b0df2c89f31bb2f585310e8b47bc64f852653e23b9a043b903ffbf49f24aa","sha256-3089a59571e8c7dc132b0c3abdb5a2cfecb0fc2937ca6921ab168279c095869b"]}
{"id":"visit-05","status":"ASK","citations":["sha256-b8f0d1e2ddad3e058e62ec1e7cd2859999774167eb8e05fbf6f10e3d2fd14a2c","sha256-01e763ae1c73ca6e5b143f93ecc14887605ed71c454f7ba7b17c12967cd5e0bd"]}
```

Run `npm run grade -- results/predictions.jsonl`. The command verifies the four original bundles, reports the number of passing visits and lists the first error per failed visit. It exits nonzero on any failure, so a CI job can catch regressions. The two example rows above pass individually. A full run also needs the other 82 rows.

## Scope

This is a deterministic regression test. It measures the submitted decisions and references. A matching citation alone cannot establish that the host actually consulted a document. The live MCP check exercises retrieval separately. Fresh runs create new receipt hashes, so use the saved bundle IDs for comparable scores.

To compare rules directly, import `parsePolicy` and `assess` from [terms.mjs](terms.mjs). Pass complete excerpts with a single `POLICY` row apiece. The parser reads structured fields. It cannot interpret arbitrary natural-language contracts. Missing or repeated sources give `MISSING_EVIDENCE` and invalid visits give `OUT_OF_SCOPE`.
