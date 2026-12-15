import { NextResponse } from 'next/server';
import { authenticateAdmin, proxyToNotificationEngine } from '@/lib/api-helpers';
import { campaignService } from '@/db/services/campaigns';
import { RetiredCampaignOfferError } from '@/lib/campaigns/retired-credit-offers';

interface RouteParams {
  params: Promise<{ id: string }>;
}

/**
 * POST /api/email-campaigns/[id]/send-batch
 * Trigger a manual batch send for a single campaign.
 * Proxied to notification engine.
 */
export async function POST(_request: Request, { params }: RouteParams) {
  try {
    const result = await authenticateAdmin();
    if ('error' in result) return result.error;

    const { id } = await params;
    await campaignService.assertCurrentPaymentCopy(id);

    return proxyToNotificationEngine(`/internal/campaigns/${id}/send-batch`, {
      method: 'POST',
      body: { requestedBy: result.email },
    });
  } catch (error) {
    if (error instanceof RetiredCampaignOfferError)
      return NextResponse.json({ error: error.message }, { status: 409 });
    console.error('Error triggering campaign batch send:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
