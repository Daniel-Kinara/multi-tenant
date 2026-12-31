CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TYPE organization_status AS ENUM ('ACTIVE', 'SUSPENDED');
CREATE TYPE member_role AS ENUM ('OWNER', 'ADMIN', 'STAFF', 'RECEPTIONIST');
CREATE TYPE booking_status AS ENUM ('HELD', 'PENDING_DEPOSIT', 'CONFIRMED', 'COMPLETED', 'NO_SHOW', 'CANCELLED', 'EXPIRED');
CREATE TYPE deposit_type AS ENUM ('FIXED', 'PERCENTAGE');
CREATE TYPE deposit_status AS ENUM ('PENDING', 'PAID', 'REFUNDED', 'FORFEITED');
CREATE TYPE delivery_status AS ENUM ('SCHEDULED', 'SENT', 'FAILED', 'CANCELLED');
CREATE TYPE outbox_status AS ENUM ('PENDING', 'SENT');

CREATE TABLE "user" (
  id text PRIMARY KEY,
  name text NOT NULL,
  email text NOT NULL,
  email_verified boolean NOT NULL DEFAULT false,
  image text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX user_email_uq ON "user" (lower(email));

CREATE TABLE "session" (
  id text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  token text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ip_address text,
  user_agent text,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE
);
CREATE INDEX session_user_id_idx ON "session" (user_id);
CREATE INDEX session_expires_at_idx ON "session" (expires_at);

CREATE TABLE "account" (
  id text PRIMARY KEY,
  account_id text NOT NULL,
  provider_id text NOT NULL,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  access_token text,
  refresh_token text,
  id_token text,
  access_token_expires_at timestamptz,
  refresh_token_expires_at timestamptz,
  scope text,
  password text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, account_id)
);
CREATE INDEX account_user_id_idx ON "account" (user_id);

CREATE TABLE verification (
  id text PRIMARY KEY,
  identifier text NOT NULL,
  value text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verification_identifier_idx ON verification (identifier);

CREATE TABLE organization (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name varchar(160) NOT NULL,
  slug varchar(63) NOT NULL UNIQUE,
  logo text,
  metadata text,
  status organization_status NOT NULL DEFAULT 'ACTIVE',
  default_timezone varchar(64) NOT NULL,
  currency varchar(3) NOT NULL DEFAULT 'USD',
  cancellation_policy text NOT NULL DEFAULT '',
  stripe_account_id text UNIQUE,
  stripe_charges_enabled boolean NOT NULL DEFAULT false,
  stripe_payouts_enabled boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT organization_slug_format_ck CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$'),
  CONSTRAINT organization_currency_ck CHECK (currency ~ '^[A-Z]{3}$')
);

-- Host resolution needs only this global directory; no booking or customer data is exposed here.
CREATE TABLE tenant_route (
  slug varchar(63) PRIMARY KEY,
  organization_id uuid NOT NULL UNIQUE REFERENCES organization(id) ON DELETE CASCADE,
  status organization_status NOT NULL,
  stripe_account_id text UNIQUE,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE member (
  id text PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  role member_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);
CREATE INDEX member_user_id_idx ON member (user_id);

CREATE TABLE user_workspace_index (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  role member_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, organization_id),
  FOREIGN KEY (organization_id, user_id) REFERENCES member(organization_id, user_id) ON DELETE CASCADE
);
CREATE INDEX user_workspace_org_idx ON user_workspace_index (organization_id);

CREATE TABLE invitation (
  id text PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  email text NOT NULL,
  role member_role NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'PENDING',
  expires_at timestamptz NOT NULL,
  inviter_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  token_hash varchar(64) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invitation_org_status_idx ON invitation (organization_id, status);

CREATE TABLE staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  display_name varchar(120) NOT NULL,
  timezone varchar(64) NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, user_id)
);
CREATE INDEX staff_org_active_idx ON staff (organization_id, active);

CREATE TABLE service (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  slug varchar(80) NOT NULL,
  name varchar(160) NOT NULL,
  description text NOT NULL DEFAULT '',
  duration_minutes integer NOT NULL,
  buffer_before_minutes integer NOT NULL DEFAULT 0,
  buffer_after_minutes integer NOT NULL DEFAULT 0,
  price_minor integer NOT NULL,
  currency varchar(3) NOT NULL,
  deposit_type deposit_type NOT NULL,
  deposit_value integer NOT NULL,
  cancellation_notice_hours integer NOT NULL DEFAULT 24,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, slug),
  UNIQUE (organization_id, id),
  CHECK (duration_minutes BETWEEN 5 AND 1440),
  CHECK (buffer_before_minutes BETWEEN 0 AND 1440 AND buffer_after_minutes BETWEEN 0 AND 1440),
  CHECK (price_minor >= 0),
  CHECK (cancellation_notice_hours BETWEEN 0 AND 8760),
  CHECK (deposit_value >= 0 AND ((deposit_type = 'FIXED' AND deposit_value <= price_minor) OR (deposit_type = 'PERCENTAGE' AND deposit_value <= 10000)))
);
CREATE INDEX service_public_catalog_idx ON service (organization_id, active, name);

