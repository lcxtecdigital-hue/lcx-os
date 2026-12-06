/**
 * Adapter do Instagram e do Messenger pela conexão DIRETA com a Meta.
 *
 * O envio sai pela Página (`POST /{page-id}/messages`) com o token dela —
 * no Instagram também: a conta profissional responde pela Página vinculada.
 * O destino é o id da pessoa NA REDE (IGSID/PSID), que chegou no webhook e
 * mora em `providerConversationId`; não existe telefone aqui.
 *
 * A janela de 24 h é da plataforma, e a matriz (`../capabilities.ts`,
 * `freeformOutsideWindow: false`) é quem a faz valer antes de chegar aqui.
 */
import { assertDestinoResolvidoSeguro } from "@/lib/automation/outbound-ip";
import { assertSafeOutboundUrl } from "@/lib/automation/outbound-url";
import { MAX_MEDIA_BYTES, MediaTooLargeError } from "@/lib/messaging/media/types";
import { createAdminClient } from "@/lib/supabase/admin";

import { CHANNEL_PROVIDER_META_SOCIAL } from "../capabilities";
import { FalhaDeEnvioDoCanal, naturezaDoStatusHttp } from "../falha-de-envio";
import { appDaMeta } from "../meta/app";
import { credenciaisDaContaDireta } from "../meta-social/credenciais";
import { ErroDaGraph, pedirAGraph } from "../meta-social/graph";
import { socialMessageId } from "../social/catalog";
import type { ChannelAdapter, ChannelHealth, OutboundEnvelope } from "../types";

const CODIGOS = {
  notConfigured: "meta_social_not_configured",
  sendFailed: "meta_social_error",
  unknownError: "meta_social_unknown",
  throttled: "meta_social_throttled",
} as const;

const TIPO_DE_ANEXO: Record<string, string> = { image: "image", video: "video", audio: "audio", document: "file" };

/** O corpo do envio — puro, para teste. */
export function corpoDoEnvio(envelope: Pick<OutboundEnvelope, "kind" | "body" | "media">, destino: string): Record<string, unknown> {
  const base = { recipient: { id: destino }, messaging_type: "RESPONSE" };
  if (envelope.kind === "text") {
    const texto = envelope.body?.trim();
    if (!texto) throw new FalhaDeEnvioDoCanal("Mensagem de texto sem corpo.", "permanente");
    return { ...base, message: { text: envelope.body } };
  }
  const tipo = TIPO_DE_ANEXO[envelope.kind];
  if (!tipo || !envelope.media?.url) {
    throw new FalhaDeEnvioDoCanal("Este tipo de mensagem ainda não é suportado nesta rede.", "permanente");
  }
  return { ...base, message: { attachment: { type: tipo, payload: { url: envelope.media.url, is_reusable: false } } } };
}

export const metaSocialAdapter: ChannelAdapter = {
  provider: CHANNEL_PROVIDER_META_SOCIAL,
  // O endereço é sempre a thread da rede, nunca um telefone.
  resolveRecipient: (input) => (input.isGroup ? null : "provider-thread"),
  isConfigured: () => true,
  templates: undefined,
  reportConversion: undefined,

  async send(envelope: OutboundEnvelope): Promise<{ externalId: string | null }> {
    if (!envelope.providerConversationId) {
      throw new FalhaDeEnvioDoCanal("Aguarde uma mensagem do cliente para responder nesta rede.", "permanente");
    }
    const corpo = corpoDoEnvio(envelope, envelope.providerConversationId);
    const creds = await credenciaisDaContaDireta(createAdminClient(), {
      organizationId: envelope.organizationId,
      contaId: envelope.sessionRef,
    });
    if (!creds) throw new FalhaDeEnvioDoCanal("Reconecte esta conta em Conexões → Redes sociais.", "permanente");
    const { appSecret } = await appDaMeta();
    await envelope.beforeSend?.();
    let resposta: { message_id?: string } | null;
    try {
      resposta = await pedirAGraph<{ message_id?: string }>({
        metodo: "POST",
        caminho: `${encodeURIComponent(creds.paginaId)}/messages`,
        token: creds.token,
        appSecret,
        corpo,
      });
    } catch (err) {
      if (err instanceof ErroDaGraph) {
        // 613/4/17/32: limite de chamadas — desacelerar, não falhar a mensagem.
        if (err.status === 429 || [4, 17, 32, 613].includes(err.codigo ?? -1)) {
          throw new Error(`${CODIGOS.throttled}: ${err.status} ${err.message}`.trim());
        }
        // 10 / 2018278: fora da janela de 24 h — repetir não resolve.
        const natureza = err.codigo === 10 || err.codigo === 551 ? "permanente" : naturezaDoStatusHttp(err.status || 502);
        throw new FalhaDeEnvioDoCanal(
          `${CODIGOS.sendFailed}: ${err.status} ${err.codigo ?? ""} ${err.message}`.replace(/\s+/g, " ").trim(),
          natureza,
          err.status || undefined,
          err.codigo != null ? String(err.codigo) : undefined,
        );
      }
      throw err;
    }
    const mid = resposta?.message_id;
    if (!mid) {
      throw new FalhaDeEnvioDoCanal("Envio sem confirmação da Meta. Confira a conversa antes de tentar novamente.", "permanente");
    }
    // Mesmo formato do eco que volta pelo webhook: o eco reconhece o próprio envio.
    return { externalId: socialMessageId(envelope.sessionRef, mid) };
  },

  async fetchInboundMedia(input) {
    // Os anexos chegam com URL pública e temporária da CDN da Meta: sem credencial.
    assertSafeOutboundUrl(input.url);
    const url = new URL(input.url);
    await assertDestinoResolvidoSeguro(url.hostname);
    const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`meta_social_media_failed: ${res.status}`);
    if (Number(res.headers.get("content-length") ?? 0) > MAX_MEDIA_BYTES) {
      await res.body?.cancel();
      throw new MediaTooLargeError();
    }
    const buffer = Buffer.from(await res.arrayBuffer());
    if (buffer.length > MAX_MEDIA_BYTES) throw new MediaTooLargeError();
    return {
      buffer,
      mime: res.headers.get("content-type")?.split(";")[0]?.trim() || input.hintMime || "application/octet-stream",
    };
  },

  async sendTemplate() {
    throw new Error("Esta rede não usa modelos de WhatsApp.");
  },

  async checkHealth(input): Promise<ChannelHealth> {
    try {
      const creds = await credenciaisDaContaDireta(createAdminClient(), {
        organizationId: input.organizationId,
        contaId: input.sessionRef,
      });
      if (!creds) return { reachable: true, status: "FAILED", detail: "credencial_indisponivel" };
      const { appSecret } = await appDaMeta();
      await pedirAGraph({
        metodo: "GET",
        caminho: `${encodeURIComponent(creds.paginaId)}`,
        token: creds.token,
        appSecret,
        consulta: { fields: "id" },
      });
      return { reachable: true, status: "WORKING", detail: null };
    } catch (err) {
      if (err instanceof ErroDaGraph && (err.status === 400 || err.status === 401 || err.codigo === 190)) {
        return { reachable: true, status: "FAILED", detail: "Acesso removido na Meta — conecte a conta de novo." };
      }
      return { reachable: false, status: null, detail: "meta_indisponivel" };
    }
  },

  codes: CODIGOS,
};
