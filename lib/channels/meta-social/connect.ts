/**
 * Instagram e Messenger DIRETOS — conectar, receber e desconectar.
 *
 * Fala com a Meta por `./login.ts`, traduz por `./webhook.ts` e grava aqui.
 * As rotas do app chamam só `../redes-diretas.ts`, que reexporta o que precisam
 * sem nomear o provedor (doutrina de `lint:channels`).
 *
 * ─── Por que a volta não depende do cookie ──────────────────────────────────
 *
 * A volta do login chega por navegação vinda de facebook.com, e o cookie de
 * sessão (SameSite=Strict) não viaja nela. Quem liga a volta à ida é o ESTADO
 * assinado (`../estado-da-volta.ts`, o mesmo do número oficial por um clique):
 * organização, pessoa, rede e nome do canal, com HMAC e prazo de 30 minutos.
 * O `code` da Meta só vale trocado com o App Secret, que só este servidor tem.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";

import { metadataInicialDoCanal } from "@/lib/ai/elegibilidade/pre-go-live";
import { graphVersion } from "@/lib/graph-version";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { encryptWebhookSecret } from "@/lib/webhooks/secrets";

import { CHANNEL_PROVIDER_META_SOCIAL } from "../capabilities";
import { emitirEstadoDaVolta, verificarEstadoDaVolta } from "../estado-da-volta";
import { appDaMeta } from "../meta/app";
import { ingestZernioInbound } from "../zernio/ingest";
import {
  desinscreverPagina,
  inscreverPagina,
  listarContasAutorizadas,
  montarUrlDeLogin,
  trocarCodigoPorToken,
  REDES_DIRETAS,
  type RedeDireta,
} from "./login";
import { credenciaisDaContaDireta } from "./credenciais";
import { traduzirWebhookDaMeta } from "./webhook";

export { credenciaisDaContaDireta };

export const CAMINHO_DA_VOLTA = "/api/v1/meta-social/retorno";

export class ErroDaRedeDireta extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 422,
  ) {
    super(message);
    this.name = "ErroDaRedeDireta";
  }
}

function texto(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export interface AppDasRedesDiretas {
  appId: string;
  appSecret: string;
  configs: Partial<Record<RedeDireta, string>>;
}

/** App, segredo e configurações — banco primeiro, `.env` como piso. `null` = não configurado. */
export async function appDasRedesDiretas(): Promise<AppDasRedesDiretas | null> {
  let linha: Record<string, unknown> | null = null;
  try {
    const { data } = await createAdminClient()
      .from("platform_meta_app")
      .select("app_id, social_instagram_config_id, social_messenger_config_id")
      .eq("id", 1)
      .maybeSingle();
    linha = (data as Record<string, unknown> | null) ?? null;
  } catch {
    linha = null;
  }
  const appId = texto(linha?.app_id) || texto(process.env.META_APP_ID);
  const { appSecret } = await appDaMeta();
  if (!appId || !appSecret) return null;
  const instagram = texto(linha?.social_instagram_config_id) || texto(process.env.META_SOCIAL_INSTAGRAM_CONFIG_ID);
  const facebook = texto(linha?.social_messenger_config_id) || texto(process.env.META_SOCIAL_MESSENGER_CONFIG_ID);
  return {
    appId,
    appSecret,
    configs: { ...(instagram ? { instagram } : {}), ...(facebook ? { facebook } : {}) },
  };
}

/** As redes que esta instalação consegue conectar agora (app + configuração). */
export async function redesDiretasDisponiveis(): Promise<RedeDireta[]> {
  const app = await appDasRedesDiretas();
  return app ? REDES_DIRETAS.filter((r) => !!app.configs[r]) : [];
}

// O nome do canal viaja no estado como base64url: sem ponto, que separa a carga.
function perfilDoEstado(rede: RedeDireta, nome: string): string {
  return `${rede}~${Buffer.from(nome.slice(0, 60), "utf8").toString("base64url") || "-"}`;
}
function lerPerfilDoEstado(perfil: string): { rede: RedeDireta; nome: string } | null {
  const [rede, nome = ""] = perfil.split("~");
  if (!REDES_DIRETAS.includes(rede as RedeDireta)) return null;
  return { rede: rede as RedeDireta, nome: nome === "-" ? "" : Buffer.from(nome, "base64url").toString("utf8") };
}

export async function iniciarConexaoDireta(input: {
  organizationId: string;
  userId: string;
  rede: RedeDireta;
  nomeDoCanal: string;
  publicBase: string;
  segredo: string;
}): Promise<{ url: string }> {
  const app = await appDasRedesDiretas();
  const configId = app?.configs[input.rede];
  if (!app || !configId) {
    throw new ErroDaRedeDireta(
      "rede_direta_nao_configurada",
      "A conexão com esta rede ainda não foi configurada pelo administrador da plataforma.",
      503,
    );
  }
  const estado = emitirEstadoDaVolta(
    { organizationId: input.organizationId, userId: input.userId, profileId: perfilDoEstado(input.rede, input.nomeDoCanal.trim()) },
    { segredo: input.segredo, agora: new Date() },
  );
  return {
    url: montarUrlDeLogin({
      appId: app.appId,
      configId,
      redirectUri: `${input.publicBase.replace(/\/+$/, "")}${CAMINHO_DA_VOLTA}`,
      estado,
      versao: graphVersion(),
    }),
  };
}

