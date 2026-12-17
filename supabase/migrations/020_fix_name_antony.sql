-- CR-03: Correct misspelled staff name Antony → Anthony
UPDATE user_profiles
SET full_name = replace(full_name, 'Antony', 'Anthony')
WHERE full_name LIKE '%Antony%'
  AND full_name NOT LIKE '%Anthony%';
