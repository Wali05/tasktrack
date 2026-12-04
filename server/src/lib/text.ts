// Control characters other than tab/newline (C0, DEL, C1) plus bidi overrides/isolates
// and zero-width characters, which can hide or reorder text when displayed.
const UNSAFE_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F​-‏‪-‮⁦-⁩﻿]/g;

/** Single-line text: unsafe characters removed, all whitespace (incl. newlines) collapsed. */
export function normalizeInline(value: string): string {
  return value.replace(UNSAFE_CHARS, "").replace(/\s+/g, " ").trim();
}

/** Multi-line text: unsafe characters removed, line endings normalised, runs of blank lines collapsed. */
export function normalizeMultiline(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    .replace(UNSAFE_CHARS, "")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Truncates to at most `max` characters, preferring a word boundary, ending with "…". */
export function truncateAtWord(value: string, max: number): string {
  if (value.length <= max) return value;
  let cut = value.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  if (lastSpace >= max * 0.6) cut = cut.slice(0, lastSpace);
  return `${cut.replace(/[\s,;:.\-–—]+$/, "")}…`;
}

/** Keeps the text as typed (spacing, line breaks) but removes unsafe characters and outer whitespace. */
export function stripUnsafe(value: string): string {
  return value.replace(/\r\n?/g, "\n").replace(UNSAFE_CHARS, "").trim();
}
