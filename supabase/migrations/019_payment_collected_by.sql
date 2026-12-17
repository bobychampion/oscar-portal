-- CR-02: Track who collected/recorded each payment for Finance audit trail

ALTER TABLE payments ADD COLUMN IF NOT EXISTS collected_by uuid REFERENCES user_profiles(id);

-- Allow Finance role to read all user_profiles (needed to resolve collector names in payment logs)
DROP POLICY IF EXISTS "Finance read user_profiles" ON user_profiles;
CREATE POLICY "Finance read user_profiles"
  ON user_profiles FOR SELECT
  USING (get_my_role() = 'finance');