/**
 * A conta já atende por alguma conexão ativa? De QUALQUER organização, de
 * propósito: é o que permite recusar a conta que já é de outra empresa.
 */
async function contaEmUso(
  admin: SupabaseClient,
  contaId: string,
): Promise<{ id: string; organization_id: string } | null> {
  const { data, error } = await admin
    .from("channel_sessions")
    .select("id, organization_id")
    .eq("provider", CHANNEL_PROVIDER_META_SOCIAL)
    .eq("meta_social_account_id", contaId)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw new ErroDaRedeDireta("consulta_falhou", "Não foi possível conferir a conta agora.", 503);
  return (data as { id: string; organization_id: string } | null) ?? null;
}

export interface DesfechoDaVolta {
  organizationId: string;
  userId: string;
  rede: RedeDireta;
  conectadas: Array<{ channelSessionId: string; nome: string; webhookInscrito: boolean }>;
  emOutraEmpresa: number;
}

export async function concluirConexaoDireta(
  admin: SupabaseClient,
  input: { estado: string; code: string; publicBase: string; segredo: string },
): Promise<DesfechoDaVolta> {
  const estado = verificarEstadoDaVolta(input.estado, { segredo: input.segredo, agora: new Date() });
  if (!estado) throw new ErroDaRedeDireta("estado_invalido", "O link de conexão venceu. Comece de novo.", 400);
  const perfil = lerPerfilDoEstado(estado.profileId);
  if (!perfil) throw new ErroDaRedeDireta("estado_invalido", "O link de conexão venceu. Comece de novo.", 400);
  const app = await appDasRedesDiretas();
  if (!app) throw new ErroDaRedeDireta("rede_direta_nao_configurada", "A conexão com a Meta não está configurada.", 503);

  const token = await trocarCodigoPorToken({
    appId: app.appId,
    appSecret: app.appSecret,
    redirectUri: `${input.publicBase.replace(/\/+$/, "")}${CAMINHO_DA_VOLTA}`,
    code: input.code,
  });
  const contas = await listarContasAutorizadas({ token, appSecret: app.appSecret, rede: perfil.rede });
  if (contas.length === 0) {
    throw new ErroDaRedeDireta(
      perfil.rede === "instagram" ? "sem_instagram" : "sem_pagina",
      perfil.rede === "instagram"
        ? "Nenhuma conta profissional do Instagram foi autorizada. Confira se a conta é Profissional e está vinculada a uma Página."
        : "Nenhuma Página foi autorizada no login.",
    );
  }

  const conectadas: DesfechoDaVolta["conectadas"] = [];
  let emOutraEmpresa = 0;
  for (const conta of contas) {
    const existente = await contaEmUso(admin, conta.contaId);
    if (existente && existente.organization_id !== estado.organizationId) {
      emOutraEmpresa += 1;
      continue;
    }
    let webhookInscrito = false;
    try {
      await inscreverPagina({ paginaId: conta.paginaId, tokenDaPagina: conta.tokenDaPagina, appSecret: app.appSecret });
      webhookInscrito = true;
    } catch (err) {
      logger.warn("[meta_social] inscrição da Página no webhook falhou", {
        organization_id: estado.organizationId,
        erro: err instanceof Error ? err.message : String(err),
      });
    }
    const tokenCifrado = await encryptWebhookSecret(admin, conta.tokenDaPagina);
    const segredoInerte = await encryptWebhookSecret(admin, randomBytes(32).toString("hex"));
    if (!tokenCifrado || !segredoInerte) {
      throw new ErroDaRedeDireta("cifra_indisponivel", "Cifra indisponível nesta instalação — a conexão não foi gravada.", 500);
    }
    const nome = (contas.length === 1 && perfil.nome) || conta.nome;
    const campos = {
      meta_social_page_id: conta.paginaId,
      meta_social_token_encrypted: tokenCifrado,
      display_name: nome,
      status: webhookInscrito ? "WORKING" : "FAILED",
    };
    if (existente) {
      const { error } = await admin
        .from("channel_sessions")
        .update(campos)
        .eq("id", existente.id)
        .eq("organization_id", estado.organizationId);
      if (error) throw new ErroDaRedeDireta("gravacao_falhou", "Não foi possível atualizar a conexão.", 500);
      conectadas.push({ channelSessionId: existente.id, nome, webhookInscrito });
      continue;
    }
    const { data, error } = await admin
      .from("channel_sessions")
      .insert({
        ...campos,
        organization_id: estado.organizationId,
        provider: CHANNEL_PROVIDER_META_SOCIAL,
        meta_social_account_id: conta.contaId,
        webhook_secret_encrypted: segredoInerte,
        created_by: estado.userId,
        metadata: {
          ...metadataInicialDoCanal(),
          social_platform: perfil.rede,
          ...(conta.usuario ? { social_username: conta.usuario } : {}),
        },
      })
      .select("id")
      .maybeSingle();
    const id = (data as { id: string } | null)?.id;
    if (error || !id) {
      throw new ErroDaRedeDireta("gravacao_falhou", error?.message ?? "Não foi possível gravar a conexão.", 500);
    }
    conectadas.push({ channelSessionId: id, nome, webhookInscrito });
  }
  return { organizationId: estado.organizationId, userId: estado.userId, rede: perfil.rede, conectadas, emOutraEmpresa };
}

