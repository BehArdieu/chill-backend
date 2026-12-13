-- Photo et vidéo optionnelles d'un évènement (URL https publique).
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "image_url" TEXT;
ALTER TABLE "events" ADD COLUMN IF NOT EXISTS "video_url" TEXT;
