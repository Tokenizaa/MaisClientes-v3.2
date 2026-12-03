-- Adiciona coluna user_id à tabela places para permitir isolamento de dados por usuário
-- no nível do estabelecimento (além do isolamento via scrape_jobs -> user_id).
alter table public.places
  add column if not exists user_id text references public.app_users(id) on delete cascade;

create index if not exists places_user_id_idx on public.places(user_id);

-- Backfill: propaga o user_id do scrape_jobs para os places existentes
update public.places p
   set user_id = j.user_id
  from public.scrape_jobs j
 where p.job_id = j.id
   and p.user_id is null;
