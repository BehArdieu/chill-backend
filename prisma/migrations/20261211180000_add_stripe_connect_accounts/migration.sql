-- Compte Connect Express du créateur. UUID comme users.id en production.
-- On ne stocke pas de pièce KYC ni d'IBAN : seulement l'id Stripe et les drapeaux.
CREATE TABLE "stripe_connect_accounts" (
    "user_id" UUID NOT NULL,
    "stripe_account_id" TEXT NOT NULL,
    "charges_enabled" BOOLEAN NOT NULL DEFAULT false,
    "payouts_enabled" BOOLEAN NOT NULL DEFAULT false,
    "details_submitted" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "stripe_connect_accounts_pkey" PRIMARY KEY ("user_id")
);

CREATE UNIQUE INDEX "stripe_connect_accounts_stripe_account_id_key"
    ON "stripe_connect_accounts"("stripe_account_id");

ALTER TABLE "stripe_connect_accounts"
    ADD CONSTRAINT "stripe_connect_accounts_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
