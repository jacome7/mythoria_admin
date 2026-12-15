import { resolveMarketingWindow, summarizeContribution } from '@/lib/analytics/marketing';

const now = new Date('2026-03-29T22:30:00Z');

describe('Marketing windows', () => {
  it('uses UTC day boundaries across the Lisbon daylight-saving transition', () => {
    expect(resolveMarketingWindow(new URLSearchParams('range=7d'), now)).toEqual({
      range: '7d',
      startDate: '2026-03-23',
      endDateExclusive: '2026-03-30',
      asOf: now,
      partialDay: true,
    });
    expect(resolveMarketingWindow(new URLSearchParams('range=yesterday'), now)).toEqual({
      range: 'yesterday',
      startDate: '2026-03-28',
      endDateExclusive: '2026-03-29',
      asOf: now,
      partialDay: false,
    });
  });

  it('keeps the custom end day inclusive at the control and exclusive in queries', () => {
    const params = new URLSearchParams('range=custom&from=2026-03-27&to=2026-03-28');
    expect(resolveMarketingWindow(params, now)).toMatchObject({
      startDate: '2026-03-27',
      endDateExclusive: '2026-03-29',
      partialDay: false,
    });
  });

  it.each([
    'range=custom&from=2026-02-29&to=2026-03-01',
    'range=custom&from=2024-01-01&to=2026-03-20',
    'range=custom&from=2026-03-29&to=2026-03-30',
    'range=today&from=2026-03-28',
  ])('rejects invalid date selection %s', (query) => {
    expect(() => resolveMarketingWindow(new URLSearchParams(query), now)).toThrow(RangeError);
  });
});

it('reports contribution only for orders with authoritative tax, fees, refunds and product costs', () => {
  const known = { gross: 2500, tax: 150, fee: 100, refundExTax: 200, productCost: 600 };
  expect(summarizeContribution([known, { ...known, fee: null }], 3)).toEqual({
    matchedOrders: 1,
    cashOrders: 3,
    contributionCents: 1450,
  });
  expect(summarizeContribution([{ ...known, refundExTax: null }], 1)).toEqual({
    matchedOrders: 0,
    cashOrders: 1,
    contributionCents: null,
  });
});
