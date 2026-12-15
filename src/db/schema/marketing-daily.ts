import { date, jsonb, pgTable, primaryKey, timestamp, varchar } from 'drizzle-orm/pg-core';
export const marketingDaily = pgTable(
  'marketing_daily',
  {
    day: date('day').notNull(),
    source: varchar('source', { length: 24 }).notNull(),
    origin: varchar('origin', { length: 10 }).notNull(),
    timezone: varchar('timezone', { length: 64 }).notNull(),
    currency: varchar('currency', { length: 3 }),
    figures: jsonb('figures').$type<Record<string, number>>().notNull(),
    refreshedAt: timestamp('refreshed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.day, t.source, t.origin] })],
);
