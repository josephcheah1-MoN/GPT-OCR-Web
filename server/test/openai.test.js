import test from "node:test";
import assert from "node:assert/strict";
import { normalizeModelOutput, transcribeWithOpenAI } from "../src/openai.js";

test("normalizeModelOutput falls back to preserved plain text", () => {
  const result = normalizeModelOutput("1111 1-2\n\n2222 2-4");
  assert.equal(result.usedJsonFallback, true);
  assert.deepEqual(result.columns, ["1111 1-2", "2222 2-4"]);
  assert.match(result.uncertainties[0], /not valid JSON/i);
});

test("OpenAI request includes complete rules, original image detail, and structured output", async () => {
  let captured;
  const fetchImpl = async (url, options) => {
    captured = { url, options, body: JSON.parse(options.body) };
    return new Response(
      JSON.stringify({
        output: [
          {
            type: "message",
            content: [
              {
                type: "output_text",
                text: JSON.stringify({
                  text: "0223 3220 1-2",
                  columns: ["0223 3220 1-2"],
                  observedColumnTotals: [{ first: 2, second: 4 }],
                  observedPageTotal: { first: 2, second: 4 },
                  uncertainties: []
                })
              }
            ]
          }
        ]
      }),
      { status: 200, headers: { "content-type": "application/json" } }
    );
  };

  const result = await transcribeWithOpenAI({
    imageBase64: "aGVsbG8=",
    mimeType: "image/png",
    slipType: "N90",
    skillRules: "COMPLETE-RULES-SENTINEL",
    config: {
      openAIKey: "test-key",
      openAIBaseUrl: "https://api.openai.com/v1",
      openAITimeoutMs: 1_000,
      model: "test-model"
    },
    fetchImpl
  });

  assert.equal(captured.url, "https://api.openai.com/v1/responses");
  assert.equal(captured.body.model, "test-model");
  assert.match(captured.body.instructions, /COMPLETE-RULES-SENTINEL/);
  assert.equal(captured.body.input[0].content[1].detail, "original");
  assert.equal(captured.body.input[0].content[1].type, "input_image");
  assert.equal(captured.body.text.format.type, "json_schema");
  assert.equal(result.text, "0223 3220 1-2");
});
