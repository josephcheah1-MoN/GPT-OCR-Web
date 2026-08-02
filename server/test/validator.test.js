import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizePair,
  parseColumn,
  permutationCount,
  validateTranscription
} from "../src/validator.js";

test("permutationCount handles all four digit multiplicity patterns", () => {
  assert.equal(permutationCount("1234"), 24);
  assert.equal(permutationCount("1123"), 12);
  assert.equal(permutationCount("1122"), 6);
  assert.equal(permutationCount("1112"), 4);
  assert.equal(permutationCount("1111"), 1);
});

test("parseColumn recognizes four-digit r/i suffixes and amount markers", () => {
  const parsed = parseColumn("7123i 2328i 6-6 3567r 1");
  assert.equal(parsed.numbers.length, 3);
  assert.deepEqual(parsed.numbers.map((number) => number.suffix), ["i", "i", "r"]);
  assert.deepEqual(parsed.groups.map((group) => group.amount.raw), ["6-6", "1"]);
  assert.equal(parsed.invalidTokens.length, 0);
});

test("N90 checks every number in a group against observed column and page totals", () => {
  const result = validateTranscription({
    slipType: "N90",
    columns: ["1111 2222 1-2 3333 2-4"],
    observedColumnTotals: [{ first: 4, second: 8 }],
    observedPageTotal: { first: 4, second: 8 }
  });
  assert.equal(result.status, "passed");
  assert.deepEqual(result.columns[0].calculatedTotal, { first: 4, second: 8 });
  assert.deepEqual(result.calculatedPageTotal, { first: 4, second: 8 });
});

test("N90 reports a checksum mismatch", () => {
  const result = validateTranscription({
    slipType: "N90",
    columns: ["1111 2222 1-2"],
    observedColumnTotals: [{ first: 1, second: 2 }]
  });
  assert.equal(result.status, "failed");
  assert.ok(result.issues.some((item) => item.code === "COLUMN_TOTAL_MISMATCH"));
});

test("N90 warns when column or page checksums are unreadable", () => {
  const result = validateTranscription({
    slipType: "N90",
    columns: ["1111 1-2", "2222 1-2"],
    observedColumnTotals: [
      { first: 1, second: 2 },
      { first: null, second: null }
    ],
    observedPageTotal: { first: null, second: null }
  });
  assert.equal(result.status, "warning");
  assert.ok(result.issues.some((item) => item.code === "COLUMN_TOTALS_INCOMPLETE"));
  assert.ok(result.issues.some((item) => item.code === "PAGE_TOTAL_NOT_OBSERVED"));
});

test("P141 weights r numbers by permutations and finds one uniform multiplier", () => {
  const columns = [
    "1357r 0279r 0.5-1 2200r 5566r 1-2 7795 1-5",
    "7795 1-5 0318 1803 0.5-1"
  ];
  const result = validateTranscription({
    slipType: "P141",
    columns,
    observedColumnTotals: [
      { first: 74, second: 154 },
      { first: 4, second: 14 }
    ],
    observedPageTotal: { first: 78, second: 168 }
  });
  assert.equal(result.status, "passed");
  assert.equal(result.uniformMultiplier, 2);
  assert.deepEqual(result.columns[0].calculatedTotal, { first: 37, second: 77 });
  assert.deepEqual(result.calculatedPageTotal, { first: 78, second: 168 });
});

test("P141 rejects inconsistent column multipliers", () => {
  const result = validateTranscription({
    slipType: "P141",
    columns: ["7795 1-2", "1234 1-2"],
    observedColumnTotals: [
      { first: 1, second: 2 },
      { first: 2, second: 4 }
    ]
  });
  assert.equal(result.status, "failed");
  assert.ok(result.issues.some((item) => item.code === "NON_UNIFORM_MULTIPLIER"));
});

test("P141 does not report a full pass from only one readable column total", () => {
  const result = validateTranscription({
    slipType: "P141",
    columns: ["7795 1-2", "1234 1-2"],
    observedColumnTotals: [
      { first: 2, second: 4 },
      { first: null, second: null }
    ],
    observedPageTotal: { first: 4, second: 8 }
  });
  assert.equal(result.uniformMultiplier, 2);
  assert.equal(result.status, "warning");
  assert.ok(result.issues.some((item) => item.code === "COLUMN_TOTALS_INCOMPLETE"));
});

test("A02 and H591 perform suffix and token format checks", () => {
  const validA02 = validateTranscription({
    slipType: "A02",
    columns: ["2888 8882 20-10 2888r 50"]
  });
  assert.equal(validA02.status, "passed");

  const invalidH591 = validateTranscription({
    slipType: "H591",
    columns: ["8585i 1-12 bad-token"]
  });
  assert.equal(invalidH591.status, "failed");
  assert.ok(invalidH591.issues.some((item) => item.code === "INVALID_SUFFIX"));
  assert.ok(invalidH591.issues.some((item) => item.code === "INVALID_TOKEN"));
});

test("normalizePair preserves unknown totals as null", () => {
  assert.equal(normalizePair({ first: null, second: null }), null);
  assert.deepEqual(normalizePair("23-46"), { first: 23, second: 46 });
});
