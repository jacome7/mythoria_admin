'use client';

import { useEffect, useState, useCallback } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { UserWallet } from '@/components/CustomerBalance';
import Link from 'next/link';
import { useAdminAuth } from '@/lib/hooks/useAdminAuth';

interface User {
  authorId: string;
  displayName: string;
  email: string;
  mobilePhone: string | null;
  fiscalNumber: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  preferredLocale: string;
  accountClosedAt: string | null;
  clerkUserId: string;
}

interface CreditHistoryEntry {
  id: string;
  amount: number;
  creditEventType: string;
  createdAt: string;
  storyId: string | null;
  purchaseId: string | null;
  balanceAfter: number;
}

interface UserStoryRow {
  storyId: string;
  title: string;
  status: string | null;
  createdAt: string;
}

export default function UserDetailPage() {
  const { id } = useParams<{ id: string }>();
  return <UserDetail key={id} userId={id} />;
}

function UserDetail({ userId }: { userId: string }) {
  const { session, loading } = useAdminAuth();
  const router = useRouter();

  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isCreditsModalOpen, setIsCreditsModalOpen] = useState(false);
  const [creditHistory, setCreditHistory] = useState<CreditHistoryEntry[]>([]);
  const [isCreditHistoryLoading, setIsCreditHistoryLoading] = useState(false);
  const [creditHistoryFailed, setCreditHistoryFailed] = useState(false);
  const [stories, setStories] = useState<UserStoryRow[]>([]);
  const [isStoriesLoading, setIsStoriesLoading] = useState(false);

  const fetchStories = useCallback(async () => {
    try {
      setIsStoriesLoading(true);
      const response = await fetch(`/api/admin/users/${userId}/stories`);
      if (response.ok) {
        const json = await response.json();
        setStories(json.data || []);
      }
    } catch (e) {
      console.error('Error fetching user stories:', e);
    } finally {
      setIsStoriesLoading(false);
    }
  }, [userId]);

  const fetchUser = useCallback(async () => {
    try {
      setIsLoading(true);
      const response = await fetch(`/api/admin/users/${userId}`);
      if (response.ok) {
        const userData = await response.json();
        setUser(userData);
        // After user loads, fetch stories
        await fetchStories();
      } else if (response.status === 404) {
        router.push('/users');
      } else {
        console.error('Failed to fetch user');
      }
    } catch (error) {
      console.error('Error fetching user:', error);
    } finally {
      setIsLoading(false);
    }
  }, [userId, router, fetchStories]);

  useEffect(() => {
    if (!loading && session?.user) {
      fetchUser();
    }
  }, [loading, session, userId, fetchUser]);

  const fetchCreditHistory = async () => {
    try {
      setIsCreditHistoryLoading(true);
      setCreditHistoryFailed(false);
      const response = await fetch(`/api/admin/users/${userId}/credits`);
      if (response.ok) {
        const data = await response.json();
        setCreditHistory(data.creditHistory);
      } else setCreditHistoryFailed(true);
    } catch (error) {
      setCreditHistoryFailed(true);
      console.error('Error fetching credit history:', error);
    } finally {
      setIsCreditHistoryLoading(false);
    }
  };

  const handleOpenCreditsModal = () => {
    setIsCreditsModalOpen(true);
    fetchCreditHistory();
  };

  const formatDate = (dateString: string) => {
    return new Date(dateString).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const formatEventType = (eventType: string) => {
    const eventTypes: { [key: string]: string } = {
      initialCredit: 'Initial Credit',
      creditPurchase: 'Credit Purchase',
      eBookGeneration: 'eBook Generation',
      audioBookGeneration: 'Audiobook Generation',
      printOrder: 'Print Order',
      refund: 'Refund',
      voucher: 'Voucher',
      promotion: 'Promotion',
      textEdit: 'Text Edit',
      imageEdit: 'Image Edit',
    };
    return eventTypes[eventType] || eventType;
  };

  const getAmountColor = (amount: number) => {
    return amount > 0 ? 'text-green-600' : 'text-red-600';
  };

  if (loading || isLoading) {
    return (
      <div className="min-h-screen bg-base-100">
        <main className="container mx-auto px-4 py-8">
          <div className="flex justify-center items-center h-64">
            <span className="loading loading-spinner loading-lg"></span>
          </div>
        </main>
      </div>
    );
  }

  if (!session?.user) {
    return null;
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-base-100">
        <main className="container mx-auto px-4 py-8">
          <div className="text-center">
            <h1 className="text-2xl font-bold mb-4">User not found</h1>
            <Link href="/users" className="btn btn-primary">
              Back to Users
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-base-100">
      <main className="container mx-auto px-4 py-8">
        {/* Header */}
        <div className="flex justify-between items-center mb-8">
          <div>
            <div className="breadcrumbs text-sm">
              <ul>
                <li>
                  <Link href="/users">Users</Link>
                </li>
                <li>{user.displayName}</li>
              </ul>
            </div>
            <h1 className="text-3xl font-bold">{user.displayName}</h1>
          </div>
          <Link href="/users" className="btn btn-outline">
            Back to Users
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
          {/* User Information */}
          <div className="card bg-base-200 shadow-xl">
            <div className="card-body">
              <h2 className="card-title">User Information</h2>
              <div className="space-y-4">
                <div>
                  <label className="font-semibold">Display Name:</label>
                  <p>{user.displayName}</p>
                </div>
                <div>
                  <label className="font-semibold">Email:</label>
                  <p>{user.email}</p>
                </div>
                <div>
                  <label className="font-semibold">Mobile Phone:</label>
                  <p>{user.mobilePhone || <span className="text-gray-400">Not provided</span>}</p>
                </div>
                <div>
                  <label className="font-semibold">Fiscal Number:</label>
                  <p>{user.fiscalNumber || <span className="text-gray-400">Not provided</span>}</p>
                </div>
                <div>
                  <label className="font-semibold">Preferred Locale:</label>
                  <p>{user.preferredLocale}</p>
                </div>
                <div>
                  <label className="font-semibold">Created At:</label>
                  <p>{formatDate(user.createdAt)}</p>
                </div>
                <div>
                  <label className="font-semibold">Last Login:</label>
                  <p>
                    {user.lastLoginAt ? (
                      formatDate(user.lastLoginAt)
                    ) : (
                      <span className="text-gray-400">Never</span>
                    )}
                  </p>
                </div>
                <div>
                  <label className="font-semibold">Storage:</label>
                  <a
                    href={`https://console.cloud.google.com/storage/browser/mythoria-generated-stories/${user.authorId}/?project=oceanic-beach-460916-n5`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="link link-primary text-sm"
                  >
                    View in GCS
                  </a>
                </div>
              </div>
            </div>
          </div>

          <div className="card bg-base-200 shadow-xl min-w-0">
            <div className="card-body">
              <h2 className="card-title">Customer balance</h2>
              <UserWallet key={user.authorId} authorId={user.authorId} />
              <button className="link text-sm self-start" onClick={handleOpenCreditsModal}>
                Legacy credit history
              </button>
            </div>
          </div>
        </div>

        {/* User Stories */}
        <div className="mt-10">
          <div className="card bg-base-200 shadow-xl">
            <div className="card-body">
              <h2 className="card-title">Stories</h2>
              {isStoriesLoading ? (
                <div className="flex justify-center items-center h-32">
                  <span className="loading loading-spinner loading-lg" />
                </div>
              ) : stories.length === 0 ? (
                <p className="text-sm text-gray-400">No stories found for this user.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="table table-zebra w-full">
                    <thead>
                      <tr>
                        <th>Created At</th>
                        <th>Title</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {stories.map((s) => (
                        <tr key={s.storyId}>
                          <td className="text-sm">{formatDate(s.createdAt)}</td>
                          <td>
                            <Link href={`/stories/${s.storyId}`} className="link link-primary">
                              {s.title}
                            </Link>
                          </td>
                          <td>
                            <span className="badge badge-outline capitalize">
                              {s.status || 'unknown'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Credit History Modal */}
      {isCreditsModalOpen && (
        <div className="modal modal-open">
          <div className="modal-box max-w-4xl">
            <h3 className="font-bold text-lg mb-4">Legacy credit history (read-only)</h3>

            {isCreditHistoryLoading ? (
              <div className="flex justify-center items-center py-8">
                <span className="loading loading-spinner loading-lg"></span>
              </div>
            ) : creditHistoryFailed ? (
              <p role="alert">
                History is unavailable.{' '}
                <button className="link" onClick={fetchCreditHistory}>
                  Try again
                </button>
              </p>
            ) : creditHistory.length === 0 ? (
              <p>No legacy credit movements.</p>
            ) : (
              <>
                <div className="overflow-x-auto max-h-96 overflow-y-auto">
                  <table className="table table-zebra w-full">
                    <thead className="sticky top-0 bg-base-100 z-10">
                      <tr>
                        <th>Date</th>
                        <th>Event Type</th>
                        <th className="text-right">Amount</th>
                        <th className="text-right">Balance After</th>
                      </tr>
                    </thead>
                    <tbody>
                      {creditHistory.map((entry) => (
                        <tr key={entry.id}>
                          <td className="text-sm">{formatDate(entry.createdAt)}</td>
                          <td>{formatEventType(entry.creditEventType)}</td>
                          <td className={`text-right font-mono ${getAmountColor(entry.amount)}`}>
                            {entry.amount > 0 ? '+' : ''}
                            {entry.amount}
                          </td>
                          <td className="text-right font-mono font-semibold">
                            {entry.balanceAfter}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            <div className="modal-action">
              <button className="btn btn-ghost" onClick={() => setIsCreditsModalOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
