/** @jest-environment node */
import { NextResponse } from 'next/server';
import { POST as confirmTicket } from '@/app/api/tickets/[id]/actions/route';
import { POST as createCreditPackage } from '@/app/api/credit-packages/route';
import { POST as toggleCreditPackage } from '@/app/api/credit-packages/[id]/toggle/route';
import {
  PUT as updateCreditPackage,
  DELETE as deleteCreditPackage,
} from '@/app/api/credit-packages/[id]/route';
import { POST as createServicePrice } from '@/app/api/services/route';
import { PUT as updateServicePrice } from '@/app/api/services/[id]/route';
import { POST as createPromotionCode } from '@/app/api/admin/promotion-codes/route';
import { POST as togglePromotionCode } from '@/app/api/admin/promotion-codes/[id]/toggle/route';
import {
  PUT as updatePromotionCode,
  DELETE as deletePromotionCode,
} from '@/app/api/admin/promotion-codes/[id]/route';
import { authenticateAdmin } from '@/lib/api-helpers';
import { TicketService } from '@/lib/ticketing/service';

jest.mock('@/lib/api-helpers', () => ({ authenticateAdmin: jest.fn() }));
jest.mock('@/db/services', () => ({ adminService: {} }));
jest.mock('@/lib/ticketing/service', () => ({
  TicketService: { getTicketById: jest.fn() },
}));

const confirmation = () =>
  confirmTicket(
    new Request('https://admin.mythoria.pt/api/tickets/legacy-ticket/actions', {
      method: 'POST',
      body: JSON.stringify({ action: 'confirmPayment' }),
    }),
    { params: Promise.resolve({ id: 'legacy-ticket' }) },
  );

const retiredWrites = [
  ['create credit package', createCreditPackage],
  ['update credit package', updateCreditPackage],
  ['delete credit package', deleteCreditPackage],
  ['toggle credit package', toggleCreditPackage],
  ['create credit-priced service', createServicePrice],
  ['update credit-priced service', updateServicePrice],
  ['create credit promotion code', createPromotionCode],
  ['update credit promotion code', updatePromotionCode],
  ['delete credit promotion code', deletePromotionCode],
  ['toggle credit promotion code', togglePromotionCode],
  ['confirm legacy MB Way payment', confirmation],
] as const;

it.each(retiredWrites)('requires Admin authentication to attempt %s', async (_label, write) => {
  jest.mocked(authenticateAdmin).mockResolvedValue({
    error: NextResponse.json({ error: 'Unauthenticated' }, { status: 401 }),
  });

  expect((await write()).status).toBe(401);
});

it.each(retiredWrites)('unconditionally retires %s', async (_label, write) => {
  const env = jest.replaceProperty(process, 'env', {
    ...process.env,
    DIRECT_PAYMENTS_ENABLED: 'false',
  });
  jest.mocked(authenticateAdmin).mockResolvedValue({ email: 'admin@mythoria.pt' });

  try {
    const response = await write();
    expect(response.status).toBe(410);
    await expect(response.json()).resolves.toMatchObject({
      directPaymentsPath: '/revenue/payments',
    });
    expect(TicketService.getTicketById).not.toHaveBeenCalled();
  } finally {
    env.restore();
  }
});
