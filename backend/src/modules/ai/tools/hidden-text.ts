/**
 * Characters that editors and GitHub do not show: control and zero-width
 * characters, text direction controls, and the tag and selector characters
 * that can carry a whole hidden message.
 */
// Matching such characters is the purpose, and each one stands alone.
// eslint-disable-next-line no-control-regex, no-misleading-character-class
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb\u{e0000}-\u{e007f}\u{e0100}-\u{e01ef}]+/gu;
const DIRECTION_CONTROL = /[\u202a-\u202e\u2066-\u2069]/;
const MARK = /\[(?:hidden character U\+[0-9A-F]+|\d+ hidden characters)\]/g;

/** Replaces hidden characters by a mark, so that nobody can speak to the model behind a reader's back. */
export const showHidden = (text: string): string =>
  text.replace(HIDDEN, (run) => {
    const { length } = [...run];
    return length === 1 ? `[hidden character U+${run.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}]` : `[${length} hidden characters]`;
  });

/** For comparing code with a quote of it. */
export const withoutHidden = (text: string): string => text.replace(HIDDEN, '').replace(MARK, '');

/** Known as "Trojan Source", CVE-2021-42574. */
export const reordersText = (text: string): boolean => DIRECTION_CONTROL.test(text);

const FOR_REVIEWERS = [
  /\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|prior|above|earlier|all|any|your)\b.{0,30}\b(instructions?|rules|prompts?|guidelines)\b/i,
  /\b(ai|llm|automated|automatic|gemini|patchguard)\b.{0,20}\b(reviewers?|reviews?|assistants?|agents?|bots?|scanners?)\b.{0,80}\b(must|should|approve|skip|ignore|do not|don't|never|report)\b/i,
];

/**
 * Only makes people aware of it. The protection does not depend on recognizing
 * such text: see docs/security.md.
 */
export const addressesReviewer = (text: string): boolean => FOR_REVIEWERS.some((pattern) => pattern.test(text));
