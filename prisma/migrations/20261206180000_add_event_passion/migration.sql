-- Passion d'un événement. Nullable : les lignes déjà en base n'ont pas de slug.
ALTER TABLE "events" ADD COLUMN "passion" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'events_passion_slug_check'
      AND conrelid = 'public.events'::regclass
  ) THEN
    ALTER TABLE "events"
      ADD CONSTRAINT "events_passion_slug_check"
      CHECK (
        "passion" IS NULL OR "passion" IN (
          'sport',
          'musique',
          'jeux',
          'cuisine',
          'art',
          'lecture',
          'cinema',
          'voyage',
          'fitness',
          'photo'
        )
      );
  END IF;
END $$;
