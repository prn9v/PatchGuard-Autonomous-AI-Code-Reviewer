/** The length of one stitch. Drawings scale, so only its relation to GAP matters. */
export const CELL = 10;
const GAP = 1.4;

/** The same text always gives the same bits (FNV-1a, then xorshift). */
export function bitsOf(seed: string, count: number): boolean[] {
  let state = 0x811c9dc5;
  for (const character of seed) state = Math.imul(state ^ (character.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  state ||= 1;
  return Array.from({ length: count }, () => {
    state ^= state << 13;
    state >>>= 0;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return (state & 8) !== 0;
  });
}

/** One bit for each line, the second half a mirror image of the first. */
function mirrored(seed: string, lines: number): boolean[] {
  const half = bitsOf(seed, Math.ceil(lines / 2));
  return Array.from({ length: lines }, (_, line) => half[Math.min(line, lines - 1 - line)] ?? false);
}

/**
 * Hitomezashi, a Japanese mending stitch: every line of a grid is a running stitch that starts
 * either over or under the cloth. The seed decides which. Odd sizes give symmetric patterns.
 */
export function hitomezashi(seed: string, columns: number, rows: number): string {
  const path: string[] = [];
  mirrored(`${seed}/rows`, rows + 1).forEach((over, row) => {
    for (let column = over ? 0 : 1; column < columns; column += 2) {
      path.push(`M${column * CELL + GAP} ${row * CELL}h${CELL - 2 * GAP}`);
    }
  });
  mirrored(`${seed}/columns`, columns + 1).forEach((over, column) => {
    for (let row = over ? 0 : 1; row < rows; row += 2) {
      path.push(`M${column * CELL} ${row * CELL + GAP}v${CELL - 2 * GAP}`);
    }
  });
  return path.join("");
}
