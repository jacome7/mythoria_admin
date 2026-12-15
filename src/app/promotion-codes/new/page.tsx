'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { EuroPromotionForm } from '@/components/EuroPromotionForm';
import { useAdminAuth } from '@/lib/hooks/useAdminAuth';

export default function NewEuroPromotion() {
  const { session, loading } = useAdminAuth();
  const router = useRouter();
  if (loading) return <p className="p-8">Loading…</p>;
  if (!session?.user) return null;
  return (
    <main className="container mx-auto px-4 py-8 space-y-5">
      <Link className="link" href="/promotion-codes">
        Promotion codes
      </Link>
      <h1 className="text-3xl font-bold">New euro promotion</h1>
      <EuroPromotionForm
        onSaved={(code) => router.push('/promotion-codes/' + code.promotionCodeId)}
        onCancel={() => router.push('/promotion-codes')}
      />
    </main>
  );
}