CREATE TABLE staff_service (
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL,
  service_id uuid NOT NULL,
  PRIMARY KEY (staff_id, service_id),
  FOREIGN KEY (organization_id, staff_id) REFERENCES staff(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, service_id) REFERENCES service(organization_id, id) ON DELETE CASCADE
);
CREATE INDEX staff_service_org_idx ON staff_service (organization_id, service_id);

CREATE TABLE availability_rule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL,
  weekday integer NOT NULL,
  local_start time NOT NULL,
  local_end time NOT NULL,
  effective_from date,
  effective_until date,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, staff_id) REFERENCES staff(organization_id, id) ON DELETE CASCADE,
  CHECK (weekday BETWEEN 0 AND 6),
  CHECK (local_start < local_end),
  CHECK (effective_until IS NULL OR effective_from IS NULL OR effective_until >= effective_from)
);
CREATE INDEX availability_rule_staff_weekday_idx ON availability_rule (organization_id, staff_id, weekday);

CREATE TABLE availability_override (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  available boolean NOT NULL DEFAULT false,
  reason varchar(240),
  FOREIGN KEY (organization_id, staff_id) REFERENCES staff(organization_id, id) ON DELETE CASCADE,
  CHECK (starts_at < ends_at)
);
CREATE INDEX availability_override_staff_range_idx ON availability_override (organization_id, staff_id, starts_at, ends_at);

CREATE TABLE calendar_connection (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL,
  provider varchar(16) NOT NULL CHECK (provider IN ('GOOGLE', 'MICROSOFT')),
  external_account_id text NOT NULL,
  encrypted_access_token bytea NOT NULL,
  encrypted_refresh_token bytea,
  token_key_version integer NOT NULL,
  expires_at timestamptz,
  calendar_id text NOT NULL,
  sync_token text,
  connected_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, provider, external_account_id),
  FOREIGN KEY (organization_id, staff_id) REFERENCES staff(organization_id, id) ON DELETE CASCADE
);
CREATE INDEX calendar_connection_staff_idx ON calendar_connection (organization_id, staff_id);

CREATE TABLE calendar_busy_interval (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  staff_id uuid NOT NULL,
  connection_id uuid,
  external_event_id text,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, staff_id) REFERENCES staff(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, connection_id) REFERENCES calendar_connection(organization_id, id) ON DELETE CASCADE,
  CHECK (starts_at < ends_at)
);
CREATE UNIQUE INDEX calendar_busy_external_uq ON calendar_busy_interval (connection_id, external_event_id);
CREATE INDEX calendar_busy_staff_range_idx ON calendar_busy_interval (organization_id, staff_id, starts_at, ends_at);

CREATE TABLE booking (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE RESTRICT,
  service_id uuid NOT NULL,
  staff_id uuid NOT NULL,
  customer_user_id text REFERENCES "user"(id) ON DELETE SET NULL,
  reference varchar(32) NOT NULL UNIQUE,
  access_token_hash varchar(64) NOT NULL UNIQUE,
  customer_name varchar(160) NOT NULL,
  customer_email text NOT NULL,
  customer_phone_e164 varchar(16),
  intake_answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  customer_timezone varchar(64) NOT NULL,
  provider_timezone varchar(64) NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  occupied_starts_at timestamptz NOT NULL,
  occupied_ends_at timestamptz NOT NULL,
  service_name_snapshot varchar(160) NOT NULL,
  price_minor integer NOT NULL,
  deposit_amount_minor integer NOT NULL,
  currency varchar(3) NOT NULL,
  status booking_status NOT NULL DEFAULT 'HELD',
  deposit_status deposit_status NOT NULL DEFAULT 'PENDING',
  hold_expires_at timestamptz,
  payment_intent_id text UNIQUE,
  idempotency_key varchar(128) NOT NULL,
  cancellation_reason varchar(240),
  cancelled_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, id),
  UNIQUE (organization_id, idempotency_key),
  FOREIGN KEY (organization_id, service_id) REFERENCES service(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY (organization_id, staff_id) REFERENCES staff(organization_id, id) ON DELETE RESTRICT,
  CHECK (starts_at < ends_at),
  CHECK (occupied_starts_at < occupied_ends_at),
  CHECK (price_minor >= 0 AND deposit_amount_minor BETWEEN 0 AND price_minor),
  CHECK (customer_phone_e164 IS NULL OR customer_phone_e164 ~ '^\\+[1-9][0-9]{7,14}$'),
  CHECK (version > 0)
);
CREATE INDEX booking_org_start_idx ON booking (organization_id, starts_at);
CREATE INDEX booking_staff_start_idx ON booking (organization_id, staff_id, starts_at);
CREATE INDEX booking_hold_expiry_idx ON booking (hold_expires_at) WHERE status IN ('HELD', 'PENDING_DEPOSIT');
ALTER TABLE booking ADD CONSTRAINT booking_no_overlap_excl
  EXCLUDE USING gist (
    organization_id WITH =,
    staff_id WITH =,
    tstzrange(occupied_starts_at, occupied_ends_at, '[)') WITH &&
  ) WHERE (status IN ('HELD', 'PENDING_DEPOSIT', 'CONFIRMED'));

