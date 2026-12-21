import { DEFAULT_LEVELS, type PriorityLevel } from "./levels";

/** The frontmatter key the plugin takes over (matched case-insensitively, like Obsidian does). */
export const PROPERTY_NAME = "priority";

export interface PriorityPropertySettings {
  levels: PriorityLevel[];
}

export const DEFAULT_SETTINGS: PriorityPropertySettings = {
  levels: DEFAULT_LEVELS.map((level) => ({ ...level })),
};
