import { DEFAULT_LEVELS, isPriorityLevel, type PriorityLevel } from "./levels";

/** The frontmatter key the plugin takes over (matched case-insensitively, like Obsidian does). */
export const PROPERTY_NAME = "priority";

export interface PriorityPropertySettings {
  levels: PriorityLevel[];
}

export const DEFAULT_SETTINGS: PriorityPropertySettings = {
  levels: DEFAULT_LEVELS.map((level) => ({ ...level })),
};

/** Settings from saved `data.json`, falling back to the default levels unless every saved level is valid. */
export function settingsFromData(data: unknown): PriorityPropertySettings {
  const levels = (data as { levels?: unknown } | null)?.levels;
  if (Array.isArray(levels) && levels.length > 0 && levels.every(isPriorityLevel)) {
    return { levels: levels.map(({ label, color }) => ({ label, color })) };
  }
  if (levels !== undefined) console.warn("Priority Property: saved levels are invalid, using the defaults");
  return structuredClone(DEFAULT_SETTINGS);
}
