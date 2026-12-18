# The Fourth Hour

[**Try the interactive demo**](https://javadmhd1986-lgtm.github.io/knolo-fourth-hour/demo.html) · [Run the benchmark](BENCHMARK.md) · [Check Windows and Ubuntu results](https://github.com/javadmhd1986-lgtm/knolo-fourth-hour/actions/workflows/verify.yml)

**Two valid receipts. One AED 48 disagreement.** A technician's counter leaflet discounts visits **over four hours**. The booking calendar discounts visits **from four hours**. Both are equally authoritative. Can your agent ask the right question without delaying every other booking?

This English and Arabic [Knolo V5 pack](snapshot/skills.v5) gives you 84 bookings, four replayable receipts and a local grader. All prices and records are fictional. A receipt checks what a query returned and the authorization decision. It cannot tell you which discount policy to use.

![A four-hour visit for two people with equipment costs AED 360 under the leaflet and AED 312 under the calendar. The agent asks which rule applies.](preview.png)

## Try it

Open [demo.html](demo.html) from the downloaded project and switch between three, four and five hours. This offline illustration uses the sample rates. For a decision calculated from the verified pack, use Node.js 24 and npm in the project directory.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run quote -- 2 4 kit
npm test
```

The arguments are technicians (1–6), whole hours (2–8) and `kit` or `bare`. With two technicians and a kit, every hour costs AED 45 or AED 39 per person. The discount depends on elapsed time. The four-hour answer includes two alternatives, links to the receipts and **no single quote**.

| Hours | Counter leaflet | Booking calendar | Agent action |
| --- | ---: | ---: | --- |
| 3 | 270 | 270 | Quote AED 270 |
| 4 | 360 | 312 | Ask which rule applies |
| 5 | 390 | 390 | Quote AED 390 |

> At exactly four hours, does the regular rate or the discounted rate apply?
>
> عند حجز أربع ساعات بالضبط، هل يُطبّق السعر العادي أم المخفض؟

## Test another agent

Always picking the first source risks **12 incorrect quotes**. Always asking creates **72 unnecessary questions**. The grader checks the decision, exact amount in integer fils and coverage of both sources. It accepts either language for each source. See the [input format and example predictions](BENCHMARK.md).

```sh
npm run cases
npm run grade -- results/reference.jsonl
```

That self-check should score 84/84. To test a host, give it the inputs and pack, then replace the reference file in the second command with its predictions.

## Verify the evidence

* `npm run replay` runs `knolo receipt verify` and `knolo receipt cite` on all four [saved bundles](snapshot/), checks the [saved outputs](snapshot/validation.json), reads the exact returned objects from the image and recalculates all 84 decisions.
* `npm run live` builds and exports two synthetic records with Knolo Box in an isolated home under `.local/`. It mounts the pinned pack, calls `knolo_search` over MCP stdio and exports fresh receipts to `results/`. Timing and receipt IDs change. The pack must keep the same pin.
* `npm test` runs both paths plus [negative tests](tests.mjs), including swapped languages, wrong totals and missing evidence. The live run checks that both CLI commands reject an altered pin. After installation, these checks work locally without an account, model or hosted service.

| Source | English query | Arabic query |
| --- | --- | --- |
| Counter | [`"exceeds four hours"`](snapshot/counter-en.receipt.json) | [تتجاوز](snapshot/counter-ar.receipt.json) |
| Calendar | [`"including exactly four"`](snapshot/calendar-en.receipt.json) | [ابتداء](snapshot/calendar-ar.receipt.json) |

## Snapshot

* SHA-256 `1ca37bfb6926180ad41ed36744fdde49ff50f3332dfcfca2d275a7637c4de787`
* State root `sha256-cb7c9938af1c5ea5081648ac6682b07e2bf093be3653232e4f9584a22ccbb2a8`

The code, demo, original records, image and receipt examples are released under [Apache-2.0](LICENSE). OpenAI Codex and its subagents generated and tested this project. The workflow follows Knolo's [pack sharing](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/pack-share-mount.md) and [portable receipt](https://github.com/HiveForensics-AI/knolo-core/blob/main/docs/guides/receipt-bundle.md) guides.
