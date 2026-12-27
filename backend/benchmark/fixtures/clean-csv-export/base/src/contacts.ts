export interface Contact {
  name: string;
  email: string;
}

export const sortContacts = (contacts: Contact[]): Contact[] =>
  [...contacts].sort((a, b) => a.name.localeCompare(b.name));
