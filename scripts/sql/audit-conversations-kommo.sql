-- =============================================================================
-- Auditoria: conversas Kommo (duplicatas e importação em massa)
-- Executar no Supabase → SQL Editor (schema public)
-- =============================================================================

-- 1) Total por utilizador / instância
SELECT
  user_id,
  instance_id,
  COUNT(*) AS total_rows
FROM public.conversations
GROUP BY user_id, instance_id
ORDER BY total_rows DESC;

-- 2) Duplicatas EXATAS na chave única (deve retornar 0 linhas)
SELECT
  user_id,
  instance_id,
  contact_jid,
  COUNT(*) AS dup_count,
  ARRAY_AGG(id ORDER BY created_at) AS conversation_ids
FROM public.conversations
GROUP BY user_id, instance_id, contact_jid
HAVING COUNT(*) > 1
ORDER BY dup_count DESC;

-- 3) Mesmo lead Kommo com JIDs diferentes (ex.: kommo:123 vs kommo-123)
SELECT
  user_id,
  instance_id,
  REGEXP_REPLACE(contact_jid, '^kommo[-:]', '') AS lead_id,
  COUNT(*) AS variants,
  ARRAY_AGG(DISTINCT contact_jid ORDER BY contact_jid) AS contact_jids,
  ARRAY_AGG(id ORDER BY created_at) AS conversation_ids
FROM public.conversations
WHERE instance_id = 'kommo'
  AND contact_jid ~ '^kommo'
GROUP BY user_id, instance_id, REGEXP_REPLACE(contact_jid, '^kommo[-:]', '')
HAVING COUNT(*) > 1
ORDER BY variants DESC;

-- 4) Linhas criadas só pelo sync em massa (placeholder da API)
SELECT
  user_id,
  COUNT(*) AS bulk_import_rows
FROM public.conversations
WHERE instance_id = 'kommo'
  AND last_message = 'Kommo · lead (metadados da API)'
GROUP BY user_id;

-- 5) Leads Kommo COM atividade real (análise, heatmap ou venda)
SELECT
  c.user_id,
  COUNT(DISTINCT c.id) AS leads_with_activity
FROM public.conversations c
WHERE c.instance_id = 'kommo'
  AND (
    c.marked_as_sale IS TRUE
    OR EXISTS (
      SELECT 1 FROM public.conversation_analyses a
      WHERE a.conversation_id = c.id
    )
    OR EXISTS (
      SELECT 1 FROM public.conversation_heatmaps h
      WHERE h.conversation_id = c.id
    )
    OR EXISTS (
      SELECT 1 FROM public.coach_chat_interactions cc
      WHERE cc.lead_jid = c.contact_jid
        AND cc.user_id = c.user_id
    )
  )
GROUP BY c.user_id;

-- =============================================================================
-- LIMPEZA (revise o SELECT antes de executar o DELETE)
-- Remove importação em massa SEM atividade — mantém leads analisados/vendidos
-- =============================================================================

-- Pré-visualização do que seria apagado:
SELECT
  c.id,
  c.user_id,
  c.contact_jid,
  c.contact_name,
  c.last_message,
  c.created_at
FROM public.conversations c
WHERE c.instance_id = 'kommo'
  AND c.last_message = 'Kommo · lead (metadados da API)'
  AND COALESCE(c.marked_as_sale, FALSE) IS NOT TRUE
  AND NOT EXISTS (
    SELECT 1 FROM public.conversation_analyses a
    WHERE a.conversation_id = c.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.conversation_heatmaps h
    WHERE h.conversation_id = c.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM public.coach_chat_interactions cc
    WHERE cc.user_id = c.user_id
      AND cc.lead_jid = c.contact_jid
  )
ORDER BY c.created_at DESC
LIMIT 200;

-- DELETE (descomente após validar a pré-visualização):
-- DELETE FROM public.conversations c
-- WHERE c.instance_id = 'kommo'
--   AND c.last_message = 'Kommo · lead (metadados da API)'
--   AND COALESCE(c.marked_as_sale, FALSE) IS NOT TRUE
--   AND NOT EXISTS (
--     SELECT 1 FROM public.conversation_analyses a
--     WHERE a.conversation_id = c.id
--   )
--   AND NOT EXISTS (
--     SELECT 1 FROM public.conversation_heatmaps h
--     WHERE h.conversation_id = c.id
--   )
--   AND NOT EXISTS (
--     SELECT 1 FROM public.coach_chat_interactions cc
--     WHERE cc.user_id = c.user_id
--       AND cc.lead_jid = c.contact_jid
--   );
