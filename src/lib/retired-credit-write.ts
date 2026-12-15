import { authenticateAdmin } from '@/lib/api-helpers';

export async function retiredCreditWrite() {
  const admin = await authenticateAdmin();
  if ('error' in admin) return admin.error;
  return Response.json(
    {
      error:
        'Legacy credit management has ended. Open Direct payments for euro prices and adjustments.',
      directPaymentsPath: '/revenue/payments',
    },
    { status: 410 },
  );
}