/**
 * O corpo do webhook (já com a assinatura conferida por quem chama) → ingestão.
 * Conta sem conexão ativa é ignorada: o app recebe eventos de qualquer conta
 * que um dia o autorizou.
 */
export async function receberWebhookDireto(
  admin: SupabaseClient,
  corpo: unknown,
): Promise<{ recebidos: number; ignorados: number }> {
  let recebidos = 0;
  let ignorados = 0;
  for (const lote of traduzirWebhookDaMeta(corpo)) {
    const { data, error } = await admin
      .from("channel_sessions")
      .select("id, organization_id")
      .eq("provider", CHANNEL_PROVIDER_META_SOCIAL)
      .eq("meta_social_account_id", lote.contaId)
      .is("archived_at", null)
      .maybeSingle();
    if (error) throw new Error("meta_social_session_lookup_failed");
    const sessao = data as { id: string; organization_id: string } | null;
    if (!sessao) {
      ignorados += lote.eventos.length;
      continue;
    }
    for (const ev of lote.eventos) {
      try {
        await ingestZernioInbound(admin, {
          organizationId: sessao.organization_id,
          channelSessionId: sessao.id,
          payload: ev.cru,
          socialMessage: ev.mensagem,
        });
        recebidos += 1;
      } catch (err) {
        // Uma mensagem com defeito não derruba o lote: a Meta reentregaria tudo.
        logger.warn("[meta_social] ingestão de evento falhou", {
          organization_id: sessao.organization_id,
          erro: err instanceof Error ? err.message : String(err),
        });
        ignorados += 1;
      }
    }
  }
  return { recebidos, ignorados };
}

/** Desconecta: tira a Página do webhook (melhor esforço) e arquiva a conexão. */
export async function desconectarContaDireta(
  admin: SupabaseClient,
  input: { organizationId: string; channelSessionId: string },
): Promise<boolean> {
  const { data } = await admin
    .from("channel_sessions")
    .select("meta_social_account_id")
    .eq("id", input.channelSessionId)
    .eq("organization_id", input.organizationId)
    .eq("provider", CHANNEL_PROVIDER_META_SOCIAL)
    .is("archived_at", null)
    .maybeSingle();
  const contaId = (data as { meta_social_account_id?: string } | null)?.meta_social_account_id;
  if (!contaId) return false;
  const creds = await credenciaisDaContaDireta(admin, { organizationId: input.organizationId, contaId });
  const app = await appDasRedesDiretas();
  if (creds && app) {
    try {
      await desinscreverPagina({ paginaId: creds.paginaId, tokenDaPagina: creds.token, appSecret: app.appSecret });
    } catch {
      // A Página pode ter sido removida ou o acesso revogado: arquivar mesmo assim.
    }
  }
  const { error } = await admin
    .from("channel_sessions")
    .update({ archived_at: new Date().toISOString(), status: "STOPPED" })
    .eq("id", input.channelSessionId)
    .eq("organization_id", input.organizationId);
  return !error;
}

/** Lista as conexões diretas da organização (para a tela). */
export async function listarContasDiretas(admin: SupabaseClient, organizationId: string) {
  const { data, error } = await admin
    .from("channel_sessions")
    .select("id, display_name, status, metadata, created_at")
    .eq("organization_id", organizationId)
    .eq("provider", CHANNEL_PROVIDER_META_SOCIAL)
    .is("archived_at", null)
    .order("created_at", { ascending: true });
  if (error) throw new Error("meta_social_list_failed");
  return ((data ?? []) as Array<{ id: string; display_name: string | null; status: string; metadata: Record<string, unknown> | null }>).map(
    (l) => ({
      id: l.id,
      nome: l.display_name ? l.display_name : "",
      status: l.status,
      rede: typeof l.metadata?.social_platform === "string" ? (l.metadata.social_platform as string) : null,
      usuario: typeof l.metadata?.social_username === "string" ? (l.metadata.social_username as string) : null,
    }),
  );
}
