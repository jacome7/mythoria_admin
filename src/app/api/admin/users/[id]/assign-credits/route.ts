import { authenticateAdmin } from '@/lib/api-helpers';
export async function POST() {
  const actor = await authenticateAdmin();
  if ('error' in actor) return actor.error;
  return Response.json(
    { error: 'Credit assignments are retired. Use Add balance on the customer page.' },
    { status: 410 },
  );
}
