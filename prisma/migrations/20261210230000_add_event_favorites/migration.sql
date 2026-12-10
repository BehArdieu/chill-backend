-- Favori : une ligne par personne et par événement.
-- UUID, comme events.id et users.id en production (pas text : la FK échouerait).
-- (user_id, event_id) empêche le doublon. event_id est indexé pour le CASCADE événement.
CREATE TABLE "event_favorites" (
    "user_id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_favorites_pkey" PRIMARY KEY ("user_id", "event_id")
);

CREATE INDEX "event_favorites_event_id_idx" ON "event_favorites"("event_id");

ALTER TABLE "event_favorites"
    ADD CONSTRAINT "event_favorites_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "event_favorites"
    ADD CONSTRAINT "event_favorites_event_id_fkey"
    FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;
