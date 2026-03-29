-- Bucket para mídia de mensagens (áudios do chat).
-- O backend também cria o bucket automaticamente na primeira utilização (media-storage.ts).
-- Se preferir criar pelo Dashboard: Storage > New bucket > id: message-media, private.

INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES (
  'message-media',
  'message-media',
  false,
  16777216
)
ON CONFLICT (id) DO UPDATE SET
  file_size_limit = 16777216;

-- Política: apenas o backend (service_role) acessa; usuários não listam/uploadam diretamente.
-- O backend gera URLs assinadas para reprodução no navegador.
-- Se precisar de acesso via RLS no futuro, adicione políticas aqui.
