const SAMPLES = Object.freeze({
  A02: {
    columns: ["2888 8882 20-10 2888r 50"],
    observedColumnTotals: [],
    observedPageTotal: { first: null, second: null }
  },
  N90: {
    columns: ["0223 3220 1-2"],
    observedColumnTotals: [{ first: 2, second: 4 }],
    observedPageTotal: { first: 2, second: 4 }
  },
  H591: {
    columns: ["8585r 1-12 2155r 1-12"],
    observedColumnTotals: [],
    observedPageTotal: { first: null, second: null }
  },
  P141: {
    columns: ["7795 1-5 0318 1803 0.5-1"],
    observedColumnTotals: [{ first: 4, second: 14 }],
    observedPageTotal: { first: 4, second: 14 }
  }
});

export function mockTranscription(slipType) {
  const sample = SAMPLES[slipType];
  return {
    text: sample.columns.join("\n\n"),
    columns: [...sample.columns],
    observedColumnTotals: sample.observedColumnTotals.map((total) => ({ ...total })),
    observedPageTotal: { ...sample.observedPageTotal },
    uncertainties: [],
    usedJsonFallback: false
  };
}
