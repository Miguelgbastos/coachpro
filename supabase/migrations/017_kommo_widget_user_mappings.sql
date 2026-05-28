-- Mapeamento usuário Kommo → membro Coach Pro (widget CRM)
alter table public.kommo_oauth_installations
  add column if not exists widget_user_mappings jsonb not null default '[]'::jsonb;

comment on column public.kommo_oauth_installations.widget_user_mappings is
  'Array JSON: [{ kommo_user_id, kommo_user_name, coachpro_user_id, coachpro_email }]';
