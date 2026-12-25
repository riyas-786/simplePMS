-- simplePMS: PostgreSQL schema
-- Needs PostgreSQL 13 or newer (16 or 17 recommended).
-- Safe to run more than once: it only creates what is missing.
--
-- Notes on the design
--  * ids are UUIDs (text in the API).
--  * every date/time is timestamptz, so a value read back is the same instant that was saved.
--  * money is NUMERIC(12,2): exact, no rounding drift.
--  * lists that are only ever read together with their parent (line items, renewals, comments,
--    status history, photos) are stored as JSONB; everything that is searched or linked has its own column.

BEGIN;

-- ---------------------------------------------------------------- users
CREATE TABLE IF NOT EXISTS users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text NOT NULL,
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  phone         text,
  role          text NOT NULL DEFAULT 'tenant'
                CHECK (role IN ('admin','manager','accountant','tenant','maintenance')),
  is_active     boolean NOT NULL DEFAULT true,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS refresh_tokens_user_idx ON refresh_tokens (user_id);
CREATE INDEX IF NOT EXISTS refresh_tokens_expiry_idx ON refresh_tokens (expires_at);

-- ---------------------------------------------------------------- properties and units
CREATE TABLE IF NOT EXISTS properties (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name           text NOT NULL,
  type           text NOT NULL DEFAULT 'residential' CHECK (type IN ('residential','commercial','mixed')),
  address_line1  text NOT NULL,
  address_line2  text,
  city           text NOT NULL,
  state          text,
  country        text NOT NULL,
  postal_code    text,
  description    text,
  amenities      text[] NOT NULL DEFAULT '{}',
  photos         text[] NOT NULL DEFAULT '{}',
  manager_id     uuid REFERENCES users(id) ON DELETE SET NULL,
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS units (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id    uuid NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  unit_number    text NOT NULL,
  floor          numeric,
  bedrooms       numeric NOT NULL DEFAULT 0 CHECK (bedrooms >= 0),
  bathrooms      numeric NOT NULL DEFAULT 0 CHECK (bathrooms >= 0),
  area_sqft      numeric CHECK (area_sqft >= 0),
  rent_amount    numeric(12,2) NOT NULL CHECK (rent_amount >= 0),
  rent_period    text NOT NULL DEFAULT 'monthly' CHECK (rent_period IN ('daily', 'monthly', 'yearly')), -- what rent_amount covers
  deposit_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  status         text NOT NULL DEFAULT 'vacant' CHECK (status IN ('vacant','occupied','maintenance')),
  amenities      text[] NOT NULL DEFAULT '{}',
  notes          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, unit_number)
);
CREATE INDEX IF NOT EXISTS units_status_idx ON units (status);

-- ---------------------------------------------------------------- tenants
CREATE TABLE IF NOT EXISTS tenants (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name               text NOT NULL,
  email              text CHECK (email IS NULL OR email = lower(email)),
  phone              text NOT NULL,
  id_type            text CHECK (id_type IN ('national_id','passport','other')),
  id_number          text,
  nationality        text,
  date_of_birth      timestamptz,
  emergency_name     text,
  emergency_phone    text,
  emergency_relation text,
  notes              text,
  user_id            uuid REFERENCES users(id) ON DELETE SET NULL,
  is_active          boolean NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS tenants_email_uq ON tenants (email) WHERE email IS NOT NULL AND email <> '';
CREATE UNIQUE INDEX IF NOT EXISTS tenants_user_uq ON tenants (user_id) WHERE user_id IS NOT NULL;

-- ---------------------------------------------------------------- leases
CREATE TABLE IF NOT EXISTS leases (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id            uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  tenant_id          uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  start_date         timestamptz NOT NULL,
  end_date           timestamptz NOT NULL,
  rent_amount        numeric(12,2) NOT NULL CHECK (rent_amount >= 0),
  rent_period        text NOT NULL DEFAULT 'monthly' CHECK (rent_period IN ('daily', 'monthly', 'yearly')), -- what rent_amount covers
  deposit_amount     numeric(12,2) NOT NULL DEFAULT 0 CHECK (deposit_amount >= 0),
  payment_frequency  text NOT NULL DEFAULT 'monthly'
                     CHECK (payment_frequency IN ('monthly','quarterly','semiannual','annual')),
  due_day            integer NOT NULL DEFAULT 1 CHECK (due_day BETWEEN 1 AND 28),
  status             text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','expired','terminated')),
  activated_at       timestamptz,
  terminated_at      timestamptz,
  termination_reason text,
  documents          jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(documents) = 'array'),
  renewals           jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(renewals) = 'array'),
  bill_from          timestamptz,
  deposit_settled    boolean NOT NULL DEFAULT false,
  notes              text,
  created_by         uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date)
);
CREATE INDEX IF NOT EXISTS leases_tenant_idx ON leases (tenant_id);
CREATE INDEX IF NOT EXISTS leases_status_end_idx ON leases (status, end_date);
-- A unit can never have two active leases, even when two people click at the same moment.
CREATE UNIQUE INDEX IF NOT EXISTS leases_one_active_per_unit ON leases (unit_id) WHERE status = 'active';

