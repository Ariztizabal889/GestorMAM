-- Aplicar con las migraciones de Supabase o desde el editor SQL antes de publicar el selector.
-- Si un registro antiguo carece de fecha de alta, conservar NULL hasta tener evidencia de su ingreso.
BEGIN;

ALTER TABLE public.media_items ADD COLUMN IF NOT EXISTS created_at timestamptz;
ALTER TABLE public.media_items ALTER COLUMN created_at SET DEFAULT now();

COMMIT;
