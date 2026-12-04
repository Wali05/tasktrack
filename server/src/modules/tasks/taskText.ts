import { normalizeInline, normalizeMultiline, truncateAtWord } from "../../lib/text.js";
import { LIMITS } from "./tasks.schemas.js";

/** Max title length for suggestions: shorter than the stored cap so titles stay scannable. */
export const SUGGESTED_TITLE_MAX = 80;

/**
 * Deterministic, AI-free tidy-up of the raw input: the first sentence or line becomes
 * the title (capitalised, no trailing period, truncated at a word boundary); the full
 * input becomes the description when it says more than the title does.
 */
export function tidyInput(raw: string): { title: string; description: string | null } {
  const multiline = normalizeMultiline(raw);
  const firstLine = multiline.split("\n")[0] ?? "";
  const firstSentence = normalizeInline(firstLine.split(/(?<=[.!?])\s+/)[0] ?? firstLine);

  let title = truncateAtWord(firstSentence.replace(/[.!?;:,\s]+$/, ""), SUGGESTED_TITLE_MAX);
  title = title.charAt(0).toLocaleUpperCase() + title.slice(1);
  if (title === "") title = "Untitled task";

  const rest = normalizeInline(multiline);
  const saysMore = rest.replace(/[.!?;:,\s]+$/, "").toLowerCase() !== title.toLowerCase();
  const description = saysMore ? truncateAtWord(multiline, LIMITS.description) : null;

  return { title, description };
}
