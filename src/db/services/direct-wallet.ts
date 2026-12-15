import { sql } from 'drizzle-orm';
import { getMythoriaDb } from '@/db';

export async function getUserEuroBalanceCents(authorId: string): Promise<number> {
  const { rows } = await getMythoriaDb().execute<{ balanceCents: number }>(sql`
    SELECT balance_cents AS "balanceCents"
    FROM direct_wallets
    WHERE author_id = ${authorId}
  `);
  return rows[0]?.balanceCents ?? 0;
}
