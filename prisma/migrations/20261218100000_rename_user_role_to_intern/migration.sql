-- Rename the staff "User" system role to "Intern" so it is not confused with
-- store customers (shoppers). Skipped if an "Intern" role already exists.
UPDATE "Role"
SET "name" = 'Intern', "description" = 'Intern system role'
WHERE "name" = 'User'
  AND NOT EXISTS (SELECT 1 FROM "Role" WHERE "name" = 'Intern');
