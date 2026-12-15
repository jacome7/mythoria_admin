import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import MarketingPage from '@/app/marketing/page';

jest.mock('@/lib/hooks/useAdminAuth', () => {
  const session = { user: { email: 'admin@example.test' } };
  return { useAdminAuth: () => ({ session, loading: false }) };
});

it('opens custom reporting dates, labels the partial UTC day and exposes missing sources', async () => {
  const originalFetch = globalThis.fetch;
  const mockFetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      window: {
        startDate: '2026-12-10',
        endDateExclusive: '2026-12-16',
        asOf: '2026-12-15T12:00:00Z',
        partialDay: true,
      },
      timezone: 'UTC',
      business: null,
      traffic: null,
      external: null,
      coverage: null,
      contribution: null,
    }),
  });
  globalThis.fetch = mockFetch;

  try {
    render(<MarketingPage />);
    expect(await screen.findByText(/current day partial/i)).toHaveTextContent('UTC');
    expect(screen.getAllByText('Unavailable').length).toBeGreaterThan(0);
    expect(screen.getByRole('columnheader', { name: 'Mature D7' })).toBeVisible();
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-10' } });
    fireEvent.change(screen.getByLabelText('Through'), { target: { value: '2026-12-15' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply dates' }));
    await waitFor(() =>
      expect(mockFetch).toHaveBeenLastCalledWith(
        '/api/admin/marketing/snapshot?range=custom&from=2026-12-10&to=2026-12-15',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ),
    );
    await screen.findByText(/current day partial/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
