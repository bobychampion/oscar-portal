-- 016_lab_scientist_test_types_access.sql
-- Allow lab_scientist to insert and update test_types, test_categories, and test_parameters

DROP POLICY IF EXISTS "Admin manage test_types" ON test_types;
CREATE POLICY "Admin manage test_types" ON test_types FOR ALL
  USING  (get_my_role() IN ('admin', 'lab_scientist'))
  WITH CHECK (get_my_role() IN ('admin', 'lab_scientist'));

DROP POLICY IF EXISTS "Admin manage test_categories" ON test_categories;
CREATE POLICY "Admin manage test_categories" ON test_categories FOR ALL
  USING  (get_my_role() IN ('admin', 'lab_scientist'))
  WITH CHECK (get_my_role() IN ('admin', 'lab_scientist'));

DROP POLICY IF EXISTS "Admin manage test_parameters" ON test_parameters;
CREATE POLICY "Admin manage test_parameters" ON test_parameters FOR ALL
  USING  (get_my_role() IN ('admin', 'lab_scientist'))
  WITH CHECK (get_my_role() IN ('admin', 'lab_scientist'));
