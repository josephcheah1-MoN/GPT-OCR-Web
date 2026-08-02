import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer as createNodeServer } from "node:http";
import { AppError, publicError } from "./errors.js";
import { loadSkillRules } from "./skill.js";
import { mockTranscription } from "./mock.js";
import { transcribeWithOpenAI } from "./openai.js";
import { SLIP_TYPES, validateTranscription } from "./validator.js";

const MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const WEB_ROOT = new URL("../../web/", import.meta.url);
const WEB_ASSETS = new Map([
  ["/", ["index.html", "text/html; charset=utf-8"]],
  ["/index.html", ["index.html", "text/html; charset=utf-8"]],
  ["/styles.css", ["styles.css", "text/css; charset=utf-8"]],
  ["/app.js", ["app.js", "text/javascript; charset=utf-8"]],
  ["/sw.js", ["sw.js", "text/javascript; charset=utf-8"]],
  ["/manifest.webmanifest", ["manifest.webmanifest", "application/manifest+json; charset=utf-8"]],
  ["/icons/icon-192.png", ["icons/icon-192.png", "image/png"]],
  ["/icons/icon-512.png", ["icons/icon-512.png", "image/png"]],
  ["/icons/apple-touch-icon.png", ["icons/apple-touch-icon.png", "image/png"]]
]);

function detectedImageMimeType(base64) {
  const header = Buffer.from(base64.slice(0, 24), "base64");
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    header.length >= 8 &&
    header.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return "image/png";
  }
  if (header.length >= 6 && /^GIF8[79]a$/.test(header.subarray(0, 6).toString("ascii"))) {
    return "image/gif";
  }
  if (
    header.length >= 12 &&
    header.subarray(0, 4).toString("ascii") === "RIFF" &&
    header.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  return "";
}

function setSharedHeaders(response, config, requestId) {
  response.setHeader("access-control-allow-origin", config.allowedOrigin);
  response.setHeader("access-control-allow-methods", "GET, POST, OPTIONS");
  response.setHeader("access-control-allow-headers", "authorization, content-type, x-app-token");
  response.setHeader("access-control-max-age", "86400");
  response.setHeader("cache-control", "no-store");
  response.setHeader("x-content-type-options", "nosniff");
  response.setHeader("x-request-id", requestId);
}

function sendJson(response, status, value) {
  const data = JSON.stringify(value);
  response.statusCode = status;
  response.setHeader("content-type", "application/json; charset=utf-8");
  response.setHeader("content-length", Buffer.byteLength(data));
  response.end(data);
}

async function trySendWebAsset(pathname, response) {
  const asset = WEB_ASSETS.get(pathname);
  if (!asset) return false;

  let data;
  try {
    data = await readFile(new URL(asset[0], WEB_ROOT));
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }

  response.statusCode = 200;
  response.setHeader("content-type", asset[1]);
  response.setHeader("content-length", data.length);
  response.setHeader(
    "cache-control",
    pathname === "/sw.js" || pathname === "/" || pathname === "/index.html"
      ? "no-cache"
      : "public, max-age=3600"
  );
  response.end(data);
  return true;
}

function secureTokenEqual(provided, expected) {
  const left = createHash("sha256").update(String(provided)).digest();
  const right = createHash("sha256").update(String(expected)).digest();
  return timingSafeEqual(left, right);
}

function requireAppToken(request, configuredToken) {
  if (!configuredToken) return;
  const authorization = Array.isArray(request.headers.authorization)
    ? request.headers.authorization[0]
    : request.headers.authorization;
  const bearer = typeof authorization === "string"
    ? authorization.match(/^Bearer\s+(.+)$/i)?.[1]
    : "";
  const alternate = Array.isArray(request.headers["x-app-token"])
    ? request.headers["x-app-token"][0]
    : request.headers["x-app-token"];
  const provided = bearer || alternate || "";
  if (!provided || !secureTokenEqual(provided, configuredToken)) {
    throw new AppError(401, "UNAUTHORIZED", "A valid app token is required.");
  }
}

async function readJsonBody(request, maxBytes) {
  const contentType = String(request.headers["content-type"] ?? "")
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
  if (contentType !== "application/json") {
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json.");
  }

  const declaredLength = Number(request.headers["content-length"] ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    throw new AppError(413, "BODY_TOO_LARGE", `Request body exceeds ${maxBytes} bytes.`);
  }

  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > maxBytes) {
      throw new AppError(413, "BODY_TOO_LARGE", `Request body exceeds ${maxBytes} bytes.`);
    }
    chunks.push(chunk);
  }

  if (length === 0) throw new AppError(400, "EMPTY_BODY", "A JSON request body is required.");
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new AppError(400, "INVALID_JSON", "The request body is not valid JSON.");
  }
}

