-- Billet payant. UUID comme events.id et users.id en production.
-- pending n'écrit pas dans event_participants. Le webhook le fera plus tard.
-- stripe_customer_id est l'id Customer Stripe, pas une carte ni un IBAN.
ALTER TABLE "users" ADD COLUMN "stripe_customer_id" TEXT;

CREATE UNIQUE INDEX "users_stripe_customer_id_key" ON "users"("stripe_customer_id");

CREATE TABLE "event_tickets" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "amount_cents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'EUR',
    "stripe_payment_intent_id" TEXT,
    "stripe_refund_id" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paid_at" TIMESTAMPTZ(6),
    "refunded_at" TIMESTAMPTZ(6),

    CONSTRAINT "event_tickets_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "event_tickets_event_id_user_id_key"
    ON "event_tickets"("event_id", "user_id");

CREATE UNIQUE INDEX "event_tickets_stripe_payment_intent_id_key"
    ON "event_tickets"("stripe_payment_intent_id");

ALTER TABLE "event_tickets"
    ADD CONSTRAINT "event_tickets_status_check"
    CHECK ("status" IN ('pending', 'paid', 'refunded'));

ALTER TABLE "event_tickets"
    ADD CONSTRAINT "event_tickets_amount_cents_check"
    CHECK ("amount_cents" >= 50);

ALTER TABLE "event_tickets"
    ADD CONSTRAINT "event_tickets_currency_check"
    CHECK ("currency" = 'EUR');

ALTER TABLE "event_tickets"
    ADD CONSTRAINT "event_tickets_event_id_fkey"
    FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "event_tickets"
    ADD CONSTRAINT "event_tickets_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
