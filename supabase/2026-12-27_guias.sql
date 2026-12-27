-- Apresentações das casas (públicas, mandadas pelo robô) e guias de boas-vindas (privados, com a senha do Wi-Fi).
-- Os arquivos NÃO ficam no repositório. guias/<casa>.pdf só abre pela Edge Function 'guia', com o código da reserva.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('apresentacoes', 'apresentacoes', true, 20971520, array['application/pdf']),
  ('guias', 'guias', false, 20971520, array['application/pdf'])
on conflict (id) do nothing;

-- Código secreto do link do guia (o id da reserva não serve: vai no calendário enviado ao Airbnb e à Stays)
alter table bookings add column if not exists guia uuid not null default gen_random_uuid();
create unique index if not exists bookings_guia_idx on bookings (guia);
