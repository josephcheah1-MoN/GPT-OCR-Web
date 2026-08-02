import { createBetSlipServer } from "./app.js";
import { loadConfig } from "./config.js";

let config;
try {
  config = loadConfig();
} catch (error) {
  console.error("Invalid server configuration:", error.message);
  process.exitCode = 1;
}

if (config) {
  const server = createBetSlipServer({ config });
  server.listen(config.port, config.host, () => {
    console.info(
      `Bet Slip Transcription server listening on http://${config.host}:${config.port} (${config.mockOpenAI ? "mock" : config.model})`
    );
  });

  const shutDown = (signal) => {
    console.info(`${signal} received; closing the server.`);
    server.close((error) => {
      if (error) {
        console.error("Server shutdown failed:", error);
        process.exitCode = 1;
      }
    });
  };
  process.once("SIGINT", () => shutDown("SIGINT"));
  process.once("SIGTERM", () => shutDown("SIGTERM"));
}
