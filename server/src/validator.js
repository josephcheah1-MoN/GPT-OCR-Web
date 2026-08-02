const NUMBER_RE = /^(\d{4})([ri])?$/i;
const AMOUNT_RE = /^(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?$/;
const EPSILON = 1e-9;

export const SLIP_TYPES = Object.freeze(["A02", "N90", "H591", "P141"]);

function issue(code, message, severity = "error", column = null) {
  return { code, severity, message, ...(column === null ? {} : { column }) };
}

function nearlyEqual(left, right) {
  return Math.abs(left - right) <= EPSILON;
}

function cleanNumber(value) {
  return Number.isFinite(value) ? Number(value.toFixed(6)) : null;
}

function pair(first, second) {
  return { first: cleanNumber(first), second: cleanNumber(second) };
}

export function permutationCount(value) {
  if (!/^\d{4}$/.test(value)) {
    throw new TypeError("permutationCount expects exactly four digits.");
  }

  const counts = new Map();
  for (const digit of value) counts.set(digit, (counts.get(digit) ?? 0) + 1);
  let denominator = 1;
  for (const count of counts.values()) {
    for (let n = 2; n <= count; n += 1) denominator *= n;
  }
  return 24 / denominator;
}

export function parseAmount(token) {
  const match = AMOUNT_RE.exec(token);
  if (!match || /^\d{4}$/.test(token)) return null;
  return {
    raw: token,
    first: Number(match[1]),
    second: match[2] === undefined ? 0 : Number(match[2])
  };
}

export function normalizePair(value) {
  if (value === null || value === undefined || value === "") return null;

  if (Array.isArray(value)) {
    const first = Number(value[0]);
    const second = Number(value[1] ?? 0);
    return Number.isFinite(first) && Number.isFinite(second) ? pair(first, second) : null;
  }

  if (typeof value === "string") {
    const match = value.trim().match(
      /^(\d+(?:\.\d+)?)\s*(?:[-/]|\s+)\s*(\d+(?:\.\d+)?)$/
    );
    return match ? pair(Number(match[1]), Number(match[2])) : null;
  }

  if (typeof value === "object") {
    if (value.first == null && value.second == null && value.primary == null && value.b == null) {
      return null;
    }
    const first = Number(value.first ?? value.primary ?? value.b ?? value[0]);
    const second = Number(value.second ?? value.secondary ?? value.s ?? value[1] ?? 0);
    return Number.isFinite(first) && Number.isFinite(second) ? pair(first, second) : null;
  }

  return null;
}

export function parseColumn(text, columnIndex = 0) {
  const tokens = String(text ?? "").trim().split(/\s+/).filter(Boolean);
  const numbers = [];
  const groups = [];
  const invalidTokens = [];
  let pending = [];

  for (const token of tokens) {
    const numberMatch = NUMBER_RE.exec(token);
    if (numberMatch) {
      const number = {
        raw: token,
        value: numberMatch[1],
        suffix: numberMatch[2]?.toLowerCase() ?? ""
      };
      numbers.push(number);
      pending.push(number);
      continue;
    }

    const amount = parseAmount(token);
    if (amount) {
      if (pending.length === 0) {
        invalidTokens.push({ token, reason: "amount_without_number" });
      } else {
        groups.push({ numbers: pending, amount });
        pending = [];
      }
      continue;
    }

    invalidTokens.push({ token, reason: "unrecognized" });
  }

  return {
    index: columnIndex,
    text: String(text ?? "").trim(),
    tokens,
    numbers,
    groups,
    danglingNumbers: pending,
    invalidTokens
  };
}

function calculateColumn(parsed, slipType) {
  let first = 0;
  let second = 0;

  for (const group of parsed.groups) {
    for (const number of group.numbers) {
      const weight = slipType === "P141" && number.suffix === "r"
        ? permutationCount(number.value)
        : 1;
      first += weight * group.amount.first;
      second += weight * group.amount.second;
    }
  }

  return pair(first, second);
}

function pairMatches(left, right) {
  return Boolean(
    left && right && nearlyEqual(left.first, right.first) && nearlyEqual(left.second, right.second)
  );
}

function inferIntegerMultiplier(calculated, observed) {
  if (!calculated || !observed) return null;
  const ratios = [];

  for (const key of ["first", "second"]) {
    if (nearlyEqual(calculated[key], 0)) {
      if (!nearlyEqual(observed[key], 0)) return null;
    } else {
      ratios.push(observed[key] / calculated[key]);
    }
  }

  if (ratios.length === 0) return null;
  if (!ratios.every((value) => nearlyEqual(value, ratios[0]))) return null;
  const rounded = Math.round(ratios[0]);
  return rounded >= 1 && nearlyEqual(ratios[0], rounded) ? rounded : null;
}

function normalizeColumns(text, columns) {
  if (Array.isArray(columns) && columns.length > 0) {
    return columns.map((column) =>
      typeof column === "string" ? column : String(column?.text ?? "")
    );
  }

  return String(text ?? "")
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .map((column) => column.replace(/\s*\r?\n\s*/g, " ").trim())
    .filter(Boolean);
}

function allowedSuffixes(slipType) {
  if (slipType === "N90") return new Set(["", "r", "i"]);
  return new Set(["", "r"]);
}

export function validateTranscription({
  text = "",
  columns = [],
  observedColumnTotals = [],
  observedPageTotal = null,
  slipType
}) {
  const normalizedType = String(slipType ?? "").toUpperCase();
  const validationIssues = [];

  if (!SLIP_TYPES.includes(normalizedType)) {
    return {
      ok: false,
      status: "failed",
      warnings: [],
      slipType: normalizedType,
      issues: [issue("UNSUPPORTED_SLIP_TYPE", "slipType must be A02, N90, H591, or P141.")],
      columns: [],
      calculatedPageTotal: null,
      observedPageTotal: normalizePair(observedPageTotal),
      uniformMultiplier: null
    };
  }

  const columnTexts = normalizeColumns(text, columns);
  if (columnTexts.length === 0) {
    validationIssues.push(issue("EMPTY_TRANSCRIPTION", "No transcription columns were returned."));
  }

  const observedTotals = Array.isArray(observedColumnTotals) ? observedColumnTotals : [];
  const suffixes = allowedSuffixes(normalizedType);
  const parsedColumns = columnTexts.map((columnText, index) => {
    const parsed = parseColumn(columnText, index);
    const observedTotal = normalizePair(observedTotals[index]);
    const calculatedTotal = ["N90", "P141"].includes(normalizedType)
      ? calculateColumn(parsed, normalizedType)
      : null;

    for (const invalid of parsed.invalidTokens) {
      validationIssues.push(
        issue(
          "INVALID_TOKEN",
          `Column ${index + 1} contains an invalid token: ${invalid.token}.`,
          "error",
          index
        )
      );
    }

    for (const number of parsed.numbers) {
      if (!suffixes.has(number.suffix)) {
        validationIssues.push(
          issue(
            "INVALID_SUFFIX",
            `Column ${index + 1} uses suffix '${number.suffix}' on ${number.value}.`,
            "error",
            index
          )
        );
      }
    }

    if (parsed.numbers.length === 0) {
      validationIssues.push(
        issue("NO_FOUR_DIGIT_NUMBER", `Column ${index + 1} has no four-digit number.`, "error", index)
      );
    }

    if (["N90", "P141"].includes(normalizedType) && parsed.danglingNumbers.length > 0) {
      validationIssues.push(
        issue(
          "MISSING_AMOUNT",
          `Column ${index + 1} ends with ${parsed.danglingNumbers.length} number(s) without an amount marker.`,
          "error",
          index
        )
      );
    } else if (parsed.danglingNumbers.length > 0) {
      validationIssues.push(
        issue(
          "UNMARKED_NUMBERS",
          `Column ${index + 1} contains ${parsed.danglingNumbers.length} number(s) with no following amount marker; verify against the image.`,
          "warning",
          index
        )
      );
    }

    if (normalizedType === "N90" && observedTotal && !pairMatches(calculatedTotal, observedTotal)) {
      validationIssues.push(
        issue(
          "COLUMN_TOTAL_MISMATCH",
          `N90 column ${index + 1} calculates to ${calculatedTotal.first}-${calculatedTotal.second}, not the observed ${observedTotal.first}-${observedTotal.second}.`,
          "error",
          index
        )
      );
    }

    const inferredMultiplier = normalizedType === "P141"
      ? inferIntegerMultiplier(calculatedTotal, observedTotal)
      : normalizedType === "N90" && observedTotal && pairMatches(calculatedTotal, observedTotal)
        ? 1
        : null;

    if (normalizedType === "P141" && observedTotal && inferredMultiplier === null) {
      validationIssues.push(
        issue(
          "COLUMN_TOTAL_MISMATCH",
          `P141 column ${index + 1} does not match any positive integer multiplier after r-number permutation weighting.`,
          "error",
          index
        )
      );
    }

    return {
      index,
      numberCount: parsed.numbers.length,
      groupCount: parsed.groups.length,
      danglingNumberCount: parsed.danglingNumbers.length,
      calculatedTotal,
      observedTotal,
      inferredMultiplier
    };
  });

  const observedColumnCount = parsedColumns.filter(
    (column) => column.observedTotal !== null
  ).length;

  if (
    ["N90", "P141"].includes(normalizedType) &&
    parsedColumns.length > 0 &&
    observedColumnCount < parsedColumns.length
  ) {
    validationIssues.push(
      issue(
        "COLUMN_TOTALS_INCOMPLETE",
        `Only ${observedColumnCount} of ${parsedColumns.length} column-bottom totals were readable, so checksum validation is incomplete.`,
        "warning"
      )
    );
  }

  let uniformMultiplier = null;
  if (normalizedType === "P141") {
    const multipliers = parsedColumns
      .map((column) => column.inferredMultiplier)
      .filter((value) => value !== null);
    if (multipliers.length > 0 && multipliers.every((value) => value === multipliers[0])) {
      uniformMultiplier = multipliers[0];
    } else if (multipliers.length > 1) {
      validationIssues.push(
        issue(
          "NON_UNIFORM_MULTIPLIER",
          `P141 column totals imply different page multipliers: ${multipliers.join(", ")}.`
        )
      );
    }

  }

  let calculatedPageTotal = null;
  if (["N90", "P141"].includes(normalizedType)) {
    const scale = normalizedType === "P141" ? uniformMultiplier : 1;
    if (scale !== null) {
      calculatedPageTotal = pair(
        parsedColumns.reduce((sum, column) => sum + column.calculatedTotal.first, 0) * scale,
        parsedColumns.reduce((sum, column) => sum + column.calculatedTotal.second, 0) * scale
      );
    }
  }

  const normalizedPageTotal = normalizePair(observedPageTotal);
  if (["N90", "P141"].includes(normalizedType) && !normalizedPageTotal) {
    validationIssues.push(
      issue(
        "PAGE_TOTAL_NOT_OBSERVED",
        `${normalizedType} page-header total was not readable, so the full-page checksum cannot be verified.`,
        "warning"
      )
    );
  }
  if (calculatedPageTotal && normalizedPageTotal && !pairMatches(calculatedPageTotal, normalizedPageTotal)) {
    validationIssues.push(
      issue(
        "PAGE_TOTAL_MISMATCH",
        `Calculated page total ${calculatedPageTotal.first}-${calculatedPageTotal.second} does not match observed ${normalizedPageTotal.first}-${normalizedPageTotal.second}.`
      )
    );
  }

  const hasErrors = validationIssues.some((item) => item.severity === "error");
  const warnings = validationIssues
    .filter((item) => item.severity === "warning")
    .map((item) => item.message);

  return {
    ok: !hasErrors,
    status: hasErrors ? "failed" : warnings.length > 0 ? "warning" : "passed",
    warnings,
    slipType: normalizedType,
    issues: validationIssues,
    columns: parsedColumns,
    calculatedPageTotal,
    observedPageTotal: normalizedPageTotal,
    uniformMultiplier
  };
}
