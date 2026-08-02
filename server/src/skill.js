import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { AppError } from "./errors.js";

const bundledPath = fileURLToPath(
  new URL("../resources/bet-slip-transcription.SKILL.md", import.meta.url)
);
const projectPath = fileURLToPath(
  new URL("../../resources/bet-slip-transcription.SKILL.md", import.meta.url)
);

let cachedPath = "";
let cachedRules;

export async function loadSkillRules(explicitPath = "") {
  const candidates = [...new Set([explicitPath, bundledPath, projectPath].filter(Boolean))];

  if (cachedRules && candidates.includes(cachedPath)) {
    return { path: cachedPath, rules: cachedRules };
  }

  for (const candidate of candidates) {
    try {
      const rules = await readFile(candidate, "utf8");
      if (rules.trim().length < 100) continue;
      cachedPath = candidate;
      cachedRules = rules;
      return { path: candidate, rules };
    } catch (error) {
      if (error?.code !== "ENOENT") {
        throw new AppError(500, "SKILL_READ_FAILED", "The transcription rules could not be read.", {
          cause: error,
          expose: false
        });
      }
    }
  }

  throw new AppError(
    500,
    "SKILL_NOT_FOUND",
    "The bundled transcription skill is missing.",
    { expose: false }
  );
}

export function clearSkillCacheForTests() {
  cachedPath = "";
  cachedRules = undefined;
}

export const defaultSkillPath = bundledPath;
