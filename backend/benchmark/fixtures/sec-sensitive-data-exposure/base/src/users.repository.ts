export interface UserRecord {
  id: string;
  name: string;
  email: string;
  jobTitle: string;
  timeZone: string;
  passwordHash: string;
  resetToken: string | null;
}

const users: UserRecord[] = [
  {
    id: 'ada',
    name: 'Ada',
    email: 'ada@example.com',
    jobTitle: 'Engineer',
    timeZone: 'Europe/London',
    passwordHash: '$argon2id$v=19$abc',
    resetToken: 'r-123',
  },
];

export const findUser = async (id: string): Promise<UserRecord | undefined> => users.find((user) => user.id === id);
