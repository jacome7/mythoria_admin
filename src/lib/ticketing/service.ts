import { randomUUID } from 'node:crypto';
import { getBackofficeDb, getMythoriaDb } from '@/db';
import { printFulfillmentsRead } from '@/db/schema/print-costs';
import {
  tickets,
  ticketComments,
  ticketNotificationConfig,
  type Ticket,
  type NewTicket,
  type TicketComment,
  type NewTicketComment,
  type TicketStatus,
  type TicketPriority,
} from '@/db/schema/tickets';
import { eq, desc, sql, and, or, ilike, gte, lte, count } from 'drizzle-orm';
import type { AnalyticsAggregationRange } from '@/lib/analytics/registrations';
import { startOfUtcDay, startOfUtcMonth } from '@/lib/analytics/registrations';
import type { ResolvedStatisticsWindow } from '@/lib/analytics/statisticsWindow';
import { endOfUtcDayInclusive } from '@/lib/analytics/statisticsWindow';
import { notificationClient } from '@/lib/notifications/client';
import type { TicketMetadata } from './types';
export type { TicketMetadata } from './types';

export interface TicketsCreatedBucket {
  bucketStart: string;
  ticketsCreated: number;
}

export interface TicketsCreatedAggregation {
  range: AnalyticsAggregationRange;
  granularity: 'day' | 'month';
  startDate: string;
  endDate: string;
  buckets: TicketsCreatedBucket[];
}

// Types for service methods
export interface PaymentRequestMetadata extends TicketMetadata {
  amount?: number;
  credits?: number;
  phone?: string;
  paymentMethod?: string;
}

export interface CreateTicketData {
  userId?: string;
  category: string;
  subject: string;
  description: string;
  priority?: TicketPriority;
  metadata?: TicketMetadata;
}

export interface CreateContactTicketData {
  email: string;
  name: string;
  type: string; // 'Feature request', 'Bug', 'Story failure', etc.
  message: string;
  userId?: string;
}

export interface CreatePrintTicketData {
  storyId: string;
  userId?: string;
  shippingAddress?: Record<string, unknown>;
  printFormat?: string;
  numberOfCopies?: number;
}

interface CreateLinkedPrintTicketData {
  storyId: string;
  userId: string;
  printRequestId: string;
  printFormat: 'paperback' | 'hardcover';
  numberOfCopies: number;
  proofOnly?: { revision: string; requestedBy: string };
}

interface CreateAdminPrintTicketData {
  storyId: string;
  userId: string;
  printRequestId: string;
  printFormat: 'paperback' | 'hardcover';
  numberOfCopies: number;
  orderKind: 'staff_proof' | 'admin_order';
  bookFormat: 'premium_square' | 'standard_a5';
  requestedBy: string;
  legacyTicketId?: string;
  proofOnly?: { revision: string; requestedBy: string };
}

export interface CreatePaymentTicketData {
  amount: number;
  userId?: string;
  paymentMethod?: string;
}

export interface TicketFilters {
  status?: TicketStatus[];
  category?: string;
  priority?: TicketPriority;
  search?: string;
  page?: number;
  limit?: number;
}

export interface TicketWithComments {
  id: string;
  userId: string | null;
  category: string;
  subject: string;
  description: string;
  status: TicketStatus;
  priority: TicketPriority;
  metadata: unknown;
  createdAt: Date;
  updatedAt: Date;
  resolvedAt: Date | null;
  comments: TicketComment[];
  author?: {
    id: string;
    name: string;
    email: string;
    phone?: string;
  } | null;
}

export class LegacyPrintConflict extends Error {}

export class TicketService {
  /**
   * Generate ticket number from UUID - extract 4 digits after first dash
   */
  static getTicketNumber(ticketId: string): string {
    const parts = ticketId.split('-');
    if (parts.length >= 2) {
      return parts[1].toUpperCase();
    }
    // Fallback to original logic if UUID format is unexpected
    return ticketId.replace(/-/g, '').substring(0, 8).toUpperCase();
  }

  /**
   * Format display subject for MB Way payment tickets
   */
  static getDisplaySubject(ticket: Ticket): string {
    // For MB Way payment requests, format the subject with ticket number
    if (ticket.category === 'payment_request') {
      const metadata = (ticket.metadata as PaymentRequestMetadata) || {};
      const amount = metadata.amount;
      const credits = metadata.credits;
      const phone = metadata.phone;

      if (amount && credits && phone) {
        const ticketNumber = this.getTicketNumber(ticket.id);
        return `Legacy MB Way request (${ticketNumber}) · ${amount}€ · ${credits} historical credits · requested by ${phone}`;
      }
    }

    // For other tickets, return the original subject
    return ticket.subject;
  }

