-- Migración V6: Soporte para conceptos libres (Diferencia / Abono sin apartado) en sale_items
ALTER TABLE public.sale_items
ADD COLUMN IF NOT EXISTS custom_name TEXT;

-- Recargar caché de esquema de PostgREST en Supabase
NOTIFY pgrst, 'reload schema';