-- ---------------------------------------------------------------- invoices
CREATE TABLE IF NOT EXISTS invoices (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number     text NOT NULL UNIQUE,
  lease_id           uuid NOT NULL REFERENCES leases(id) ON DELETE RESTRICT,
  unit_id            uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  tenant_id          uuid NOT NULL REFERENCES tenants(id) ON DELETE RESTRICT,
  type               text NOT NULL CHECK (type IN ('rent','deposit','adhoc')),
  period_start       timestamptz,
  period_end         timestamptz,
  issue_date         timestamptz NOT NULL,
  due_date           timestamptz NOT NULL,
  line_items         jsonb NOT NULL
                     CHECK (jsonb_typeof(line_items) = 'array' AND jsonb_array_length(line_items) > 0),
  total              numeric(12,2) NOT NULL DEFAULT 0,
  amount_paid        numeric(12,2) NOT NULL DEFAULT 0 CHECK (amount_paid >= 0),
  balance            numeric(12,2) NOT NULL DEFAULT 0,
  status             text NOT NULL DEFAULT 'open' CHECK (status IN ('open','partially_paid','paid','void')),
  late_fee_applied_at timestamptz,
  reminders          jsonb NOT NULL DEFAULT '{"overdueCount":0}',
  voided_at          timestamptz,
  void_reason        text,
  voided_by          uuid REFERENCES users(id) ON DELETE SET NULL,
  generation_key     text,
  notes              text,
  created_by         uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  -- The database itself keeps the totals honest: they can never drift out of step.
  CONSTRAINT invoices_totals_consistent CHECK (
    (status = 'void' AND balance = 0)
    OR (
      status <> 'void'
      AND amount_paid <= total
      AND balance = total - amount_paid
      AND status = CASE WHEN balance <= 0 THEN 'paid'
                        WHEN amount_paid > 0 THEN 'partially_paid'
                        ELSE 'open' END
    )
  )
);
CREATE INDEX IF NOT EXISTS invoices_lease_idx  ON invoices (lease_id);
CREATE INDEX IF NOT EXISTS invoices_unit_idx   ON invoices (unit_id);
CREATE INDEX IF NOT EXISTS invoices_tenant_idx ON invoices (tenant_id);
CREATE INDEX IF NOT EXISTS invoices_status_due_idx ON invoices (status, due_date);
-- Auto-generated invoices can never be created twice for the same period.
CREATE UNIQUE INDEX IF NOT EXISTS invoices_generation_key_uq ON invoices (generation_key) WHERE generation_key IS NOT NULL;

-- ---------------------------------------------------------------- payments
-- Payments are never deleted. Mistakes are reversed, which keeps the audit trail intact.
CREATE TABLE IF NOT EXISTS payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number  text NOT NULL UNIQUE,
  invoice_id      uuid NOT NULL REFERENCES invoices(id) ON DELETE RESTRICT,
  lease_id        uuid REFERENCES leases(id) ON DELETE RESTRICT,
  tenant_id       uuid REFERENCES tenants(id) ON DELETE RESTRICT,
  amount          numeric(12,2) NOT NULL CHECK (amount >= 0.01),
  method          text NOT NULL CHECK (method IN ('cash','bank_transfer','cheque','card','online','other')),
  paid_at         timestamptz NOT NULL DEFAULT now(),
  reference       text,
  notes           text,
  status          text NOT NULL DEFAULT 'completed' CHECK (status IN ('completed','reversed')),
  reversed_at     timestamptz,
  reversed_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  reversal_reason text,
  recorded_by     uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payments_invoice_idx ON payments (invoice_id);
CREATE INDEX IF NOT EXISTS payments_lease_idx   ON payments (lease_id);
CREATE INDEX IF NOT EXISTS payments_tenant_idx  ON payments (tenant_id);
CREATE INDEX IF NOT EXISTS payments_paid_at_idx ON payments (paid_at);
CREATE INDEX IF NOT EXISTS payments_status_idx  ON payments (status);

