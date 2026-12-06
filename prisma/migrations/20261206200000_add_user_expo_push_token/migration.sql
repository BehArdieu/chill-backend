-- Token Expo Push de l'appareil courant. Nullable : les comptes existants
-- n'en ont pas, et l'absence de token n'empêche pas de rejoindre un événement.
-- TEXT, pas varchar : un token Expo n'a pas de longueur fixe utile à contraindre ici.
-- Pas d'index : la lecture se fait par la clé primaire de l'utilisateur.
ALTER TABLE "users" ADD COLUMN "expo_push_token" TEXT;
