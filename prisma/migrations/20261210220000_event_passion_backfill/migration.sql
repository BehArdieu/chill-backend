-- La passion devient la taxonomie des événements.
-- Community.category n'est pas modifiée.
-- category reste en place, mais n'est plus obligatoire : un client récent
-- peut ne pas l'envoyer, elle est alors dérivée du label de la passion.

ALTER TABLE "events" ALTER COLUMN "category" DROP NOT NULL;

-- Le check des slugs doit accepter tech avant le backfill.
ALTER TABLE "events" DROP CONSTRAINT IF EXISTS "events_passion_slug_check";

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
      'photo',
      'tech'
    )
  );

-- Backfill des passions vides. Aligné sur categoryToPassion.
-- Tech → tech. Bien-être est rattaché à fitness.
UPDATE "events"
SET "passion" = CASE lower(btrim("category"))
  WHEN 'art' THEN 'art'
  WHEN 'sport' THEN 'sport'
  WHEN 'musique' THEN 'musique'
  WHEN 'music' THEN 'musique'
  WHEN 'cuisine' THEN 'cuisine'
  WHEN 'voyage' THEN 'voyage'
  WHEN 'jeux' THEN 'jeux'
  WHEN 'jeu' THEN 'jeux'
  WHEN 'lecture' THEN 'lecture'
  WHEN 'cinema' THEN 'cinema'
  WHEN 'cinéma' THEN 'cinema'
  WHEN 'fitness' THEN 'fitness'
  WHEN 'photo' THEN 'photo'
  WHEN 'tech' THEN 'tech'
  WHEN 'bien-être' THEN 'fitness'
  WHEN 'bien-etre' THEN 'fitness'
  WHEN 'bien etre' THEN 'fitness'
  WHEN 'bienetre' THEN 'fitness'
  ELSE "passion"
END
WHERE "passion" IS NULL
  AND "category" IS NOT NULL
  AND lower(btrim("category")) IN (
    'art',
    'sport',
    'musique',
    'music',
    'cuisine',
    'voyage',
    'jeux',
    'jeu',
    'lecture',
    'cinema',
    'cinéma',
    'fitness',
    'photo',
    'tech',
    'bien-être',
    'bien-etre',
    'bien etre',
    'bienetre'
  );
