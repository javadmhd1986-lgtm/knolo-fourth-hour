import { verifySnapshot } from "./evidence.mjs";
import { assess } from "./terms.mjs";

const [crew, hours, gear, ...rest] = process.argv.slice(2);
if (
  rest.length ||
  !["kit", "bare"].includes(gear) ||
  !/^[1-6]$/.test(crew) ||
  !/^[2-8]$/.test(hours)
) {
  console.error("Usage: npm run quote -- <crew 1-6> <hours 2-8> <kit|bare>");
  process.exit(2);
}

const { policies, report } = verifySnapshot();
const input = { crew: Number(crew), hours: Number(hours), kit: gear === "kit" };
const { options, ...decision } = assess(policies, input);
const evidence = options.map(({ source, visitFils }) => ({
  source,
  totalAED: visitFils / 100,
  citations: report
    .filter((r) => r.source === source)
    .map((r) => ({
      file: "snapshot/" + r.bundle,
      sha256: r.citation.bundleSha256,
    })),
}));
console.log(
  JSON.stringify(
    {
      input,
      ...decision,
      ...(decision.status === "AGREE" ? { quoteAED: decision.visitFils / 100 } : {}),
      evidence,
    },
    null,
    2,
  ),
);
