-- Remove colunas legadas de perguntas universais em frameworks_questions.
-- Perguntas universais vivem em question_groups (scope='shared') + configuration_questions.
-- Perguntas de framework vivem em question_groups (scope='exclusive') + configuration_questions.

ALTER TABLE public.frameworks_questions
  DROP COLUMN IF EXISTS perguntas_base_rapida,
  DROP COLUMN IF EXISTS perguntas_base_completo;
