export interface MessagePage {
  items: { id: number; text: string }[];
  nextCursor: number | null;
}

/** Follows the cursor until the server says that there is no further page. */
export async function loadAll(fetchPage: (cursor?: number) => Promise<unknown>): Promise<MessagePage['items']> {
  const all: MessagePage['items'] = [];
  let cursor: number | null | undefined;
  do {
    const page = (await fetchPage(cursor ?? undefined)) as MessagePage;
    all.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return all;
}
