-- 015_lab_scientist_patients_access.sql
-- Allow lab_scientist to insert and update patients

DROP POLICY IF EXISTS "Role access patients" ON patients;

CREATE POLICY "Role access patients" ON patients FOR ALL
  USING (get_my_role() IN ('admin','front_desk','lab_scientist','finance'))
  WITH CHECK (get_my_role() IN ('admin','front_desk','lab_scientist'));
