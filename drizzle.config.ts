import { defineConfig } from 'drizzle-kit';
import { getMultiDatabaseConfig } from './src/lib/database-config';

// Load environment variables
import * as dotenv from 'dotenv';
dotenv.config({ path: '.env.local' });

// Get database configuration
const config = getMultiDatabaseConfig();

export default defineConfig({
  schema: [
    './src/db/schema/marketing-daily.ts',
    './src/db/schema/auth.ts',
    './src/db/schema/tickets.ts',
    './src/db/schema/managers.ts',
    './src/db/schema/referral-rbac.ts',
    './src/db/schema/survey-rbac.ts',
    './src/db/schema/admin-audit.ts',
    './src/db/schema/staff-print-destinations.ts',
    './src/db/schema/campaigns.ts',
  ],
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    host: config.backoffice.host,
    port: config.backoffice.port,
    user: config.backoffice.user,
    password: config.backoffice.password,
    database: config.backoffice.database,
    ssl: config.backoffice.ssl as boolean,
  },
});