CREATE TABLE calendar_booking_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL,
  connection_id uuid NOT NULL,
  external_event_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, connection_id),
  UNIQUE (connection_id, external_event_id),
  FOREIGN KEY (organization_id, booking_id) REFERENCES booking(organization_id, id) ON DELETE CASCADE,
  FOREIGN KEY (organization_id, connection_id) REFERENCES calendar_connection(organization_id, id) ON DELETE CASCADE
);

CREATE TABLE payment_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE RESTRICT,
  booking_id uuid NOT NULL,
  provider varchar(16) NOT NULL DEFAULT 'STRIPE',
  provider_event_id text NOT NULL,
  payment_intent_id text NOT NULL,
  event_type varchar(100) NOT NULL,
  amount_minor integer NOT NULL,
  currency varchar(3) NOT NULL,
  processed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_event_id),
  UNIQUE (provider, payment_intent_id, event_type),
  FOREIGN KEY (organization_id, booking_id) REFERENCES booking(organization_id, id) ON DELETE RESTRICT,
  CHECK (amount_minor >= 0)
);
CREATE INDEX payment_event_booking_idx ON payment_event (organization_id, booking_id, created_at);

CREATE TABLE reminder_schedule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL,
  channel varchar(8) NOT NULL CHECK (channel IN ('EMAIL', 'SMS')),
  offset_minutes integer NOT NULL CHECK (offset_minutes > 0),
  due_at timestamptz NOT NULL,
  status delivery_status NOT NULL DEFAULT 'SCHEDULED',
  provider_message_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, channel, offset_minutes),
  FOREIGN KEY (organization_id, booking_id) REFERENCES booking(organization_id, id) ON DELETE CASCADE
);
CREATE INDEX reminder_due_idx ON reminder_schedule (due_at) WHERE status = 'SCHEDULED';

CREATE TABLE outbox_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  event_name varchar(100) NOT NULL,
  idempotency_key varchar(160) NOT NULL,
  payload jsonb NOT NULL,
  status outbox_status NOT NULL DEFAULT 'PENDING',
  attempts integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  UNIQUE (organization_id, idempotency_key)
);
CREATE INDEX outbox_pending_idx ON outbox_event (organization_id, created_at) WHERE status = 'PENDING';

-- Use a dedicated NOLOGIN role for app queries. The login in DATABASE_URL must be a member of this role.
DO $$ BEGIN
  CREATE ROLE appointment_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
GRANT USAGE ON SCHEMA public TO appointment_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON organization, member, user_workspace_index, invitation, staff, service,
  staff_service, availability_rule, availability_override, calendar_connection,
  calendar_busy_interval, booking, calendar_booking_event, payment_event, reminder_schedule, outbox_event TO appointment_app;
GRANT SELECT ON tenant_route TO appointment_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON "user", "session", "account", verification TO appointment_app;
GRANT appointment_app TO CURRENT_USER;

ALTER TABLE organization ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization FORCE ROW LEVEL SECURITY;
CREATE POLICY organization_tenant_scope ON organization
  USING (id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE tenant_route ENABLE ROW LEVEL SECURITY;
ALTER TABLE tenant_route FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_route_read ON tenant_route FOR SELECT TO appointment_app USING (true);
CREATE POLICY tenant_route_write ON tenant_route FOR ALL TO appointment_app
  USING (organization_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid)
  WITH CHECK (organization_id = NULLIF(current_setting('app.current_tenant_id', true), '')::uuid);

ALTER TABLE user_workspace_index ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_workspace_index FORCE ROW LEVEL SECURITY;
CREATE POLICY user_workspace_self ON user_workspace_index TO appointment_app
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), ''))
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), ''));

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'member', 'invitation', 'staff', 'service', 'staff_service', 'availability_rule',
    'availability_override', 'calendar_connection', 'calendar_busy_interval', 'booking',
    'calendar_booking_event', 'payment_event', 'reminder_schedule', 'outbox_event'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY tenant_scope ON public.%I USING (organization_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid) WITH CHECK (organization_id = NULLIF(current_setting(''app.current_tenant_id'', true), '''')::uuid)',
      table_name
    );
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON tenant_route TO appointment_app;
