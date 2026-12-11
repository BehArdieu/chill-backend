-- Horodatage du premier contrôle d'un billet payé. Null tant que le QR n'a pas été scanné.
ALTER TABLE "event_tickets" ADD COLUMN "checked_in_at" TIMESTAMPTZ(6);
