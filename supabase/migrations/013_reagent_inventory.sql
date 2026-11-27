-- 013_reagent_inventory.sql
-- Reagent & consumable inventory tracking with inferred usage from completed tests

-- ── reagents ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS reagents (
  id               uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  name             text        NOT NULL UNIQUE,
  description      text,
  type             text        NOT NULL DEFAULT 'liquid'
                               CHECK (type IN ('liquid', 'solid', 'kit', 'other')),
  unit             text        NOT NULL DEFAULT 'unit',
  reorder_alert_at int         NOT NULL DEFAULT 20
                               CHECK (reorder_alert_at BETWEEN 0 AND 100),
  notes            text,
  is_active        boolean     NOT NULL DEFAULT true,
  created_by       uuid        REFERENCES auth.users(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_reagents_active ON reagents(is_active);

-- ── reagent_test_links ────────────────────────────────────────────────────────
-- Which test types consume a given reagent
CREATE TABLE IF NOT EXISTS reagent_test_links (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reagent_id    uuid NOT NULL REFERENCES reagents(id) ON DELETE CASCADE,
  test_type_id  uuid NOT NULL REFERENCES test_types(id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE(reagent_id, test_type_id)
);

CREATE INDEX IF NOT EXISTS idx_reagent_test_links_reagent   ON reagent_test_links(reagent_id);
CREATE INDEX IF NOT EXISTS idx_reagent_test_links_test_type ON reagent_test_links(test_type_id);

-- ── reagent_batches ───────────────────────────────────────────────────────────
-- Each row = one purchase / replenishment event
-- Usage is inferred: count verified order_results for linked tests since purchased_at
CREATE TABLE IF NOT EXISTS reagent_batches (
  id                     uuid          PRIMARY KEY DEFAULT gen_random_uuid(),
  reagent_id             uuid          NOT NULL REFERENCES reagents(id) ON DELETE CASCADE,
  purchased_at           timestamptz   NOT NULL DEFAULT now(),
  quantity_units         int           NOT NULL DEFAULT 1 CHECK (quantity_units > 0),
  estimated_tests_per_unit int         NOT NULL DEFAULT 1 CHECK (estimated_tests_per_unit > 0),
  supplier               text,
  unit_cost              numeric(10,2),
  batch_ref              text,
  is_exhausted           boolean       NOT NULL DEFAULT false,
  exhausted_at           timestamptz,
  notes                  text,
  created_by             uuid          REFERENCES auth.users(id),
  created_at             timestamptz   NOT NULL DEFAULT now(),
  updated_at             timestamptz   NOT NULL DEFAULT now(),
  CONSTRAINT exhausted_at_required CHECK (
    (is_exhausted = false) OR (exhausted_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_reagent_batches_reagent     ON reagent_batches(reagent_id);
CREATE INDEX IF NOT EXISTS idx_reagent_batches_purchased   ON reagent_batches(purchased_at DESC);
CREATE INDEX IF NOT EXISTS idx_reagent_batches_exhausted   ON reagent_batches(is_exhausted);

-- ── RLS ───────────────────────────────────────────────────────────────────────
ALTER TABLE reagents           ENABLE ROW LEVEL SECURITY;
ALTER TABLE reagent_test_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE reagent_batches    ENABLE ROW LEVEL SECURITY;

-- reagents: all authenticated staff can read; admin can write
CREATE POLICY "reagents_read" ON reagents
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "reagents_write" ON reagents
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_profiles
      WHERE id = auth.uid() AND role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM user_profiles
      WHERE id = auth.uid() AND role = 'admin'
    )
  );

-- reagent_test_links: same as reagents
CREATE POLICY "reagent_test_links_read" ON reagent_test_links
  FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "reagent_test_links_write" ON reagent_test_links
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_profiles
      WHERE id = auth.uid() AND role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM user_profiles
      WHERE id = auth.uid() AND role = 'admin'
    )
  );

-- reagent_batches: lab_scientist and admin can read; admin can write
CREATE POLICY "reagent_batches_read" ON reagent_batches
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_profiles
      WHERE id = auth.uid() AND role IN ('admin', 'lab_scientist')
    )
  );

CREATE POLICY "reagent_batches_write" ON reagent_batches
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM user_profiles
      WHERE id = auth.uid() AND role = 'admin'
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM user_profiles
      WHERE id = auth.uid() AND role = 'admin'
    )
  );
