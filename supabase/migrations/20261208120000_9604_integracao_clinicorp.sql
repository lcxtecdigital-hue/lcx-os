-- manifest: **Integração nativa com a agenda da Clinicorp (módulo opcional `clinicorp`, desligado de fábrica):** cria `clinicorp_connections` (UMA conexão por organização — Usuário API, Token API cifrado, assinante descoberto no teste e a configuração da clínica: profissionais oferecidos, duração, antecedência e janela de dias). RLS ligada e sem grant de sessão: só o servidor lê e grava. Desligado o módulo, as ferramentas do agente e a tela somem; a tabela fica vazia. Idempotente; espelho no apêndice do `supabase/baseline.sql`.

create table if not exists public.clinicorp_connections (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  -- "Usuário API" da Clinicorp (não é segredo sozinho; o par só vale com o token).
  api_user text not null,
  -- "Token API", cifrado por `fn_encrypt_oauth` (`lib/webhooks/secrets.ts`).
  api_token_encrypted bytea not null,
  -- O assinante descoberto no teste da conexão (`/group/list_subscribers`).
  subscriber_id text,
  -- Clínica, profissionais oferecidos, duração, antecedência e janela de dias.
  config jsonb not null default '{}'::jsonb,
  status text not null default 'connected',
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid
);

alter table public.clinicorp_connections enable row level security;
-- Só o servidor lê e grava (a credencial nunca passa por sessão de navegador).
revoke all on public.clinicorp_connections from anon, authenticated;

notify pgrst, 'reload schema';
