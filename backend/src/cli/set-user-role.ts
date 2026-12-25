import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient, UserRole } from '@prisma/client';

/** Usage: npm run user:role -- person@example.com ADMIN */
async function main(): Promise<void> {
  const [email, role] = process.argv.slice(2);
  if (!email || (role !== UserRole.ADMIN && role !== UserRole.USER)) {
    throw new Error('Usage: npm run user:role -- <email> <ADMIN|USER>');
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is not set');

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    const { count } = await prisma.user.updateMany({
      where: { email: email.toLowerCase() },
      data: { role },
    });
    if (count === 0) throw new Error(`No user with the email ${email}`);
    console.log(`${email} is now ${role}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
