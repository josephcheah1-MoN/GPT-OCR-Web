# Bet Slip Transcription Server

Small Node.js ESM service for the mobile app. It uses only Node's built-in runtime APIs. Node 20.11 or newer is required.

## Run

PowerShell configuration for a custom API client:

```powershell
$env:OPENAI_API_KEY = "your-key"
npm start
```

Leave `APP_TOKEN` unset when using the bundled mobile MVP on a private LAN; that client intentionally does not embed or transmit a shared secret. A custom client may set `APP_TOKEN` and send it as described below. For an internet-facing mobile service, implement real per-user authentication instead of embedding this shared token in the app.

Offline UI/demo mode (no OpenAI request and no API key required):

```powershell
$env:MOCK_OPENAI = "true"
npm start
```

The default address is `http://0.0.0.0:8787`. This service intentionally does not auto-load `.env`; inject environment variables through the shell or hosting platform. `OPENAI_MODEL` defaults to `gpt-5.6-terra` and `PORT` defaults to `8787`.

Other settings are documented in `.env.example`. `BET_SLIP_SKILL_PATH` can override the bundled rules file, but the default is `resources/bet-slip-transcription.SKILL.md` inside this server.

## API

`GET /health` returns liveness/readiness, model, mock-mode, rule-file, and authentication state without exposing secrets.

`POST /api/transcribe` accepts JSON:

```json
{
  "slipType": "A02",
  "mimeType": "image/jpeg",
  "imageBase64": "/9j/4AAQSk..."
}
```

`slipType` is one of `A02`, `N90`, `H591`, or `P141`. JPEG, PNG, WebP, and GIF are accepted. A complete `data:image/...;base64,...` URL is also accepted when its MIME type agrees with `mimeType`.

When `APP_TOKEN` is configured, send either `Authorization: Bearer <token>` or `x-app-token: <token>`. Health remains public. A successful transcription returns HTTP 200 even when validation fails, because the text is still useful for manual correction:

```json
{
  "requestId": "...",
  "slipType": "P141",
  "text": "...",
  "columns": ["..."],
  "observedColumnTotals": [{ "first": 68, "second": 70 }],
  "observedPageTotal": { "first": 380, "second": 614 },
  "uncertainties": [],
  "validation": {
    "ok": true,
    "status": "passed",
    "warnings": [],
    "issues": [],
    "uniformMultiplier": 2
  },
  "mock": false,
  "model": "gpt-5.6-terra"
}
```

Validation status is `passed`, `warning`, or `failed`. N90 compares calculated per-number stake sums with observed column/page totals. P141 additionally weights every `r` number by its unique permutation count and verifies one integer multiplier across all columns. A02 and H591 receive token, suffix, and format checks.

## Test

```powershell
npm test
```

For an internet-facing deployment, use HTTPS, set `APP_TOKEN` and a restrictive `ALLOWED_ORIGIN`, keep the OpenAI key only on this server, and add provider-level rate limiting. Never ship either server secret in a public mobile binary.