-- ---------------------------------------------------------------- maintenance
CREATE TABLE IF NOT EXISTS maintenance_requests (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_number      text NOT NULL UNIQUE,
  property_id         uuid NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  unit_id             uuid REFERENCES units(id) ON DELETE RESTRICT,   -- empty = common area
  tenant_id           uuid REFERENCES tenants(id) ON DELETE RESTRICT,
  title               text NOT NULL,
  description         text NOT NULL,
  category            text NOT NULL DEFAULT 'other'
                      CHECK (category IN ('plumbing','electrical','hvac','appliance','structural',
                                          'pest_control','cleaning','locks_keys','other')),
  priority            text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high','urgent')),
  priority_rank       smallint GENERATED ALWAYS AS (
                        CASE priority WHEN 'low' THEN 1 WHEN 'medium' THEN 2 WHEN 'high' THEN 3 ELSE 4 END
                      ) STORED,
  status              text NOT NULL DEFAULT 'open'
                      CHECK (status IN ('open','assigned','in_progress','on_hold','resolved','closed','cancelled')),
  source              text NOT NULL DEFAULT 'staff' CHECK (source IN ('tenant','staff')),
  reported_by         uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_to         uuid REFERENCES users(id) ON DELETE SET NULL,
  assigned_at         timestamptz,
  scheduled_for       timestamptz,
  permission_to_enter boolean NOT NULL DEFAULT false,
  access_notes        text,
  photos              jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(photos) = 'array'),
  comments            jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(comments) = 'array'),
  status_history      jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(status_history) = 'array'),
  estimated_cost      numeric(12,2) CHECK (estimated_cost >= 0),
  actual_cost         numeric(12,2) CHECK (actual_cost >= 0),
  resolution_notes    text,
  resolved_at         timestamptz,
  closed_at           timestamptz,
  charged_invoice_id  uuid REFERENCES invoices(id) ON DELETE SET NULL,
  charged_amount      numeric(12,2),
  -- Two people editing the same request at once: the second save is refused instead of overwriting the first.
  version             integer NOT NULL DEFAULT 0,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS maintenance_property_idx ON maintenance_requests (property_id);
CREATE INDEX IF NOT EXISTS maintenance_unit_idx     ON maintenance_requests (unit_id);
CREATE INDEX IF NOT EXISTS maintenance_tenant_idx   ON maintenance_requests (tenant_id);
CREATE INDEX IF NOT EXISTS maintenance_queue_idx    ON maintenance_requests (status, priority_rank DESC, created_at);
CREATE INDEX IF NOT EXISTS maintenance_assignee_idx ON maintenance_requests (assigned_to, status);

-- ---------------------------------------------------------------- attachments
-- The file itself lives in the uploads folder; this row says what it is and who may see it.
CREATE TABLE IF NOT EXISTS attachments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_type       text NOT NULL CHECK (owner_type IN ('maintenance','lease','tenant')),
  owner_id         uuid NOT NULL,
  original_name    text NOT NULL,
  stored_name      text NOT NULL UNIQUE,
  mime_type        text NOT NULL,
  size             bigint NOT NULL CHECK (size >= 1),
  uploaded_by      uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  uploaded_by_role text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS attachments_owner_idx ON attachments (owner_type, owner_id, created_at DESC);

-- ---------------------------------------------------------------- numbering and settings
-- Invoice, receipt and request numbers: INSERT .. ON CONFLICT DO UPDATE .. RETURNING gives each caller its own number.
CREATE TABLE IF NOT EXISTS counters (
  key text PRIMARY KEY,
  seq bigint NOT NULL DEFAULT 0
);

-- Exactly one row: company-wide configuration.
CREATE TABLE IF NOT EXISTS settings (
  id           smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  company_name text NOT NULL DEFAULT 'simplePMS',
  currency     text NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  reminders    jsonb NOT NULL DEFAULT '{"enabled":false,"daysBefore":3,"overdueEnabled":true,"overdueEveryDays":7,"countryCode":"","paymentNote":""}',
  billing      jsonb NOT NULL DEFAULT '{"invoiceLeadDays":15,"lateFee":{"enabled":false,"mode":"flat","value":0,"graceDays":5}}',
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------- updated_at stays correct automatically
CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['users','properties','units','tenants','leases','invoices',
                           'payments','maintenance_requests','attachments','settings']
  LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', t || '_set_updated_at', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
                   t || '_set_updated_at', t);
  END LOOP;
END $$;

-- Databases created before rent could be per day or per year get the new column here (and keep their rents, as monthly).
ALTER TABLE units  ADD COLUMN IF NOT EXISTS rent_period text NOT NULL DEFAULT 'monthly' CHECK (rent_period IN ('daily', 'monthly', 'yearly'));
ALTER TABLE leases ADD COLUMN IF NOT EXISTS rent_period text NOT NULL DEFAULT 'monthly' CHECK (rent_period IN ('daily', 'monthly', 'yearly'));

-- The rent as an amount per month, whatever it was quoted in (a day counts as 365/12 days). For reports and totals.
CREATE OR REPLACE FUNCTION monthly_rent(amount numeric, period text) RETURNS numeric AS $$
  SELECT CASE period
           WHEN 'daily'  THEN round(amount * 365 / 12, 2)
           WHEN 'yearly' THEN round(amount / 12, 2)
           ELSE amount
         END
$$ LANGUAGE sql IMMUTABLE;

COMMIT;

-- Check: this should list 12 tables.
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
ORDER BY table_name;
