-- Livraisons Stripe déjà acceptées. L'identifiant evt_... est la clé :
-- l'insert a lieu avant le traitement, un doublon (P2002) s'arrête.
CREATE TABLE "stripe_events" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stripe_events_pkey" PRIMARY KEY ("id")
);
