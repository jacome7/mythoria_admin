import { retiredCreditWrite } from '@/lib/retired-credit-write';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/auth';
import { adminService } from '@/db/services';
import { ALLOWED_DOMAINS } from '@/config/auth';

import type { Session } from 'next-auth';

function ensureAdmin(session: Session | null) {
  const email = session?.user?.email;
  if (!email) return false;
  return ALLOWED_DOMAINS.some((domain) => email.endsWith(domain));
}

export async function GET(req: NextRequest) {
  try {
    const session = await auth();
    if (!ensureAdmin(session)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '50');
    const search = searchParams.get('search') || '';
    const type = searchParams.get('type') || undefined; // 'partner' | 'referral' | 'book_qr'
    const active = searchParams.get('active') || undefined; // 'true' | 'false'

    const result = await adminService.getPromotionCodes(page, limit, search, type, active);
    return NextResponse.json(result);
  } catch (e) {
    console.error('Error listing promotion codes', e);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

export const POST = retiredCreditWrite;
