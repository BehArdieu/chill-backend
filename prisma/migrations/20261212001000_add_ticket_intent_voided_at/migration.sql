-- Marque un PaymentIntent pending déjà annulé, pour ne pas le redemander à chaque reprise.
ALTER TABLE "event_tickets" ADD COLUMN "intent_voided_at" TIMESTAMPTZ(6);
