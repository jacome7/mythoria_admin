// Canonical environment variable manifest for Mythoria Admin Portal
// Pattern mirrors mythoria-webapp/env.manifest.ts; keep in sync conceptually but
// this file is authoritative for the admin service.
// Scopes:
//  - dev: required/present for local development (.env.local)
//  - prod: conceptually required in production deployment (Cloud Run)
//  - build: needed at image build / Next.js build phase
//  - runtime: must be provided to the running container (via --set-env-vars or secrets)
//  - public: exposed to the browser (must use NEXT_PUBLIC_ prefix)
// Notes:
//  * For secrets we rely on Cloud Build --set-secrets mapping; values should not appear in .env.production.
//  * If a var is optional we set required:false and explain defaults.
//  * Some variables (GOOGLE_CLOUD_REGION) appear in deployment config but are unused in code; flagged deprecated.

export type EnvScope = 'dev' | 'prod' | 'build' | 'runtime' | 'public';
export interface EnvVarDescriptor {
  name: string;
  required: boolean;
  scopes: EnvScope[];
  secret?: boolean;
  public?: boolean;
  default?: string;
  source?: 'secret-manager' | 'substitution' | 'inline';
  note?: string;
  deprecated?: boolean;
}

export const envManifest: EnvVarDescriptor[] = [
  {
    name: 'MARKETING_REPORTING_CONFIG',
    required: false,
    scopes: ['runtime', 'dev'],
    note: 'Read-only daily reporting job JSON configuration.',
  },
  {
    name: 'MARKETING_GOOGLE_ADS_TOKEN',
    required: false,
    scopes: ['runtime', 'dev'],
    secret: true,
    source: 'secret-manager',
  },
  {
    name: 'MARKETING_CHATGPT_ADS_KEY',
    required: false,
    scopes: ['runtime', 'dev'],
    secret: true,
    source: 'secret-manager',
  },
  {
    name: 'DIRECT_PAYMENTS_ENABLED',
    required: false,
    scopes: ['dev', 'runtime', 'prod'],
    default: 'false',
    note: 'Retire credit changes after the WebApp balance conversion.',
  },
  {
    name: 'PRINT_INTERNAL_AUDIENCE',
    required: false,
    scopes: ['runtime', 'dev', 'prod'],
    note: 'OIDC audience for the WebApp print fulfillment command API. Enable it before switching WebApp to paid print fulfillment.',
  },
  {
    name: 'PRINT_IMPERSONATE_SERVICE_ACCOUNT',
    required: false,
    scopes: ['dev'],
    note: 'Development-only print OIDC impersonation using local application default credentials. Requires permission to generate ID tokens for this service account.',
  },
  {
    name: 'BIOGRAPHER_INTERNAL_AUDIENCE',
    required: false,
    scopes: ['runtime', 'dev', 'prod'],
    note: 'OIDC audience for the WebApp Biographer operations API. Admin service account must be allowlisted by WebApp.',
  },
  {
    name: 'SURVEY_IMPERSONATE_SERVICE_ACCOUNT',
    required: false,
    scopes: ['dev'],
    note: 'Development-only survey OIDC impersonation using local ADC (same pattern as REFERRAL_IMPERSONATE_SERVICE_ACCOUNT). Ignored in production.',
  },
  {
    name: 'SURVEY_INTERNAL_AUDIENCE',
    required: false,
    scopes: ['runtime', 'dev', 'prod'],
    note: 'OIDC audience of the WebApp survey command API (POST /api/internal/surveys/command); see ../docs/SURVEYS.md.',
  },
  {
    name: 'REFERRAL_IMPERSONATE_SERVICE_ACCOUNT',
    required: false,
    scopes: ['dev'],
    note: 'Development-only referral OIDC impersonation using local ADC; requires IAM permission to generate ID tokens for this service account. Ignored in production.',
  },
  {
    name: 'REFERRAL_INTERNAL_AUDIENCE',
    required: false,
    scopes: ['runtime', 'dev', 'prod'],
    note: 'Referral v1; see docs/referrals.md. Feature flags default to false.',
  },
  {
    name: 'REFERRAL_MCP_MANAGEMENT_KEY',
    required: false,
    scopes: ['runtime', 'dev', 'prod'],
    secret: true,
    note: 'Referral v1; see docs/referrals.md. Feature flags default to false.',
  },
  {
    name: 'REFERRAL_MCP_FINANCE_KEY',
    required: false,
    scopes: ['runtime', 'dev', 'prod'],
    secret: true,
    note: 'Referral v1; see docs/referrals.md. Feature flags default to false.',
  },
  {
    name: 'PRINT_SUPPORT_MCP_KEY',
    required: false,
    scopes: ['runtime', 'dev', 'prod'],
    secret: true,
    note: 'Optional dedicated Ops Center credential for customer print support. See docs/mcp.md.',
  },
  // Core environment
  {
    name: 'NODE_ENV',
    required: true,
    scopes: ['prod', 'runtime'],
    default: 'development',
    note: 'Framework provided.',
  },
  {
    name: 'NODE_VERSION',
    required: false,
    scopes: ['build'],
    default: '24.18.1',
    source: 'substitution',
    note: 'Pinned Docker build argument; not exposed to the application runtime.',
  },
  {
    name: 'PORT',
    required: false,
    scopes: ['dev', 'runtime'],
    default: '3001',
    note: 'Local dev port override.',
  },
  { name: 'NEXT_PHASE', required: false, scopes: ['build'], note: 'Next.js build phase sentinel.' },

  // Authentication (NextAuth with Google OAuth)
  {
    name: 'GOOGLE_CLIENT_ID',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    source: 'substitution',
    note: 'Google OAuth client id; build scope not enforced (server-only usage).',
  },
  {
    name: 'GOOGLE_CLIENT_SECRET',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    secret: true,
    source: 'secret-manager',
    note: 'Secret for Google OAuth; injected via Secret Manager in prod; required in .env.local for local sign-in.',
  },
  {
    name: 'AUTH_SECRET',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    secret: true,
    source: 'secret-manager',
    note: 'NextAuth secret for JWT/session encryption; required in .env.local for local dev.',
  },
  {
    name: 'NEXTAUTH_URL',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'http://localhost:3001',
    source: 'substitution',
    note: 'Base URL for NextAuth callbacks (also duplicated as AUTH_URL).',
  },
  {
    name: 'AUTH_URL',
    required: false,
    scopes: ['prod', 'runtime', 'dev'],
    note: 'Legacy alias for NEXTAUTH_URL referenced in debug route.',
  },

  // Public facing (rare for admin - only admin base and app base for story links)
  {
    name: 'NEXT_PUBLIC_TTS_PROVIDER',
    required: false,
    scopes: ['build', 'public', 'dev'],
    default: 'google-genai',
    note: 'Audiobook voice list provider (google-genai | openai); mirrors the webapp. Inlined at build time.',
  },
  {
    name: 'NEXT_PUBLIC_ADMIN_URL',
    required: false,
    scopes: ['prod', 'build', 'public', 'dev'],
    default: 'http://localhost:3001',
    note: 'Used in sign-in UI for constructing links.',
  },
  {
    name: 'NEXT_PUBLIC_APP_URL',
    required: false,
    scopes: ['prod', 'build', 'public', 'dev'],
    default: 'https://mythoria.pt',
    note: 'Used to build links back to main app (AdminStoryReader component).',
  },

  {
    name: 'NEXT_PUBLIC_GA_MEASUREMENT_ID',
    required: true,
    scopes: ['prod', 'runtime', 'public'],
    source: 'secret-manager',
    note: 'Analytics measurement ID; injected at Cloud Run runtime via Secret Manager (see cloudbuild --set-secrets), not as a Docker build arg.',
  },
  {
    name: 'GOOGLE_ANALYTICS_API_SECRET',
    required: true,
    scopes: ['prod', 'runtime'],
    secret: true,
    source: 'secret-manager',
    note: 'Required for server-side Measurement Protocol events.',
  },
  // Databases (connection details shared across three logical DBs)
  {
    name: 'DB_HOST',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    secret: true,
    source: 'secret-manager',
    note: 'Primary Cloud SQL host / private IP.',
  },
  {
    name: 'DB_PORT',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    default: '5432',
    source: 'substitution',
  },
  {
    name: 'DB_USER',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    secret: true,
    source: 'secret-manager',
  },
  {
    name: 'DB_PASSWORD',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    secret: true,
    source: 'secret-manager',
  },
  {
    name: 'DB_MAX_CONNECTIONS',
    required: false,
    scopes: ['prod', 'runtime', 'dev'],
    default: '10',
    note: 'Optional pool max size override.',
  },
  // Individual database names (non-secret, can be substitutions)
  {
    name: 'MYTHORIA_DB',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'mythoria_db',
    source: 'substitution',
    note: 'Core shared schema (read-only here).',
  },
  {
    name: 'WORKFLOWS_DB',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'workflows_db',
    source: 'substitution',
    note: 'Workflow telemetry DB (read-only here).',
  },
  {
    name: 'BACKOFFICE_DB',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'backoffice_db',
    source: 'substitution',
    note: 'Admin-owned DB (migrations in this repo).',
  },

  // Upstream service URLs & API keys
  {
    name: 'WEBAPP_URL',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'http://localhost:3000',
    source: 'substitution',
    note: 'Base URL to the public web app (health + linking).',
  },
  {
    name: 'ADMIN_URL',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'http://localhost:3001',
    source: 'substitution',
    note: 'Self URL for health / introspection.',
  },
  {
    name: 'STORY_GENERATION_WORKFLOW_URL',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'http://localhost:8080',
    source: 'substitution',
  },
  {
    name: 'STORY_GENERATION_WORKFLOW_API_KEY',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    secret: true,
    source: 'secret-manager',
    note: 'Used for server-to-server translation requests to SGW.',
  },
  {
    name: 'NOTIFICATION_ENGINE_URL',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'http://localhost:8081',
    source: 'substitution',
  },
  {
    name: 'NOTIFICATION_ENGINE_API_KEY',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    secret: true,
    source: 'secret-manager',
    note: 'Required locally when exercising mail-marketing / notification routes.',
  },
  {
    name: 'COMPANY_PHYSICAL_ADDRESS',
    required: false,
    scopes: ['prod', 'runtime', 'dev'],
    note: 'Optional company postal address available to email campaign tooling and previews.',
  },
  {
    name: 'ADMIN_API_KEY',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    secret: true,
    source: 'secret-manager',
    note: 'Internal API access protection; required in .env.local for local admin API routes.',
  },
  {
    name: 'MCP_SECRET_KEY',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    secret: true,
    source: 'secret-manager',
    note: 'Secret key required by the local and prod MCP server endpoints.',
  },

  // Pub/Sub topics
  {
    name: 'GOOGLE_CLOUD_PROJECT_ID',
    required: true,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'oceanic-beach-460916-n5',
    source: 'substitution',
  },
  {
    name: 'STORAGE_BUCKET_NAME',
    required: false,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'mythoria-generated-stories',
    source: 'substitution',
    note: 'Private GCS bucket used for fiscal document PDFs and generated story assets.',
  },
  {
    name: 'PUBSUB_TOPIC',
    required: false,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'mythoria-story-requests',
    source: 'substitution',
    note: 'Optional; defaults used if unset.',
  },
  {
    name: 'PUBSUB_AUDIOBOOK_TOPIC',
    required: false,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'mythoria-audiobook-requests',
    note: 'Optional – only if audiobook jobs are dispatched.',
  },
  {
    name: 'PUBSUB_TOPIC_PRINT',
    required: false,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'mythoria-print-requests',
    note: 'Optional print/PDF generation topic (generate-pdfs route).',
  },

  // Google Postmaster Tools API (for email deliverability monitoring)
  {
    name: 'POSTMASTER_DOMAIN',
    required: false,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'mythoria.pt',
    source: 'substitution',
    note: 'Domain to monitor via Postmaster Tools API.',
  },
  {
    name: 'POSTMASTER_SERVICE_ACCOUNT_EMAIL',
    required: false,
    scopes: ['prod', 'runtime', 'dev'],
    secret: true,
    source: 'secret-manager',
    note: 'Service account email for Postmaster API (same as Gmail service account).',
  },
  {
    name: 'POSTMASTER_SERVICE_ACCOUNT_KEY',
    required: false,
    scopes: ['prod', 'runtime', 'dev'],
    secret: true,
    source: 'secret-manager',
    note: 'Filesystem path to service account JSON (read by PostmasterClient). For Cloud Run, mount a secret as a file and set this to that path; raw JSON in env is not supported by the current client.',
  },
  {
    name: 'POSTMASTER_IMPERSONATE_EMAIL',
    required: false,
    scopes: ['prod', 'runtime', 'dev'],
    default: 'rodrigo.jacome@mythoria.pt',
    source: 'substitution',
    note: 'Email to impersonate for domain-wide delegation (must have Postmaster Tools access).',
  },

  // Deployment-only / deprecated
  {
    name: 'GOOGLE_CLOUD_REGION',
    required: false,
    scopes: ['prod'],
    default: 'europe-west9',
    note: 'Present in cloudbuild substitutions but unused in code.',
    deprecated: true,
  },
  // Legacy / deprecated variable names retained for transition (not required)
  {
    name: 'MYTHORIA_DB_NAME',
    required: false,
    scopes: ['prod'],
    default: 'mythoria_db',
    deprecated: true,
    note: 'Use MYTHORIA_DB instead.',
  },
  {
    name: 'WORKFLOWS_DB_NAME',
    required: false,
    scopes: ['prod'],
    default: 'workflows_db',
    deprecated: true,
    note: 'Use WORKFLOWS_DB instead.',
  },
  {
    name: 'BACKOFFICE_DB_NAME',
    required: false,
    scopes: ['prod'],
    default: 'backoffice_db',
    deprecated: true,
    note: 'Use BACKOFFICE_DB instead.',
  },
  {
    name: 'MYTHORIA_WEBAPP_URL',
    required: false,
    scopes: ['prod'],
    deprecated: true,
    note: 'Use WEBAPP_URL instead.',
  },
  {
    name: 'MYTHORIA_ADMIN_URL',
    required: false,
    scopes: ['prod'],
    deprecated: true,
    note: 'Use ADMIN_URL instead.',
  },
];

export function manifestByName(): Record<string, EnvVarDescriptor> {
  return Object.fromEntries(envManifest.map((d) => [d.name, d]));
}
