import { findUser } from './users.repository';

/** What every member of a team may see about the others. */
export async function getMember(id: string) {
  const user = await findUser(id);
  if (!user) return null;
  return { ...user, displayName: `${user.name}, ${user.jobTitle}` };
}
