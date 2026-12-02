-- EquipLink relational schema. Money values use integer piasters.
CREATE TABLE IF NOT EXISTS companies (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('owner','renter','both')),
  status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected')), tier TEXT NOT NULL DEFAULT 'verified' CHECK (tier IN ('verified','premium')),
  city TEXT NOT NULL, exposure_limit BIGINT NOT NULL, rejection_reason TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS inspection_companies (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, city TEXT NOT NULL, certification_price BIGINT NOT NULL,
  return_price BIGINT NOT NULL, is_active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('company','inspection_admin','inspector','admin')),
  company_id TEXT REFERENCES companies(id), inspection_company_id TEXT REFERENCES inspection_companies(id),
  is_active BOOLEAN NOT NULL DEFAULT true, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS equipment (
  id TEXT PRIMARY KEY, owner_company_id TEXT NOT NULL REFERENCES companies(id), name TEXT NOT NULL, category TEXT NOT NULL,
  city TEXT NOT NULL, year INTEGER NOT NULL, hours BIGINT NOT NULL DEFAULT 0, serial_number TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '', declared_value BIGINT NOT NULL, daily_rate BIGINT NOT NULL,
  listing_status TEXT NOT NULL CHECK (listing_status IN ('pending_certification','published','paused')),
  unit_status TEXT NOT NULL CHECK (unit_status IN ('available','reserved','rented','awaiting_return_inspection','needs_recertification')),
  baseline_valid_until TIMESTAMPTZ, last_baseline_job_id TEXT, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS equipment_photos (
  id TEXT PRIMARY KEY, equipment_id TEXT NOT NULL REFERENCES equipment(id) ON DELETE CASCADE,
  url TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rentals (
  id TEXT PRIMARY KEY, equipment_id TEXT NOT NULL REFERENCES equipment(id), owner_company_id TEXT NOT NULL REFERENCES companies(id),
  renter_company_id TEXT NOT NULL REFERENCES companies(id), status TEXT NOT NULL CHECK (status IN ('requested','negotiating','agreement','payment','handover','active','return','inspection','settlement','completed','rejected','cancelled','expired')),
  start_date DATE NOT NULL, end_date DATE NOT NULL, days INTEGER NOT NULL, listed_rate BIGINT NOT NULL, agreed_rate BIGINT NOT NULL,
  protection_plan BOOLEAN NOT NULL, turn TEXT CHECK (turn IN ('owner','renter')), request_expires_at TIMESTAMPTZ,
  agreement_due_at TIMESTAMPTZ, payment_due_at TIMESTAMPTZ, claim_window_ends_at TIMESTAMPTZ, handover_code TEXT,
  quote_json JSONB NOT NULL, deposit_status TEXT, deduction BIGINT, shortfall BIGINT, owner_payout BIGINT,
  refund_percent INTEGER, cancelled_by TEXT, cancel_reason TEXT, receipt_at TIMESTAMPTZ, completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS offers (
  id TEXT PRIMARY KEY, rental_id TEXT NOT NULL REFERENCES rentals(id) ON DELETE CASCADE,
  side TEXT NOT NULL CHECK (side IN ('owner','renter')), amount BIGINT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('open','countered','accepted','rejected','expired')), created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS agreements (
  rental_id TEXT PRIMARY KEY REFERENCES rentals(id) ON DELETE CASCADE,
  renter_confirmed_at TIMESTAMPTZ, owner_confirmed_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY, rental_id TEXT REFERENCES rentals(id), equipment_id TEXT REFERENCES equipment(id),
  payer_company_id TEXT NOT NULL REFERENCES companies(id), kind TEXT NOT NULL CHECK (kind IN ('rental','certification','wallet_topup')),
  amount BIGINT NOT NULL, method TEXT NOT NULL, status TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS handovers (
  rental_id TEXT PRIMARY KEY REFERENCES rentals(id) ON DELETE CASCADE,
  renter_confirmed_at TIMESTAMPTZ, owner_confirmed_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS claims (
  id TEXT PRIMARY KEY, rental_id TEXT NOT NULL UNIQUE REFERENCES rentals(id), repair_cost BIGINT NOT NULL,
  liability BIGINT NOT NULL, status TEXT NOT NULL CHECK (status IN ('raised','accepted','objected','decided')),
  reason TEXT NOT NULL DEFAULT '', respond_by TIMESTAMPTZ, decided_amount BIGINT, decided_by TEXT REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS statements (
  id TEXT PRIMARY KEY, inspection_company_id TEXT NOT NULL REFERENCES inspection_companies(id), gross BIGINT NOT NULL,
  penalties BIGINT NOT NULL, holdback BIGINT NOT NULL, net BIGINT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','paid')), paid_at TIMESTAMPTZ,
  holdback_release_at TIMESTAMPTZ, holdback_released BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS inspection_jobs (
  id TEXT PRIMARY KEY, type TEXT NOT NULL CHECK (type IN ('certification','return')),
  equipment_id TEXT NOT NULL REFERENCES equipment(id), rental_id TEXT REFERENCES rentals(id),
  inspection_company_id TEXT NOT NULL REFERENCES inspection_companies(id), inspector_id TEXT REFERENCES users(id),
  status TEXT NOT NULL CHECK (status IN ('pending_acceptance','assigned','in_progress','submitted','approved','rework_requested','cancelled','could_not_be_performed')),
  scheduled_date DATE, accept_due_at TIMESTAMPTZ, report_due_at TIMESTAMPTZ, base_price BIGINT NOT NULL,
  margin BIGINT NOT NULL, customer_total BIGINT NOT NULL, result TEXT, meter_reading BIGINT, notes TEXT,
  rework_note TEXT, cannot_perform_reason TEXT, at_fault TEXT, submitted_at TIMESTAMPTZ, approved_at TIMESTAMPTZ,
  statement_id TEXT REFERENCES statements(id), penalty_amount BIGINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='equipment_last_baseline_job_fk') THEN
    ALTER TABLE equipment ADD CONSTRAINT equipment_last_baseline_job_fk FOREIGN KEY (last_baseline_job_id) REFERENCES inspection_jobs(id) DEFERRABLE INITIALLY DEFERRED;
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS inspection_items (
  job_id TEXT NOT NULL REFERENCES inspection_jobs(id) ON DELETE CASCADE, checklist_key TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('pass','fail','na')), PRIMARY KEY (job_id,checklist_key)
);
CREATE TABLE IF NOT EXISTS inspection_photos (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES inspection_jobs(id) ON DELETE CASCADE,
  angle TEXT NOT NULL, url TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS inspection_findings (
  id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES inspection_jobs(id) ON DELETE CASCADE,
  classification TEXT NOT NULL CHECK (classification IN ('pre_existing','normal_wear','new_damage')),
  description TEXT NOT NULL, estimated_cost BIGINT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS ledger_accounts (
  id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ledger_transactions (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, rental_id TEXT REFERENCES rentals(id), job_id TEXT REFERENCES inspection_jobs(id),
  statement_id TEXT REFERENCES statements(id), description TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ledger_entries (
  id TEXT PRIMARY KEY, transaction_id TEXT NOT NULL REFERENCES ledger_transactions(id) ON DELETE CASCADE,
  account_id TEXT NOT NULL REFERENCES ledger_accounts(id), direction TEXT NOT NULL CHECK (direction IN ('debit','credit')),
  amount BIGINT NOT NULL CHECK (amount >= 0)
);
CREATE TABLE IF NOT EXISTS rental_events (
  id TEXT PRIMARY KEY, rental_id TEXT NOT NULL REFERENCES rentals(id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES users(id), event_key TEXT NOT NULL, params_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), message_key TEXT NOT NULL,
  params_json JSONB NOT NULL DEFAULT '{}'::jsonb, link TEXT, is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY, value JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS demo_state (
  id TEXT PRIMARY KEY, data JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS rentals_owner_status_idx ON rentals(owner_company_id,status);
CREATE INDEX IF NOT EXISTS rentals_renter_status_idx ON rentals(renter_company_id,status);
CREATE INDEX IF NOT EXISTS inspection_jobs_company_status_idx ON inspection_jobs(inspection_company_id,status);
CREATE INDEX IF NOT EXISTS notifications_user_read_idx ON notifications(user_id,is_read);
