-- Une ligne par personne et par événement : la clé primaire empêche un second
-- rappel si le process Nest redémarre pendant la fenêtre.
-- UUID, comme events.id et users.id en production (pas text : la FK échouerait).
-- Index sur user_id : la clé (event_id, user_id) ne couvre pas le CASCADE utilisateur.
CREATE TABLE "event_push_reminders" (
    "event_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "sent_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "event_push_reminders_pkey" PRIMARY KEY ("event_id", "user_id")
);

CREATE INDEX "event_push_reminders_user_id_idx" ON "event_push_reminders"("user_id");

ALTER TABLE "event_push_reminders"
    ADD CONSTRAINT "event_push_reminders_event_id_fkey"
    FOREIGN KEY ("event_id") REFERENCES "events"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "event_push_reminders"
    ADD CONSTRAINT "event_push_reminders_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
