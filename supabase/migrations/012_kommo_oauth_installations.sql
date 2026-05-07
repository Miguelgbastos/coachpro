-- OAuth Kommo por conta/subdomínio para publicação de widget no Marketplace.
create table if not exists public.kommo_oauth_installations (
  id uuid primary key default gen_random_uuid(),
  coachpro_user_id uuid null references auth.users(id) on delete set null,
  kommo_account_id bigint null,
  kommo_subdomain text not null,
  client_id text not null,
  access_token text not null,
  refresh_token text not null,
  token_type text null default 'Bearer',
  scope text null,
  expires_at timestamptz not null,
  status text not null default 'active',
  revoked_at timestamptz null,
  last_refresh_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint kommo_oauth_installations_status_chk
    check (status in ('active', 'revoked', 'inactive'))
);

create unique index if not exists kommo_oauth_installations_subdomain_client_uniq
  on public.kommo_oauth_installations (kommo_subdomain, client_id);

create index if not exists kommo_oauth_installations_user_idx
  on public.kommo_oauth_installations (coachpro_user_id, status, updated_at desc);

create index if not exists kommo_oauth_installations_account_idx
  on public.kommo_oauth_installations (kommo_account_id, status, updated_at desc);

create or replace function public.set_updated_at_kommo_oauth_installations()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_set_updated_at_kommo_oauth_installations on public.kommo_oauth_installations;
create trigger trg_set_updated_at_kommo_oauth_installations
before update on public.kommo_oauth_installations
for each row execute function public.set_updated_at_kommo_oauth_installations();

