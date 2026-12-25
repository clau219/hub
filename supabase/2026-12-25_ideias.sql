-- Agente de ideias (função 'ideias', aba Ideias): até 5 propostas por semana para o dono aprovar, guardar ou recusar.
-- Só o dono lê e grava. A agência do Instagram lê as ideias de post aprovadas pela função, nunca direto da tabela.
-- Situação da última rodada em app_config 'ideias_status'.
create table if not exists ideias (
  id uuid primary key default gen_random_uuid(),
  negocio text not null check (negocio in ('casas', 'argila')),
  tipo text not null check (tipo in ('post', 'negocio')),
  titulo text not null,
  resumo text,
  motivo text,                           -- por que agora, com os números
  ganho text,
  custo numeric(12,2) not null default 0,
  custo_detalhe text,
  quem text not null default 'claude' check (quem in ('agencia', 'claude', 'claudio')),
  trabalho text,                         -- o que sobra para o dono
  passos jsonb not null default '[]',
  orientacao text,                       -- só post: o que a agência recebe (texto público)
  nao_antes date,
  nao_depois date,
  conferir jsonb not null default '[]',  -- números do motivo que não estavam nos dados
  status text not null default 'nova' check (status in ('nova', 'aprovada', 'guardada', 'recusada')),
  motivo_recusa text,
  decidido_em timestamptz,
  task_id uuid references tasks(id) on delete set null, -- negócio aprovado vira tarefa
  usada_em timestamptz,                  -- post publicado
  link text,
  barrada text,                          -- por que a agência não conseguiu fazer o post
  resultado text check (resultado in ('funcionou', 'nao_funcionou')),
  modelo text,
  criado_em timestamptz not null default now()
);

alter table public.ideias enable row level security;
revoke all on public.ideias from anon;
drop policy if exists dono on public.ideias;
create policy dono on public.ideias for all to authenticated using (true) with check (true);
drop policy if exists so_dono on public.ideias;
create policy so_dono on public.ideias as restrictive for all to authenticated using (public.is_owner()) with check (public.is_owner());

-- Segunda às 7h47 em Pipa; 8h17 é a segunda tentativa (não faz nada se a primeira deu certo). Conferência diária às 22h37, sem IA.
select cron.unschedule(jobname) from cron.job where jobname in ('ideias-segunda', 'ideias-segunda-2', 'ideias-conferir');
select cron.schedule(nome, quando, format($$
  select net.http_post(
    url := 'https://ovcetvmvbeskgonjruvq.supabase.co/functions/v1/ideias',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-hub-cron', (select value from app_secrets where key = 'cron_token')),
    body := %L::jsonb,
    timeout_milliseconds := 150000)
$$, corpo))
from (values ('ideias-segunda', '47 10 * * 1', '{"acao":"gerar"}'), ('ideias-segunda-2', '17 11 * * 1', '{"acao":"gerar"}'),
  ('ideias-conferir', '37 1 * * *', '{"acao":"conferir"}')) as v(nome, quando, corpo);
