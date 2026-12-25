-- Contrato online das reservas diretas. O dono cria o link em Aluguéis > Contrato; o hóspede preenche os dados, lê e
-- assina em contrato.html, que só conversa com a função 'contrato' (service role). Aqui, só o dono lê e grava.
-- O texto do contrato, as casas e os dados do locador ficam em app_config 'contrato_modelo' (gravado à parte, fora do git).
create table if not exists contratos (
  id uuid primary key default gen_random_uuid(),
  token text not null unique check (token ~ '^[A-Za-z0-9_-]{43}$'), -- 256 bits sorteados no Hub: quem tem o link abre
  booking_id uuid references bookings(id) on delete set null,
  casa text not null references properties(id),
  checkin date not null,
  checkout date not null check (checkout > checkin),
  hospedes int not null check (hospedes between 1 and 20),
  valor_diarias numeric(12,2) not null check (valor_diarias > 0), -- sem pessoa extra nem pet
  pet text,                              -- descrição do animal; vazio = sem animal
  forma_pagamento text not null default 'PIX',
  total numeric(12,2) not null,
  caucao numeric(12,2) not null,
  nome text,                             -- como o dono chama o cliente, para achar na lista
  telefone text,
  status text not null default 'aguardando' check (status in ('aguardando', 'assinado', 'cancelado')),
  expira_em timestamptz not null,
  visto_em timestamptz,                  -- primeira vez que o link foi aberto
  hospede jsonb,                         -- dados do hóspede; só entram na hora da assinatura
  documento jsonb,                       -- o contrato exatamente como foi assinado
  assinatura jsonb,                      -- {em, ip, navegador, codigo}; codigo = SHA-256 do documento
  assinado_em timestamptz,
  criado_em timestamptz not null default now()
);
create index if not exists contratos_booking on contratos (booking_id);

alter table public.contratos enable row level security;
revoke all on public.contratos from anon;
drop policy if exists dono on public.contratos;
create policy dono on public.contratos for all to authenticated using (true) with check (true);
drop policy if exists so_dono on public.contratos;
create policy so_dono on public.contratos as restrictive for all to authenticated using (public.is_owner()) with check (public.is_owner());
