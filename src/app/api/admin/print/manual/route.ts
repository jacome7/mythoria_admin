import { hasTrustedAdminOrigin } from '@/lib/admin-request-origin';
import { authenticateAdmin } from '@/lib/api-helpers';

export async function POST(request: Request) {
  const actor = await authenticateAdmin();
  if ('error' in actor) return actor.error;
  if (!hasTrustedAdminOrigin(request)) {
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  }
  return Response.json(
    { error: 'Reload the print ticket, select a printer, and preview the email before sending.' },
    { status: 410 },
  );
}
