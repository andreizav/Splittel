-- =============================================================================
-- Splittel (@Splittel) Enterprise Database Schema (PostgreSQL 16+ & PostGIS)
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "postgis";

-- -----------------------------------------------------------------------------
-- Enums
-- -----------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE bill_status AS ENUM ('OPEN', 'SETTLED', 'CANCELLED');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE item_category AS ENUM ('mains', 'drinks', 'desserts', 'starters', 'other');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE settlement_status AS ENUM ('PENDING', 'PAID');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

-- -----------------------------------------------------------------------------
-- 1. Table `bills`
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_bill_id TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  total_amount BIGINT NOT NULL CHECK (total_amount >= 0),
  currency VARCHAR(8) NOT NULL DEFAULT 'RUB',
  status bill_status NOT NULL DEFAULT 'OPEN',
  organizer_user_id TEXT NULL,
  image_url TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_bills_organizer_user_id ON bills (organizer_user_id) WHERE organizer_user_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_bills_created_at ON bills (created_at DESC);

-- -----------------------------------------------------------------------------
-- 2. Table `receipt_items` (Crowdsourced Food Price Index + PostGIS Spatial)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS receipt_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id UUID NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  item_name_raw TEXT NOT NULL,
  item_name_clean TEXT NOT NULL,
  category item_category NOT NULL DEFAULT 'other',
  price_cents BIGINT NOT NULL CHECK (price_cents >= 0),
  currency VARCHAR(8) NOT NULL,
  restaurant_name TEXT NULL,
  location GEOMETRY(Point, 4326) NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_receipt_items_bill_id ON receipt_items (bill_id);
CREATE INDEX IF NOT EXISTS idx_receipt_items_currency_category ON receipt_items (currency, category);
CREATE INDEX IF NOT EXISTS idx_receipt_items_location_gist ON receipt_items USING GIST (location);

-- -----------------------------------------------------------------------------
-- 3. Table `debt_settlements`
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS debt_settlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  external_txn_id TEXT UNIQUE,
  bill_id UUID NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  debtor_name TEXT NOT NULL,
  creditor_name TEXT NOT NULL,
  amount_cents BIGINT NOT NULL CHECK (amount_cents >= 0),
  status settlement_status NOT NULL DEFAULT 'PENDING',
  payment_link TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_debt_settlements_bill_id ON debt_settlements (bill_id);
CREATE INDEX IF NOT EXISTS idx_debt_settlements_status ON debt_settlements (status);

-- -----------------------------------------------------------------------------
-- 4. Tables `public_receipts` & `public_receipt_items` (Public Price Catalog)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public_receipts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source_ref_hash TEXT UNIQUE,
  source TEXT NOT NULL DEFAULT 'scan',
  ocr_engine TEXT NOT NULL DEFAULT 'manual',
  verified_by_user BOOLEAN NOT NULL DEFAULT FALSE,
  restaurant_name TEXT NULL,
  restaurant_name_norm TEXT NULL,
  venue_city TEXT NULL,
  venue_city_norm TEXT NULL,
  venue_address TEXT NULL,
  receipt_date DATE NULL,
  receipt_time VARCHAR(5) NULL,
  currency VARCHAR(8) NOT NULL,
  language VARCHAR(8) NULL,
  items_count INTEGER NOT NULL DEFAULT 0 CHECK (items_count >= 0),
  subtotal_minor BIGINT NOT NULL DEFAULT 0 CHECK (subtotal_minor >= 0),
  service_minor BIGINT NOT NULL DEFAULT 0 CHECK (service_minor >= 0),
  tax_minor BIGINT NOT NULL DEFAULT 0 CHECK (tax_minor >= 0),
  discount_minor BIGINT NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  extra_minor BIGINT NOT NULL DEFAULT 0,
  tip_percent NUMERIC(5,2) NULL,
  total_minor BIGINT NOT NULL DEFAULT 0 CHECK (total_minor >= 0),
  seats INTEGER NULL CHECK (seats IS NULL OR seats >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_public_receipts_restaurant_date ON public_receipts (restaurant_name_norm, receipt_date DESC);
CREATE INDEX IF NOT EXISTS idx_public_receipts_city_date ON public_receipts (venue_city_norm, receipt_date DESC);
CREATE INDEX IF NOT EXISTS idx_public_receipts_currency_date ON public_receipts (currency, receipt_date DESC);

CREATE TABLE IF NOT EXISTS public_receipt_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_id UUID NOT NULL REFERENCES public_receipts(id) ON DELETE CASCADE,
  restaurant_name TEXT NULL,
  restaurant_name_norm TEXT NULL,
  venue_city TEXT NULL,
  venue_city_norm TEXT NULL,
  receipt_date DATE NULL,
  item_name TEXT NOT NULL,
  item_name_norm TEXT NOT NULL,
  category item_category NOT NULL DEFAULT 'other',
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  unit_price_minor BIGINT NOT NULL CHECK (unit_price_minor >= 0),
  line_total_minor BIGINT NOT NULL CHECK (line_total_minor >= 0),
  currency VARCHAR(8) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_public_receipt_items_receipt_id ON public_receipt_items (receipt_id);
CREATE INDEX IF NOT EXISTS idx_public_receipt_items_restaurant_dish ON public_receipt_items (restaurant_name_norm, item_name_norm, currency);
CREATE INDEX IF NOT EXISTS idx_public_receipt_items_dish_currency_date ON public_receipt_items (item_name_norm, currency, receipt_date DESC);
CREATE INDEX IF NOT EXISTS idx_public_receipt_items_category_currency ON public_receipt_items (category, currency, receipt_date DESC);

