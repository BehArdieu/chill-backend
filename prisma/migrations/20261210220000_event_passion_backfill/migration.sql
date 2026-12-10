-- La passion devient la taxonomie des événements.
-- Community.category n'est pas modifiée.
-- category reste en place, mais n'est plus obligatoire : un client récent
-- peut ne pas l'envoyer, elle est alors dérivée du label de la passion.

ALTER TABLE "events" ALTER COLUMN "category" DROP NOT NULL;

-- Backfill des passions vides. Aligné sur categoryToPassion.
-- Tech n'a pas de slug proche : ces lignes restent à passion NULL.
-- Bien-être est rattaché à fitness.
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
    'bien-être',
    'bien-etre',
    'bien etre',
    'bienetre'
  );
