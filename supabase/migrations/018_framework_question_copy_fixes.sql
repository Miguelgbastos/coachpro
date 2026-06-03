-- Ajuste de labels/helpText das perguntas reformuladas (select com 2 opções).
-- Remove helpText "Sim/Não" incompatível com UI de opções explícitas.

BEGIN;

UPDATE public.frameworks_infos
SET perguntas_exclusivas = (
  SELECT COALESCE(jsonb_agg(
    CASE
      WHEN elem->>'id' = 'spin_f_3' THEN
        (jsonb_set(
          elem,
          '{label}',
          '"Na resposta ao cliente, o vendedor deve:"'::jsonb
        ) - 'helpText')
      WHEN elem->>'id' = 'spin_f_18' THEN
        (jsonb_set(
          elem,
          '{label}',
          '"Na condução da venda, o vendedor deve:"'::jsonb
        ) - 'helpText')
      ELSE elem
    END
    ORDER BY ord
  ), '[]'::jsonb)
  FROM jsonb_array_elements(perguntas_exclusivas) WITH ORDINALITY AS t(elem, ord)
)
WHERE code = 'spin';

UPDATE public.frameworks_infos
SET perguntas_exclusivas = (
  SELECT COALESCE(jsonb_agg(
    CASE
      WHEN elem->>'id' = 'disc_f_6' THEN
        (jsonb_set(
          elem,
          '{label}',
          '"Comunicação típica dos seus leads:"'::jsonb
        ) - 'helpText')
      WHEN elem->>'id' = 'disc_f_7' THEN
        (jsonb_set(
          elem,
          '{label}',
          '"Quantidade de perguntas que o lead costuma fazer:"'::jsonb
        ) - 'helpText')
      WHEN elem->>'id' = 'disc_f_8' THEN
        (jsonb_set(
          elem,
          '{label}',
          '"Seus leads costumam demonstrar:"'::jsonb
        ) - 'helpText')
      ELSE elem
    END
    ORDER BY ord
  ), '[]'::jsonb)
  FROM jsonb_array_elements(perguntas_exclusivas) WITH ORDINALITY AS t(elem, ord)
)
WHERE code = 'disc';

UPDATE public.frameworks_infos
SET updated_at = NOW()
WHERE code IN ('spin', 'disc');

COMMIT;