function normalizeImageInput(imageBase64, declaredMimeType, maxImageBytes) {
  if (typeof imageBase64 !== "string" || !imageBase64.trim()) {
    throw new AppError(400, "IMAGE_REQUIRED", "imageBase64 is required.");
  }
  if (typeof declaredMimeType !== "string") {
    throw new AppError(400, "MIME_TYPE_REQUIRED", "mimeType is required.");
  }

  let base64 = imageBase64.trim();
  let mimeType = declaredMimeType.trim().toLowerCase();
  const dataUrl = /^data:([^;,]+);base64,(.*)$/is.exec(base64);
  if (dataUrl) {
    const embeddedMimeType = dataUrl[1].toLowerCase();
    if (mimeType && embeddedMimeType !== mimeType) {
      throw new AppError(400, "MIME_TYPE_MISMATCH", "mimeType does not match the data URL.");
    }
    mimeType = embeddedMimeType;
    base64 = dataUrl[2];
  }

  if (!MIME_TYPES.has(mimeType)) {
    throw new AppError(
      400,
      "UNSUPPORTED_IMAGE_TYPE",
      "mimeType must be image/jpeg, image/png, image/webp, or image/gif."
    );
  }

  base64 = base64.replace(/\s+/g, "");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(base64) || base64.length % 4 === 1) {
    throw new AppError(400, "INVALID_BASE64", "imageBase64 is not valid base64 data.");
  }
  base64 += "=".repeat((4 - (base64.length % 4)) % 4);

  const estimatedBytes = Math.floor((base64.length * 3) / 4) - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
  if (estimatedBytes <= 0) {
    throw new AppError(400, "EMPTY_IMAGE", "The decoded image is empty.");
  }
  if (estimatedBytes > maxImageBytes) {
    throw new AppError(413, "IMAGE_TOO_LARGE", `Decoded image exceeds ${maxImageBytes} bytes.`);
  }

  const detectedMimeType = detectedImageMimeType(base64);
  if (!detectedMimeType) {
    throw new AppError(400, "INVALID_IMAGE_DATA", "imageBase64 is not a supported image file.");
  }
  if (detectedMimeType !== mimeType) {
    throw new AppError(400, "MIME_TYPE_MISMATCH", "mimeType does not match the image bytes.");
  }

  return { imageBase64: base64, mimeType };
}

function normalizeRequest(body, config) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new AppError(400, "INVALID_BODY", "The JSON body must be an object.");
  }
  const slipType = typeof body.slipType === "string" ? body.slipType.trim().toUpperCase() : "";
  if (!SLIP_TYPES.includes(slipType)) {
    throw new AppError(400, "INVALID_SLIP_TYPE", "slipType must be A02, N90, H591, or P141.");
  }
  return {
    slipType,
    ...normalizeImageInput(body.imageBase64, body.mimeType, config.maxImageBytes)
  };
}

function addUncertaintyWarning(validation, uncertainties) {
  if (validation.status === "failed" || uncertainties.length === 0) return validation;
  const message = `The model flagged ${uncertainties.length} visual uncertainty item(s) for review.`;
  return {
    ...validation,
    status: "warning",
    warnings: [...validation.warnings, message]
  };
}

export function createBetSlipServer({ config, fetchImpl = fetch, skillLoader = loadSkillRules } = {}) {
  if (!config) throw new TypeError("createBetSlipServer requires config.");

  return createNodeServer(async (request, response) => {
    const requestId = randomUUID();
    const startedAt = Date.now();
    setSharedHeaders(response, config, requestId);

    try {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (request.method === "OPTIONS") {
        response.statusCode = 204;
        response.end();
        return;
      }

      if (request.method === "GET" && await trySendWebAsset(url.pathname, response)) {
        return;
      }

      if (request.method === "GET" && url.pathname === "/health") {
        let skillLoaded = false;
        try {
          await skillLoader(config.skillPath);
          skillLoaded = true;
        } catch {
          // Report readiness without leaking a local path or stack trace.
        }
        const ready = skillLoaded && (config.mockOpenAI || Boolean(config.openAIKey));
        sendJson(response, 200, {
          ok: true,
          ready,
          service: "bet-slip-transcription",
          mock: config.mockOpenAI,
          model: config.mockOpenAI ? "mock" : config.model,
          skillLoaded,
          authenticationRequired: Boolean(config.appToken)
        });
        return;
      }

      if (request.method === "POST" && url.pathname === "/api/transcribe") {
        requireAppToken(request, config.appToken);
        const body = await readJsonBody(request, config.maxBodyBytes);
        const input = normalizeRequest(body, config);
        const { rules } = await skillLoader(config.skillPath);
        const result = config.mockOpenAI
          ? mockTranscription(input.slipType)
          : await transcribeWithOpenAI({
              ...input,
              skillRules: rules,
              config,
              fetchImpl
            });
        const rawValidation = validateTranscription({ ...result, slipType: input.slipType });
        const validation = addUncertaintyWarning(rawValidation, result.uncertainties);

        sendJson(response, 200, {
          requestId,
          slipType: input.slipType,
          text: result.text,
          columns: result.columns,
          observedColumnTotals: result.observedColumnTotals,
          observedPageTotal: result.observedPageTotal,
          uncertainties: result.uncertainties,
          validation,
          mock: config.mockOpenAI,
          model: config.mockOpenAI ? "mock" : config.model
        });
        return;
      }

      if (url.pathname === "/health" || url.pathname === "/api/transcribe") {
        response.setHeader("allow", url.pathname === "/health" ? "GET, OPTIONS" : "POST, OPTIONS");
        throw new AppError(405, "METHOD_NOT_ALLOWED", "Method not allowed.");
      }
      throw new AppError(404, "NOT_FOUND", "Route not found.");
    } catch (error) {
      const { status, body } = publicError(error);
      sendJson(response, status, { requestId, ...body });
      if (status >= 500) {
        console.error(`[${requestId}] request failed`, error);
      }
    } finally {
      const method = request.method ?? "UNKNOWN";
      const path = String(request.url ?? "/").split("?", 1)[0];
      console.info(`[${requestId}] ${method} ${path} ${response.statusCode} ${Date.now() - startedAt}ms`);
    }
  });
}

export { detectedImageMimeType, normalizeImageInput, readJsonBody };