  /**
   * Lookup author by userId or email in mythoria database
   */
  private static async findAuthor(
    userId?: string | null,
    email?: string | null,
  ): Promise<{
    authorId: string;
    displayName: string;
    email: string;
    mobilePhone: string | null;
  } | null> {
    try {
      const { getMythoriaDb } = await import('@/db');
      const mythoriaDb = getMythoriaDb();
      const { authors } = await import('@/db/schema/authors');
      const { sql, eq } = await import('drizzle-orm');

      if (userId) {
        const [user] = await mythoriaDb
          .select({
            authorId: authors.authorId,
            displayName: authors.displayName,
            email: authors.email,
            mobilePhone: authors.mobilePhone,
          })
          .from(authors)
          .where(eq(authors.authorId, userId))
          .limit(1);

        if (user) {
          return user;
        }
      }

      if (email && email.trim()) {
        const [user] = await mythoriaDb
          .select({
            authorId: authors.authorId,
            displayName: authors.displayName,
            email: authors.email,
            mobilePhone: authors.mobilePhone,
          })
          .from(authors)
          .where(sql`lower(${authors.email}) = lower(${email.trim()})`)
          .limit(1);

        if (user) {
          return user;
        }
      }

      return null;
    } catch (error) {
      console.error('Failed to find author in mythoria database:', error);
      return null;
    }
  }

