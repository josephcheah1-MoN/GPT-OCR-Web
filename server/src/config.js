import path from "node:path";

const DEFAULTS = Object.freeze({
  port: 8787,
  host: "0.0.0.0",
  model: "gpt-5.6-terra",
  maxBodyBytes: 20 * 1024 * 1024,
  // A 14 MiB image expands to about 18.7 MiB as Base64, leaving room for JSON
  // inside the default 20 MiB request-body limit.
  maxImageBytes: 14 * 1024 * 1024,
  openAITimeoutMs: 120_000,
  allowedOrigin: "*"
});

function integerFromEnv(value, fallback, { min, max }) {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`Expected an integer from ${min} to ${max}, received ${JSON.stringify(value)}.`);
  }
  return parsed;
}

function booleanFromEnv(value, fallback = false) {
  if (value === undefined || value === "") return fallback;
  if (/^(1|true|yes|on)$/i.test(value)) return true;
  if (/^(0|false|no|off)$/i.test(value)) return false;
  throw new Error(`Expected a boolean, received ${JSON.stringify(value)}.`);
}

export function loadConfig(env = process.env) {
  const maxBodyBytes = integerFromEnv(env.MAX_BODY_BYTES, DEFAULTS.maxBodyBytes, {
    min: 1024,
    max: 50 * 1024 * 1024
  });
  const maxImageBytes = integerFromEnv(env.MAX_IMAGE_BYTES, DEFAULTS.maxImageBytes, {
    min: 1024,
    max: 30 * 1024 * 1024
  });

  return Object.freeze({
    port: integerFromEnv(env.PORT, DEFAULTS.port, { min: 1, max: 65_535 }),
    host: env.HOST?.trim() || DEFAULTS.host,
    model: env.OPENAI_MODEL?.trim() || DEFAULTS.model,
    openAIKey: env.OPENAI_API_KEY?.trim() || "",
    openAIBaseUrl: (env.OPENAI_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/+$/, ""),
    openAITimeoutMs: integerFromEnv(env.OPENAI_TIMEOUT_MS, DEFAULTS.openAITimeoutMs, {
      min: 1_000,
      max: 10 * 60_000
    }),
    mockOpenAI: booleanFromEnv(env.MOCK_OPENAI),
    appToken: env.APP_TOKEN || "",
    allowedOrigin: env.ALLOWED_ORIGIN?.trim() || DEFAULTS.allowedOrigin,
    maxBodyBytes,
    maxImageBytes: Math.min(maxImageBytes, maxBodyBytes),
    skillPath: env.BET_SLIP_SKILL_PATH ? path.resolve(env.BET_SLIP_SKILL_PATH) : ""
  });
}

export { DEFAULTS };
