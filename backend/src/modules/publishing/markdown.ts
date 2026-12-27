const ZERO_WIDTH = '\u200b';

/**
 * Makes text from a model safe to post under PatchGuard's name: it cannot
 * mention people, link other issues, load images or add HTML. Code keeps its
 * exact characters, because GitHub does not interpret them there.
 */
export function neutralize(text: string): string {
  const fences = text.match(/^ {0,3}(`{3,}|~{3,}).*$/gm) ?? [];
  const closed = fences.length % 2 === 0 ? text : `${text}\n${/`{3,}|~{3,}/.exec(fences.at(-1)!)![0]}`;
  return closed
    .split(/(^ {0,3}```[\s\S]*?^ {0,3}```[ \t]*$|`[^`\n]+`)/gm)
    .map((part, index) => (index % 2 === 1 ? part : neutralizeProse(part)))
    .join('');
}

const neutralizeProse = (text: string): string =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/@(?=[\w-])/g, `@${ZERO_WIDTH}`)
    .replace(/#(?=\d)/g, `#${ZERO_WIDTH}`)
    .replace(/\bGH-(?=\d)/gi, (match) => `${match}${ZERO_WIDTH}`)
    .replace(/\]\(/g, `]${ZERO_WIDTH}(`)
    .replace(/\bhttps?:\/\//gi, (match) => match.replace('://', `:${ZERO_WIDTH}//`));

/** One line, for headings. */
export const inline = (text: string): string => neutralize(text.replace(/`/g, "'").replace(/\s+/g, ' ').trim());

/** A code block that its content cannot end. */
export function codeBlock(content: string, language = ''): string {
  const longest = Math.max(2, ...(content.match(/`+/g) ?? []).map(({ length }) => length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}${language}\n${content}\n${fence}`;
}

export const codeSpan = (text: string): string => `\`${text.replace(/[`\r\n]/g, ' ')}\``;
