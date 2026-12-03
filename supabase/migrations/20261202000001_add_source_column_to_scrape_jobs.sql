-- Adiciona coluna 'source' à tabela scrape_jobs para diferenciar a origem da coleta:
-- 'remote' = scraping via Durable Object / navegador remoto (Cloudflare Browserless)
-- 'browser_extension' = coleta feita pela extensão do navegador do usuário
alter table public.scrape_jobs
  add column if not exists source text check (source in ('remote', 'browser_extension'));

-- Define valor padrão para jobs existentes que não possuem a coluna preenchida
update public.scrape_jobs
   set source = 'remote'
 where source is null;

-- Índice para consultas frequentes por origem
create index if not exists scrape_jobs_source_idx on public.scrape_jobs(source);
