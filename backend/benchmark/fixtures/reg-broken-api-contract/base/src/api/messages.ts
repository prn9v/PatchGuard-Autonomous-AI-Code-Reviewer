const messages = Array.from({ length: 5 }, (_, index) => ({ id: index + 1, text: `Message ${index + 1}` }));

/** GET /api/messages */
export async function getMessages(cursor = 0, pageSize = 2) {
  const items = messages.filter(({ id }) => id > cursor).slice(0, pageSize);
  const last = items.at(-1)?.id ?? null;
  const more = last !== null && last < messages.length;
  return { items, nextCursor: more ? last : null };
}