  /**
   * Create a new ticket
   */
  static async createTicket(data: CreateTicketData): Promise<Ticket> {
    const db = getBackofficeDb();

    let userId = data.userId || null;
    const emailToLookup = data.metadata?.author?.email || data.metadata?.email;
    if (!userId && emailToLookup) {
      const authorRecord = await this.findAuthor(null, emailToLookup);
      if (authorRecord) {
        userId = authorRecord.authorId;
      }
    }

    const metadata = data.metadata ? { ...data.metadata } : null;
    if (userId && metadata?.author) {
      metadata.author = { ...metadata.author, id: userId };
    }

    const newTicket: NewTicket = {
      userId,
      category: data.category,
      subject: data.subject,
      description: data.description,
      priority: data.priority || 'medium',
      metadata,
      status: 'open',
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const [ticket] = await db.insert(tickets).values(newTicket).returning();

    // Trigger notification
    await this.triggerNotification(ticket.id, 'created');

    return { ...ticket, metadata: metadata || null } as Ticket;
  }

  /**
   * Create ticket from contact form
   */
  static async createContactTicket(data: CreateContactTicketData): Promise<Ticket> {
    const type = /^(?:credits|buy[_ ]credits|balance and payments)$/i.test(data.type.trim())
      ? 'Balance and payments'
      : data.type;
    return this.createTicket({
      userId: data.userId,
      category: 'contact',
      subject: `Contact: ${type}`,
      description: data.message,
      metadata: {
        contactType: type,
        email: data.email,
        name: data.name,
        author: {
          id: data.userId,
          email: data.email,
          name: data.name,
        },
      },
    });
  }

  /**
   * Create ticket from print request
   */
  static async createPrintTicket(data: CreatePrintTicketData): Promise<Ticket> {
    return this.createTicket({
      userId: data.userId,
      category: 'print_request',
      subject: `Print Request for Story ${data.storyId}`,
      description: `User requested print for story ID: ${data.storyId}`,
      metadata: {
        storyId: data.storyId,
        shippingAddress: data.shippingAddress,
        printFormat: data.printFormat || 'standard',
        numberOfCopies: data.numberOfCopies ?? 1,
      },
    });
  }

  static async createLinkedPrintTicket(data: CreateLinkedPrintTicketData): Promise<Ticket> {
    const db = getBackofficeDb();
    return db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${data.printRequestId}, 0))`,
      );
      const [existing] = await tx
        .select()
        .from(tickets)
        .where(
          and(
            eq(tickets.category, 'print_request'),
            sql`${tickets.metadata}->>'printRequestId' = ${data.printRequestId}`,
          ),
        )
        .limit(1);
      if (existing) {
        const metadata = existing.metadata as TicketMetadata | null;
        if (
          metadata?.storyId !== data.storyId ||
          existing.userId !== (data.proofOnly ? null : data.userId) ||
          metadata.proofOnly?.revision !== data.proofOnly?.revision
        ) {
          throw new Error('Print request is linked to a different ticket owner or story');
        }
        return existing;
      }
      // Fulfillment owns the customer proof email and the frozen shipping address.
      const [ticket] = await tx
        .insert(tickets)
        .values({
          userId: data.proofOnly ? null : data.userId,
          category: 'print_request',
          subject: data.proofOnly
            ? `Staff print proof for story ${data.storyId}`
            : `Print Request for Story ${data.storyId}`,
          description: data.proofOnly
            ? `Staff requested one square hardcover proof of revision ${data.proofOnly.revision}.`
            : `User requested print for story ID: ${data.storyId}`,
          metadata: {
            printRequestId: data.printRequestId,
            storyId: data.storyId,
            printFormat: data.printFormat,
            numberOfCopies: data.numberOfCopies,
            ...(data.proofOnly ? { proofOnly: data.proofOnly } : {}),
          },
        })
        .returning();
      return ticket;
    });
  }

  private static activeLegacyPrintMetadata(ticket: Ticket | undefined, storyId: string) {
    if (
      !ticket ||
      ticket.category !== 'print_request' ||
      !['open', 'in_progress'].includes(ticket.status)
    ) {
      throw new LegacyPrintConflict('An active legacy print ticket is required.');
    }
    const metadata = this.normalizeMetadata(ticket.metadata, true);
    if (metadata.storyId?.toLowerCase() !== storyId.toLowerCase() || metadata.printRequestId) {
      throw new LegacyPrintConflict(
        'This legacy ticket belongs to a different story or already has a print order.',
      );
    }
    return { ticket, metadata };
  }

  private static async verifyUnlinkedPrintTicket(ticketId: string) {
    const [linked] = await getMythoriaDb()
      .select({ id: printFulfillmentsRead.printRequestId })
      .from(printFulfillmentsRead)
      .where(eq(printFulfillmentsRead.ticketId, ticketId))
      .limit(1);
    if (linked) throw new LegacyPrintConflict('This ticket already has a linked print order.');
  }

  static async reserveLegacyPrintDispatch(ticketId: string, storyId: string, fingerprint: string) {
    return getBackofficeDb().transaction(async (tx) => {
      const [ticket] = await tx
        .select()
        .from(tickets)
        .where(eq(tickets.id, ticketId))
        .limit(1)
        .for('update');
      const { metadata } = this.activeLegacyPrintMetadata(ticket, storyId);
      const existing = metadata.legacyPrintDispatch;
      if (existing) {
        if (existing.fingerprint === fingerprint && existing.status === 'sent') {
          return { alreadySent: true as const };
        }
        throw new LegacyPrintConflict(
          'A legacy printer dispatch has already started. Verify its outcome on the original ticket.',
        );
      }
      await this.verifyUnlinkedPrintTicket(ticketId);
      const reservationId = randomUUID();
      await tx
        .update(tickets)
        .set({
          metadata: {
            ...metadata,
            legacyPrintDispatch: {
              reservationId,
              fingerprint,
              status: 'dispatching',
              updatedAt: new Date().toISOString(),
            },
          },
          updatedAt: new Date(),
        })
        .where(eq(tickets.id, ticketId));
      return { reservationId };
    });
  }

  static async finishLegacyPrintDispatch(
    ticketId: string,
    reservationId: string,
    status: 'sent' | 'uncertain',
  ) {
    await getBackofficeDb().transaction(async (tx) => {
      const [ticket] = await tx
        .select()
        .from(tickets)
        .where(eq(tickets.id, ticketId))
        .limit(1)
        .for('update');
      if (!ticket) return;
      const metadata = this.normalizeMetadata(ticket.metadata, true);
      const dispatch = metadata.legacyPrintDispatch;
      if (
        !dispatch ||
        dispatch.reservationId !== reservationId ||
        dispatch.status !== 'dispatching'
      )
        return;
      await tx
        .update(tickets)
        .set({
          metadata: {
            ...metadata,
            legacyPrintDispatch: { ...dispatch, status, updatedAt: new Date().toISOString() },
          },
          updatedAt: new Date(),
        })
        .where(eq(tickets.id, ticketId));
    });
  }

  static async createOrLinkAdminPrintTicket(data: CreateAdminPrintTicketData): Promise<Ticket> {
    const db = getBackofficeDb();
    return db.transaction(async (tx) => {
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtextextended(${data.printRequestId}, 0))`,
      );
      const [existing] = await tx
        .select()
        .from(tickets)
        .where(
          and(
            eq(tickets.category, 'print_request'),
            sql`${tickets.metadata}->>'printRequestId' = ${data.printRequestId}`,
          ),
        )
        .limit(1);
      if (existing) {
        const metadata = existing.metadata as TicketMetadata | null;
        if (
          metadata?.storyId !== data.storyId ||
          (data.legacyTicketId && existing.id !== data.legacyTicketId)
        ) {
          throw new LegacyPrintConflict(
            'This print request already belongs to a different ticket.',
          );
        }
        return existing;
      }

      const nextMetadata = {
        printRequestId: data.printRequestId,
        storyId: data.storyId,
        adminPrintOrder: true as const,
        orderKind: data.orderKind,
        bookFormat: data.bookFormat,
        printFormat: data.printFormat,
        numberOfCopies: data.numberOfCopies,
        requestedBy: data.requestedBy,
        ...(data.proofOnly ? { proofOnly: data.proofOnly } : {}),
      };

      if (data.legacyTicketId) {
        const [legacy] = await tx
          .select()
          .from(tickets)
          .where(eq(tickets.id, data.legacyTicketId))
          .limit(1)
          .for('update');
        const { metadata: currentMeta, ticket } = this.activeLegacyPrintMetadata(
          legacy,
          data.storyId,
        );
        if (currentMeta.legacyPrintDispatch) {
          throw new LegacyPrintConflict(
            'A legacy printer dispatch has already started. Verify its outcome on the original ticket.',
          );
        }
        await this.verifyUnlinkedPrintTicket(ticket.id);
        const [updated] = await tx
          .update(tickets)
          .set({
            metadata: { ...currentMeta, ...nextMetadata },
            updatedAt: new Date(),
          })
          .where(eq(tickets.id, ticket.id))
          .returning();
        return updated;
      }

      const [ticket] = await tx
        .insert(tickets)
        .values({
          userId: data.orderKind === 'staff_proof' ? null : data.userId,
          category: 'print_request',
          subject:
            data.orderKind === 'staff_proof'
              ? `Admin staff print proof for story ${data.storyId}`
              : `Admin Lulu print order for story ${data.storyId} (${data.numberOfCopies} ${data.printFormat})`,
          description: `Admin (${data.requestedBy}) initiated ${data.orderKind} (${data.bookFormat}, ${data.printFormat}, ${data.numberOfCopies} copy/copies) for story ${data.storyId}.`,
          metadata: nextMetadata,
        })
        .returning();
      return ticket;
    });
  }

  /**
   * Create ticket from payment request
   */
  static async createPaymentTicket(data: CreatePaymentTicketData): Promise<Ticket> {
    return this.createTicket({
      userId: data.userId,
      category: 'payment_request',
      subject: `Payment Request - €${data.amount}`,
      description: `User requested payment processing for amount: €${data.amount}`,
      metadata: {
        amount: data.amount,
        paymentMethod: data.paymentMethod,
      },
    });
  }

  /**
   * Get tickets with filtering and pagination
   */
  static async getTickets(filters: TicketFilters = {}): Promise<Ticket[]> {
    const db = getBackofficeDb();

    const {
      status = ['open', 'in_progress'],
      category,
      priority,
      search,
      page = 1,
      limit = 50,
    } = filters;

    // Build where conditions
    const conditions = [];

    if (status.length > 0) {
      conditions.push(or(...status.map((s) => eq(tickets.status, s))));
    }

    if (category) {
      conditions.push(eq(tickets.category, category));
    }

    if (priority) {
      conditions.push(eq(tickets.priority, priority));
    }

    if (search) {
      conditions.push(
        or(ilike(tickets.subject, `%${search}%`), ilike(tickets.description, `%${search}%`)),
      );
    }

    // Build the query
    const offset = (page - 1) * limit;

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    return await db
      .select()
      .from(tickets)
      .where(whereClause)
      .orderBy(desc(tickets.createdAt))
      .limit(limit)
      .offset(offset);
  }

  /**
   * Get a single ticket by ID with comments
   */
  static async getTicketById(id: string): Promise<TicketWithComments | null> {
    const db = getBackofficeDb();

    // Get ticket from backoffice database
    const [ticket] = await db.select().from(tickets).where(eq(tickets.id, id));

    if (!ticket) {
      return null;
    }

    // Get comments
    const comments = await db
      .select()
      .from(ticketComments)
      .where(eq(ticketComments.ticketId, id))
      .orderBy(ticketComments.createdAt);

    // Extract author information from metadata if available
    let metadata = this.normalizeMetadata(ticket.metadata);
    let resolvedUserId: string | null = ticket.userId || metadata.author?.id || null;
    const emailToLookup =
      metadata.author?.email ||
      metadata.email ||
      (ticket.category === 'print_request' ? metadata.enrichedUser?.email : undefined);

    const authorRecord = await this.findAuthor(resolvedUserId, emailToLookup);
    if (authorRecord) {
      if (!resolvedUserId) {
        resolvedUserId = authorRecord.authorId;
        try {
          await db.update(tickets).set({ userId: resolvedUserId }).where(eq(tickets.id, id));
        } catch (updateError) {
          console.error('Failed to backfill ticket userId:', updateError);
        }
      }
    }

    const author =
      metadata.author || authorRecord
        ? {
            id: resolvedUserId || metadata.author?.id || '',
            name: metadata.author?.name || authorRecord?.displayName || metadata.name || '',
            email: metadata.author?.email || authorRecord?.email || metadata.email || '',
            phone:
              metadata.author?.phone || metadata.phone || authorRecord?.mobilePhone || undefined,
          }
        : null;

    if (resolvedUserId && metadata.author) {
      metadata.author.id = resolvedUserId;
    }

    // Enrich print request tickets with data from mythoria database
    if (ticket.category === 'print_request') {
      metadata = await this.enrichPrintRequestMetadata(resolvedUserId, metadata);
    }

    return {
      ...ticket,
      userId: resolvedUserId,
      metadata,
      comments,
      author,
    };
  }

  /**
   * Ensure metadata is consistently represented as an object
   */
  private static normalizeMetadata(raw: unknown, forUpdate = false): TicketMetadata {
    if (raw == null) return {};
    try {
      const value: unknown = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error('Expected ticket metadata to be an object');
      }
      return value as TicketMetadata;
    } catch {
      if (forUpdate) throw new Error('Cannot update unreadable ticket metadata.');
      console.error('Could not read ticket metadata');
      return {};
    }
  }

  /**
   * Enrich print request metadata with user, story, and address details
   */
  private static async enrichPrintRequestMetadata(
    userId: string | null,
    metadata: TicketMetadata,
  ): Promise<TicketMetadata> {
    try {
      const { getMythoriaDb } = await import('@/db');
      const mythoriaDb = getMythoriaDb();
      const { authors } = await import('@/db/schema/authors');
      const { stories } = await import('@/db/schema/stories');
      const { addresses } = await import('@/db/schema/authors');

      // Enrich user data
      if (userId) {
        try {
          const [user] = await mythoriaDb
            .select({
              authorId: authors.authorId,
              email: authors.email,
              displayName: authors.displayName,
            })
            .from(authors)
            .where(eq(authors.authorId, userId))
            .limit(1);

          if (user) {
            metadata.enrichedUser = {
              userId: user.authorId,
              email: user.email,
              displayName: user.displayName,
            };
          } else {
            metadata.enrichedUser = null;
          }
        } catch (error) {
          console.error('Error fetching user details:', error);
          metadata.enrichedUser = null;
        }
      }

      // Enrich story data
      if (metadata.storyId && typeof metadata.storyId === 'string') {
        try {
          const [story] = await mythoriaDb
            .select({
              storyId: stories.storyId,
              title: stories.title,
            })
            .from(stories)
            .where(eq(stories.storyId, metadata.storyId))
            .limit(1);

          if (story) {
            metadata.enrichedStory = {
              storyId: story.storyId,
              title: story.title,
            };
          } else {
            metadata.enrichedStory = null;
          }
        } catch (error) {
          console.error('Error fetching story details:', error);
          metadata.enrichedStory = null;
        }
      }

      // Enrich address data
      if (
        !metadata.printRequestId &&
        metadata.shippingAddress &&
        typeof metadata.shippingAddress === 'object' &&
        'addressId' in metadata.shippingAddress
      ) {
        const addressId = (metadata.shippingAddress as { addressId: string }).addressId;
        try {
          const [address] = await mythoriaDb
            .select({
              addressId: addresses.addressId,
              line1: addresses.line1,
              line2: addresses.line2,
              city: addresses.city,
              stateRegion: addresses.stateRegion,
              postalCode: addresses.postalCode,
              country: addresses.country,
              phone: addresses.phone,
            })
            .from(addresses)
            .where(eq(addresses.addressId, addressId))
            .limit(1);

          if (address) {
            metadata.enrichedAddress = {
              addressId: address.addressId,
              line1: address.line1,
              line2: address.line2 || undefined,
              city: address.city,
              stateRegion: address.stateRegion || undefined,
              postalCode: address.postalCode || undefined,
              country: address.country,
              phone: address.phone || undefined,
            };
          } else {
            metadata.enrichedAddress = null;
          }
        } catch (error) {
          console.error('Error fetching address details:', error);
          metadata.enrichedAddress = null;
        }
      }

      return metadata;
    } catch (error) {
      console.error('Error enriching print request metadata:', error);
      return metadata;
    }
  }

  /**
   * Update ticket status
   */
  static async updateStatus(
    ticketId: string,
    status: TicketStatus,
    options?: { suppressNotification?: boolean },
  ): Promise<TicketWithComments | null> {
    const db = getBackofficeDb();

    const updateData: Partial<NewTicket> = {
      status,
      updatedAt: new Date(),
    };

    if (status === 'resolved' || status === 'closed') {
      updateData.resolvedAt = new Date();
    }

    const [updatedTicket] = await db
      .update(tickets)
      .set(updateData)
      .where(eq(tickets.id, ticketId))
      .returning();

    if (updatedTicket) {
      // A ticket closing does not establish that a paid print order arrived.
      // Linked fulfillment orders use their own delivery state and proof email.
      const metadata = updatedTicket.metadata as TicketMetadata | null;
      const linkedPrintOrder =
        updatedTicket.category === 'print_request' && !!metadata?.printRequestId;
      if (!options?.suppressNotification && !linkedPrintOrder) {
        await this.triggerNotification(ticketId, status);
      }

      // Return the full ticket with author information
      return await this.getTicketById(ticketId);
    }

    return null;
  }

  static async setPrintOwner(id: string, actor: string, claim: boolean) {
    return getBackofficeDb().transaction(async (tx) => {
      const [ticket] = await tx
        .select({ status: tickets.status, metadata: tickets.metadata })
        .from(tickets)
        .where(and(eq(tickets.id, id), eq(tickets.category, 'print_request')))
        .for('update');
      if (!ticket) return 'missing';
      if (ticket.status === 'resolved' || ticket.status === 'closed') return 'closed';
      const metadata = this.normalizeMetadata(ticket.metadata, true);
      const owner = actor.toLowerCase();
      if (metadata.printOwner && metadata.printOwner.toLowerCase() !== owner) return 'taken';
      if (claim === Boolean(metadata.printOwner)) return 'unchanged';
      if (claim) metadata.printOwner = owner;
      else delete metadata.printOwner;
      await tx.update(tickets).set({ metadata, updatedAt: new Date() }).where(eq(tickets.id, id));
      return 'updated';
    });
  }

  static async closeLegacyMbwayWithoutReceipt(ticketId: string, actorEmail: string) {
    return getBackofficeDb().transaction(async (tx) => {
      const match = eq(tickets.id, ticketId);
      const [ticket] = await tx.select().from(tickets).where(match).for('update');
      if (!ticket) return { error: 'Ticket not found', status: 404 } as const;
      const metadata = this.normalizeMetadata(ticket.metadata, true);
      if (ticket.category !== 'payment_request' || metadata.paymentMethod !== 'mbway')
        return {
          error: 'Action only available for legacy MB Way payment tickets',
          status: 400,
        } as const;
      if (metadata.mbwayPayment?.status === 'not_received' && ticket.status === 'closed')
        return null;
      if (
        metadata.mbwayPayment?.status === 'confirmed' ||
        ['resolved', 'closed'].includes(ticket.status)
      )
        return { error: 'This ticket has already been completed.', status: 409 } as const;
      const now = new Date();
      if (now.getTime() - ticket.createdAt.getTime() < 5 * 24 * 60 * 60 * 1000)
        return {
          error: 'Please wait 5 days before marking the payment as not received.',
          status: 400,
        } as const;
      await tx
        .update(tickets)
        .set({
          status: 'closed',
          resolvedAt: now,
          updatedAt: now,
          metadata: {
            ...metadata,
            mbwayPayment: {
              ...metadata.mbwayPayment,
              status: 'not_received',
              updatedAt: now.toISOString(),
              updatedBy: actorEmail,
              requestedAt: metadata.mbwayPayment?.requestedAt ?? metadata.requestedAt,
            },
          },
        })
        .where(match);
      return null;
    });
  }

  /** Update ticket metadata without affecting other fields. */
  static async updateMetadata(ticketId: string, metadata: TicketMetadata): Promise<void> {
    const db = getBackofficeDb();

    await db
      .update(tickets)
      .set({ metadata, updatedAt: new Date() })
      .where(eq(tickets.id, ticketId));
  }

  /**
   * Update ticket priority
   */
  static async updatePriority(
    ticketId: string,
    priority: TicketPriority,
  ): Promise<TicketWithComments | null> {
    const db = getBackofficeDb();

    const [updatedTicket] = await db
      .update(tickets)
      .set({
        priority,
        updatedAt: new Date(),
      })
      .where(eq(tickets.id, ticketId))
      .returning();

    if (updatedTicket) {
      // Return the full ticket with author information
      return await this.getTicketById(ticketId);
    }

    return null;
  }

  /**
   * Add comment to ticket
   */
  static async addComment(
    ticketId: string,
    body: string,
    authorId: string | null,
    isInternal: boolean = false,
  ): Promise<TicketComment> {
    const db = getBackofficeDb();

    const newComment: NewTicketComment = {
      ticketId,
      authorId,
      body,
      isInternal,
      createdAt: new Date(),
    };

    const [comment] = await db.insert(ticketComments).values(newComment).returning();

    // Update ticket updated_at timestamp
    await db.update(tickets).set({ updatedAt: new Date() }).where(eq(tickets.id, ticketId));

    return comment;
  }

  /**
   * Get ticket metrics for dashboard
   */
  static async getMetrics(): Promise<{
    totalTickets: number;
    openTickets: number;
    inProgressTickets: number;
    resolvedTickets: number;
    urgentTickets: number;
  }> {
    const db = getBackofficeDb();

    // Get total counts by status
    const statusCounts = await db
      .select({
        status: tickets.status,
        count: sql<number>`count(*)::int`,
      })
      .from(tickets)
      .groupBy(tickets.status);

    // Get urgent tickets count (high priority tickets)
    const urgentResult = await db
      .select({
        count: sql<number>`count(*)::int`,
      })
      .from(tickets)
      .where(eq(tickets.priority, 'high'));

    // Process results
    const statusMap = statusCounts.reduce(
      (acc, { status, count }) => {
        acc[status] = count;
        return acc;
      },
      {} as Record<string, number>,
    );

    const totalTickets = Object.values(statusMap).reduce((sum, count) => sum + count, 0);

    return {
      totalTickets,
      openTickets: statusMap.open || 0,
      inProgressTickets: statusMap.in_progress || 0,
      resolvedTickets: statusMap.resolved || 0,
      urgentTickets: urgentResult[0]?.count || 0,
    };
  }

  static async getTicketsCreatedForWindow(
    window: ResolvedStatisticsWindow,
    rangeLabel: AnalyticsAggregationRange,
  ): Promise<TicketsCreatedAggregation> {
    const db = getBackofficeDb();
    const today = startOfUtcDay(new Date());
    const toIso = (value: string | Date) => new Date(value).toISOString();

    if (window.kind === 'forever') {
      const rows = await db
        .select({
          bucketStart: sql<string>`date_trunc('month', ${tickets.createdAt})`,
          ticketsCreated: count(),
        })
        .from(tickets)
        .groupBy(sql`date_trunc('month', ${tickets.createdAt})`)
        .orderBy(sql`date_trunc('month', ${tickets.createdAt})`);

      const normalizedBuckets = rows.map((row) => ({
        bucketStart: toIso(row.bucketStart),
        ticketsCreated: Number(row.ticketsCreated) || 0,
      }));

      const defaultMonth = startOfUtcMonth(today).toISOString();
      const startDate = normalizedBuckets.length ? normalizedBuckets[0].bucketStart : defaultMonth;
      const endDate = normalizedBuckets.length
        ? normalizedBuckets[normalizedBuckets.length - 1].bucketStart
        : defaultMonth;

      return {
        range: rangeLabel,
        granularity: 'month',
        startDate,
        endDate,
        buckets: normalizedBuckets,
      };
    }

    const endBound = endOfUtcDayInclusive(window.end);
    const rows = await db
      .select({
        bucketStart: sql<string>`date_trunc('day', ${tickets.createdAt})`,
        ticketsCreated: count(),
      })
      .from(tickets)
      .where(and(gte(tickets.createdAt, window.start), lte(tickets.createdAt, endBound)))
      .groupBy(sql`date_trunc('day', ${tickets.createdAt})`)
      .orderBy(sql`date_trunc('day', ${tickets.createdAt})`);

    const normalizedBuckets = rows.map((row) => ({
      bucketStart: toIso(row.bucketStart),
      ticketsCreated: Number(row.ticketsCreated) || 0,
    }));

    return {
      range: rangeLabel,
      granularity: 'day',
      startDate: window.start.toISOString(),
      endDate: window.end.toISOString(),
      buckets: normalizedBuckets,
    };
  }

  /**
   * Seed default notification configurations
   */
  static async seedNotificationConfig(): Promise<void> {
    const db = getBackofficeDb();

    const configs = [
      {
        category: 'contact',
        ticketEvent: 'created',
        emailTemplate: 'ticket_created',
        sendToCustomer: true,
        enabled: true,
      },
      {
        category: 'contact',
        ticketEvent: 'resolved',
        emailTemplate: 'ticket_resolved',
        sendToCustomer: true,
        enabled: true,
      },
      {
        category: 'print_request',
        ticketEvent: 'created',
        emailTemplate: 'print_request_received',
        sendToCustomer: true,
        enabled: true,
      },
      {
        category: 'print_request',
        ticketEvent: 'resolved',
        emailTemplate: 'print_request_completed',
        sendToCustomer: true,
        enabled: true,
      },
      {
        category: 'payment_request',
        ticketEvent: 'created',
        emailTemplate: 'payment_request_received',
        sendToCustomer: true,
        enabled: true,
      },
    ];

    for (const config of configs) {
      await db.insert(ticketNotificationConfig).values(config).onConflictDoNothing();
    }
  }

  /**
   * Trigger notification for ticket events
   */
  private static async triggerNotification(ticketId: string, event: string): Promise<void> {
    try {
      const ticket = await this.getTicketById(ticketId);
      if (!ticket) {
        console.warn(`Ticket ${ticketId} not found for notification`);
        return;
      }

      // Get customer email and name from metadata
      const metadata = this.normalizeMetadata(ticket.metadata);
      const customerEmail = metadata.email;
      const customerName = metadata.name;

      if (!customerEmail) {
        console.log(`No customer email for ticket ${ticketId}, skipping notification`);
        return;
      }

      // Send appropriate notification based on event
      switch (event) {
        case 'created':
          await notificationClient.sendTicketCreatedNotification(
            customerEmail,
            customerName || 'Customer',
            {
              id: ticket.id.toString(),
              subject: ticket.subject,
              type: ticket.category,
              priority: ticket.priority,
              status: ticket.status,
              description: ticket.description,
              createdAt: ticket.createdAt.toISOString(),
              metadata: metadata,
            },
          );
          break;

        case 'in_progress':
        case 'resolved':
        case 'closed':
          // For status updates, we need the previous status
          await notificationClient.sendTicketStatusUpdateNotification(
            customerEmail,
            customerName || 'Customer',
            {
              id: ticket.id.toString(),
              subject: ticket.subject,
              type: ticket.category,
              priority: ticket.priority,
              status: ticket.status,
              updatedAt: ticket.updatedAt.toISOString(),
            },
            'open', // We don't track previous status, so assume it was open
          );
          break;

        default:
          console.log(`Unknown notification event: ${event}`);
      }
    } catch (error) {
      console.error(`Failed to send notification for ticket ${ticketId}:`, error);
      // Don't throw the error to avoid breaking the main ticket operation
    }
  }

  /**
   * Send notification for new comment (called from API)
   */
  static async sendCommentNotification(
    ticketId: string,
    comment: TicketComment,
    authorName: string,
  ): Promise<void> {
    try {
      const ticket = await this.getTicketById(ticketId);
      if (!ticket) {
        console.warn(`Ticket ${ticketId} not found for comment notification`);
        return;
      }

      // Skip notification for internal comments
      if (comment.isInternal) {
        return;
      }

      // Get customer email and name from metadata
      const metadata = this.normalizeMetadata(ticket.metadata);
      const customerEmail = metadata.email;
      const customerName = metadata.name;

      if (!customerEmail) {
        console.log(`No customer email for ticket ${ticketId}, skipping comment notification`);
        return;
      }

      await notificationClient.sendTicketCommentNotification(
        customerEmail,
        customerName || 'Customer',
        {
          id: ticket.id.toString(),
          subject: ticket.subject,
          type: ticket.category,
          priority: ticket.priority,
          status: ticket.status,
        },
        {
          id: comment.id.toString(),
          content: comment.body,
          authorName: authorName,
          authorType: 'admin', // Comments from the admin interface are from admins
          createdAt: comment.createdAt.toISOString(),
        },
      );
    } catch (error) {
      console.error(`Failed to send comment notification for ticket ${ticketId}:`, error);
      // Don't throw the error to avoid breaking the main comment operation
    }
  }
}
