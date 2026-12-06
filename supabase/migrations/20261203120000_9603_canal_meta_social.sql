-- manifest: Instagram e Messenger pela conexão DIRETA com a Meta (login unificado do app da instalação) entram no seam de canais como provedor `meta_social` — a sessão guarda a conta (IG ou Página), a Página e o token cifrado; o app da instalação ganha os ids de configuração do login. A conversa continua `instagram`/`facebook`.
--
-- ─── O que entra ───────────────────────────────────────────────────────────
--
--   1. `channel_sessions.meta_social_account_id`: o id da conta que RECEBE —
--      o id profissional do Instagram ou o id da Página. É o `sessionRef` deste
--      canal e a chave por onde o webhook único do app acha a sessão (`entry.id`).
--   2. `meta_social_page_id`: a Página por onde o envio sai (no Instagram, a
--      Página vinculada à conta). `meta_social_token_encrypted`: o token da
--      Página, cifrado por `fn_encrypt_oauth`. Nunca volta para a tela nem log.
--   3. `'meta_social'` em `channel_sessions_provider_check`, o ramo dele em
--      `channel_sessions_provider_ref_check` e em `webhook_events_log_provider_check`.
--   4. Índice único da conta ativa: duas conexões ativas na MESMA conta
--      entregariam a conversa de um cliente na caixa de entrada de outro.
--   5. `platform_meta_app.social_instagram_config_id` e
--      `social_messenger_config_id`: as configurações do Login do Facebook para
--      Empresas. Não são segredo (vão na URL do login).
--
-- Reaplicável: `add column if not exists`, cada constraint trocada num `do`.

alter table public.channel_sessions
  add column if not exists meta_social_account_id text,
  add column if not exists meta_social_page_id text,
  add column if not exists meta_social_token_encrypted bytea;

do $$
begin
  alter table public.channel_sessions drop constraint if exists channel_sessions_provider_check;
  alter table public.channel_sessions add constraint channel_sessions_provider_check
    check (provider = any (array['waha'::text, 'meta_cloud'::text, 'zernio'::text,
                                 'wacalls'::text, 'zernio_social'::text, 'datafy'::text,
                                 'telegram'::text, 'webchat'::text, 'stevo'::text,
                                 'meta_social'::text]));

  alter table public.channel_sessions drop constraint if exists channel_sessions_provider_ref_check;
  alter table public.channel_sessions add constraint channel_sessions_provider_ref_check check (
    (provider = 'waha'       and waha_session_name    is not null) or
    (provider = 'meta_cloud' and meta_phone_number_id is not null) or
    (provider in ('zernio', 'zernio_social') and zernio_account_id is not null) or
    (provider = 'wacalls'    and wacalls_session_id    is not null) or
    (provider = 'datafy'     and datafy_phone_number_id is not null) or
    (provider = 'telegram'   and telegram_bot_id      is not null) or
    (provider = 'webchat'    and webchat_public_key   is not null) or
    (provider = 'stevo'      and stevo_instance_id    is not null) or
    (provider = 'meta_social' and meta_social_account_id is not null)
  );
end
$$;

do $$
begin
  alter table public.webhook_events_log drop constraint if exists webhook_events_log_provider_check;
  alter table public.webhook_events_log add constraint webhook_events_log_provider_check
    check (provider in (
      'waha', 'nuvemshop', 'generic', 'meta_cloud', 'zernio', 'datafy',
      'stripe', 'asaas', 'efi', 'telegram', 'stevo', 'meta_social'
    ));
end
$$;

create unique index if not exists channel_sessions_meta_social_account_ativa_unique
  on public.channel_sessions (meta_social_account_id)
  where archived_at is null and meta_social_account_id is not null;

alter table public.platform_meta_app
  add column if not exists social_instagram_config_id text,
  add column if not exists social_messenger_config_id text;

notify pgrst, 'reload schema';
