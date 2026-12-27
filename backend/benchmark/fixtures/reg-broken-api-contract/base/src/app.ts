import { getMessages } from './api/messages';
import { loadAll } from './client/load-all';

export const showAllMessages = () => loadAll((cursor) => getMessages(cursor));
