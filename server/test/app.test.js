import test from "node:test";
import assert from "node:assert/strict";
import { createBetSlipServer } from "../src/app.js";
import { loadConfig } from "../src/config.js";

async function withServer(configOverrides, callback) {
  const config = {
    ...loadConfig({ MOCK_OPENAI: "true" }),
    ...configOverrides
  };
  const server = createBetSlipServer({
    config,
    skillLoader: async () => ({ path: "test-skill", rules: "complete test rules" })
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  try {
    await callback(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

test("GET /health reports mock readiness", async () => {
  await withServer({}, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/health`);
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.ready, true);
    assert.equal(data.mock, true);
    assert.equal(data.skillLoaded, true);
  });
});

test("GET / serves the installable web app", async () => {
  await withServer({}, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/`);
    const text = await response.text();
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /text\/html/);
    assert.match(text, /手写/);
  });
});

test("POST /api/transcribe returns mock text and validation", async () => {
  await withServer({}, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/transcribe`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        slipType: "p141",
        mimeType: "image/png",
        imageBase64: "iVBORw0KGgo="
      })
    });
    const data = await response.json();
    assert.equal(response.status, 200);
    assert.equal(data.slipType, "P141");
    assert.equal(data.mock, true);
    assert.equal(data.validation.status, "passed");
    assert.equal(data.validation.uniformMultiplier, 2);
    assert.equal(typeof data.text, "string");
  });
});

test("APP_TOKEN protects transcription but not health", async () => {
  await withServer({ appToken: "secret" }, async (baseUrl) => {
    const health = await fetch(`${baseUrl}/health`);
    assert.equal(health.status, 200);

    const body = JSON.stringify({
      slipType: "A02",
      mimeType: "image/png",
      imageBase64: "iVBORw0KGgo="
    });
    const denied = await fetch(`${baseUrl}/api/transcribe`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body
    });
    assert.equal(denied.status, 401);

    const allowed = await fetch(`${baseUrl}/api/transcribe`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: "Bearer secret"
      },
      body
    });
    assert.equal(allowed.status, 200);
  });
});

test("POST validates slip type, mime type, and base64", async () => {
  await withServer({}, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/transcribe`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ slipType: "wrong", mimeType: "text/plain", imageBase64: "?" })
    });
    const data = await response.json();
    assert.equal(response.status, 400);
    assert.equal(data.error.code, "INVALID_SLIP_TYPE");
  });
});

test("POST rejects image bytes that do not match the declared MIME type", async () => {
  await withServer({}, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/transcribe`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        slipType: "A02",
        mimeType: "image/png",
        imageBase64: "/9j/2Q=="
      })
    });
    const data = await response.json();
    assert.equal(response.status, 400);
    assert.equal(data.error.code, "MIME_TYPE_MISMATCH");
  });
});
