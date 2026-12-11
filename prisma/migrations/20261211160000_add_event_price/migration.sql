-- Prix du billet. 0 = gratuit. Les événements déjà en base restent gratuits en EUR.
-- Le plafond est le même que la validation API (1 000 euros).
ALTER TABLE "events" ADD COLUMN "price_cents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "events" ADD COLUMN "currency" TEXT NOT NULL DEFAULT 'EUR';

ALTER TABLE "events" ADD CONSTRAINT "events_price_cents_check"
    CHECK ("price_cents" >= 0 AND "price_cents" <= 100000);

ALTER TABLE "events" ADD CONSTRAINT "events_currency_check"
    CHECK ("currency" = 'EUR');
