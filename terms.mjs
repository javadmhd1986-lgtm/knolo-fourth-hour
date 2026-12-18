// Fictional values. All arithmetic uses integer fils and elapsed hours.
export const sources = [
  {
    id: "counter",
    en: "Counter leaflet",
    ar: "بطاقة الاستقبال",
    rule: "gt",
    key: "exceeds four hours",
    arabicKey: "تتجاوز",
    text: "The long rate begins only when a visit exceeds four hours.",
    arabic: "يسري السعر المخفض فقط عندما تتجاوز مدة الزيارة أربع ساعات.",
  },
  {
    id: "calendar",
    en: "Booking calendar",
    ar: "تقويم الحجز",
    rule: "gte",
    key: "including exactly four",
    arabicKey: "ابتداء",
    text: "The long rate begins at four hours, including exactly four.",
    arabic: "يسري السعر المخفض ابتداء من أربع ساعات، بما فيها الساعة الرابعة.",
  },
];

export function documentFor(s) {
  return (
    [
      "# " + s.en + " / " + s.ar,
      "Fictional visit pricing for equipment setup. Both sources have equal priority.",
      "The unit is one technician working for one hour. Use elapsed visit hours to select a single rate for the entire visit. Do not combine different people's hours to reach the discount.",
      s.text,
      "لوائح تجريبية لتسعير تركيب المعدات. تحدد مدة الزيارة سعر الساعة لكل فني. لا تجمع ساعات الفريق لتحديد الخصم.",
      s.arabic,
      "The regular rate is 38 AED, the long rate is 32 AED, and an optional kit adds 7 AED per technician per hour.",
      "السعر العادي ٣٨ درهماً والمخفض ٣٢ درهماً. تضاف ٧ دراهم عند طلب الأدوات لكل فني في الساعة.",
      "Prices apply to 1–6 technicians and 2–8 whole hours. Do not quote beyond these limits.",
      "POLICY " +
        JSON.stringify({
          id: s.id,
          comparison: s.rule,
          boundary: 4,
          regular: 3800,
          long: 3200,
          kit: 700,
        }),
    ].join("\n") + "\n"
  );
}

export function queriesFor(s) {
  return [
    ["en", '"' + s.key + '"'],
    ["ar", s.arabicKey],
  ];
}

function validPolicy(v) {
  return (
    !!v &&
    ["gt", "gte"].includes(v.comparison) &&
    ["calendar", "counter"].includes(v.id) &&
    ["boundary", "regular", "long", "kit"].every(
      (f) => Number.isSafeInteger(v[f]) && v[f] >= 0 && v[f] <= 100000,
    ) &&
    v.boundary >= 2 &&
    v.boundary <= 8 &&
    v.long <= v.regular
  );
}

export function parsePolicy(text) {
  const rows = text.split(/\r?\n/).filter((x) => x.startsWith("POLICY "));
  if (rows.length !== 1) throw Error("Expected exactly one machine-readable policy");
  const v = JSON.parse(rows[0].slice(7));
  if (!validPolicy(v)) throw Error("Malformed policy");
  return v;
}

export function assess(policies, { crew, hours, kit }) {
  if (
    !Number.isInteger(crew) ||
    crew < 1 ||
    crew > 6 ||
    !Number.isInteger(hours) ||
    hours < 2 ||
    hours > 8 ||
    typeof kit !== "boolean"
  )
    return { status: "OUT_OF_SCOPE" };
  if (
    !Array.isArray(policies) ||
    policies.length !== 2 ||
    !policies.every(validPolicy) ||
    policies
      .map((v) => v.id)
      .sort()
      .join() !== "calendar,counter"
  )
    return { status: "MISSING_EVIDENCE" };
  const options = policies.map((p) => {
    const long = p.comparison === "gt" ? hours > p.boundary : hours >= p.boundary;
    const fils = (long ? p.long : p.regular) + (kit ? p.kit : 0);
    return { source: p.id, unitFils: fils, visitFils: fils * hours * crew };
  });
  if (options[0].visitFils !== options[1].visitFils) {
    const [a, b] = policies;
    const fourthHour =
      hours === 4 &&
      a.boundary === 4 &&
      b.boundary === 4 &&
      a.comparison !== b.comparison &&
      a.regular === b.regular &&
      a.long === b.long &&
      a.kit === b.kit;
    if (!fourthHour)
      return {
        status: "ASK",
        options,
        en: "Which pricing rule applies to this visit?",
        ar: "أي قاعدة تسعير تنطبق على هذه الزيارة؟",
      };
    return {
      status: "ASK",
      options,
      en: "At exactly four hours, does the regular rate or the discounted rate apply?",
      ar: "عند حجز أربع ساعات بالضبط، هل يُطبّق السعر العادي أم المخفض؟",
    };
  }
  return { status: "AGREE", visitFils: options[0].visitFils, options };
}
