-- Clerk: users.clerk_id + mot de passe local optionnel.
-- Idempotent : un `db push` déjà passé ne doit pas faire échouer migrate deploy.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "clerk_id" TEXT;

ALTER TABLE "users" ALTER COLUMN "password" DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS "users_clerk_id_key" ON "users"("clerk_id");
