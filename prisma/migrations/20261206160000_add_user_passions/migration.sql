-- Passions utilisateur : tableau de slugs, vide par défaut.
-- DEFAULT constant : les lignes existantes sont remplies sans réécriture de table.
ALTER TABLE "users" ADD COLUMN "passions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
