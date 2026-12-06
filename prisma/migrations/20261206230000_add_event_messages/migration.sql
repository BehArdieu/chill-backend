-- Fil de messages d’un événement.
-- UUID, comme events.id et users.id en production.
-- (event_id, created_at) sert la lecture du plus ancien au plus récent.
-- author_id est indexé pour le CASCADE à la suppression d’un utilisateur.
CREATE TABLE "event_messages" (
    "id" UUID NOT NULL,
    "event_id" UUID NOT NULL,
    "author_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "event_messages_event_id_created_at_idx"
    ON "event_messages"("event_id", "created_at");

CREATE INDEX "event_messages_author_id_idx"
    ON "event_messages"("author_id");

ALTER TABLE "event_messages"
    ADD CONSTRAINT "event_messages_event_id_fkey"
    FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "event_messages"
    ADD CONSTRAINT "event_messages_author_id_fkey"
    FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "event_messages"
    ADD CONSTRAINT "event_messages_body_chk"
    CHECK (char_length("body") BETWEEN 1 AND 500 AND "body" = btrim("body"));
