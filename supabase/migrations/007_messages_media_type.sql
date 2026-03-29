-- Adiciona coluna media_type em messages para persistir tipo de mídia (image, video, audio, document, sticker)
-- e permitir exibir imagens/vídeos ao carregar conversas do Supabase
ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS media_type TEXT;

COMMENT ON COLUMN public.messages.media_type IS 'Tipo de mídia: audio, image, video, document, sticker';
