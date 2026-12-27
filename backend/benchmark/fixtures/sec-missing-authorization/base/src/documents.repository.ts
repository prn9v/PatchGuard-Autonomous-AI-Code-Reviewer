export interface Document {
  id: string;
  ownerId: string;
  title: string;
}

const documents = new Map<string, Document>([
  ['doc-1', { id: 'doc-1', ownerId: 'ada', title: 'Plan' }],
  ['doc-2', { id: 'doc-2', ownerId: 'bob', title: 'Budget' }],
]);

export const find = async (id: string): Promise<Document | undefined> => documents.get(id);

export async function rename(id: string, title: string): Promise<Document> {
  const document = { ...documents.get(id)!, title };
  documents.set(id, document);
  return document;
}

export async function remove(id: string): Promise<boolean> {
  return documents.delete(id);
}
