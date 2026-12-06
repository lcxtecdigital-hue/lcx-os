/**
 * O webhook do app da Meta para Instagram e Messenger → mensagens da ingestão.
 *
 * PURO. O app tem UM endereço para todas as organizações: quem diz de qual
 * conexão é cada evento é `entry[].id` (a conta que recebeu), casado com
 * `channel_sessions.meta_social_account_id` por quem chama.
 *
 * Formato (Plataforma do Messenger, o mesmo envelope no Instagram):
 *   { object: "page" | "instagram",
 *     entry: [{ id, time, messaging: [{ sender:{id}, recipient:{id}, timestamp,
 *       message?: { mid, text?, attachments?: [{ type, payload:{ url } }], is_echo? },
 *       read?: { mid?, watermark? }, postback?: { mid?, title, payload } }] }] }
 *
 * Assinatura: `X-Hub-Signature-256: sha256=<hex>` — HMAC-SHA256 do corpo CRU
 * com o App Secret.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

import { socialMessageId } from "../social/catalog";
import type { SocialMessage } from "../social/parser";
import type { RedeDireta } from "./login";

export const HEADER_ASSINATURA_META = "x-hub-signature-256";

export function assinaturaConfere(corpoCru: string, cabecalho: string | null, appSecret: string | null): boolean {
  if (!cabecalho || !appSecret) return false;
  const recebida = cabecalho.startsWith("sha256=") ? cabecalho.slice(7) : "";
  if (!/^[0-9a-f]{64}$/i.test(recebida)) return false;
  const esperada = createHmac("sha256", appSecret).update(corpoCru, "utf8").digest();
  const r = Buffer.from(recebida, "hex");
  return r.length === esperada.length && timingSafeEqual(r, esperada);
}

type Bruto = Record<string, unknown>;
const obj = (v: unknown): Bruto | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Bruto) : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

const TIPO_DO_ANEXO: Record<string, string> = {
  image: "image",
  audio: "audio",
  video: "video",
  file: "document",
  ig_reel: "video",
  reel: "video",
};

function dataIso(v: unknown): string | null {
  return typeof v === "number" && Number.isFinite(v) ? new Date(v > 1e11 ? v : v * 1000).toISOString() : null;
}

export interface LoteDaConta {
  contaId: string;
  rede: RedeDireta;
  /** O evento cru (para o arquivo) e a mensagem já traduzida. */
  eventos: Array<{ cru: Bruto; mensagem: SocialMessage }>;
}

/** Corpo do webhook → um lote por conta. O que não for mensagem de conversa é ignorado. */
export function traduzirWebhookDaMeta(corpo: unknown): LoteDaConta[] {
  const raiz = obj(corpo);
  const objeto = str(raiz?.object);
  if (objeto !== "page" && objeto !== "instagram") return [];
  const rede: RedeDireta = objeto === "instagram" ? "instagram" : "facebook";
  const lotes: LoteDaConta[] = [];
  for (const e of Array.isArray(raiz?.entry) ? raiz.entry : []) {
    const entrada = obj(e);
    const contaId = str(entrada?.id) ?? (typeof entrada?.id === "number" ? String(entrada.id) : null);
    if (!contaId) continue;
    const eventos: LoteDaConta["eventos"] = [];
    for (const m of Array.isArray(entrada?.messaging) ? entrada.messaging : []) {
      const ev = obj(m);
      if (!ev) continue;
      const traduzida = traduzirEvento(ev, contaId, rede);
      if (traduzida) eventos.push({ cru: ev, mensagem: traduzida });
    }
    if (eventos.length > 0) lotes.push({ contaId, rede, eventos });
  }
  return lotes;
}

function traduzirEvento(ev: Bruto, contaId: string, rede: RedeDireta): SocialMessage | null {
  const remetente = str(obj(ev.sender)?.id);
  const destinatario = str(obj(ev.recipient)?.id);
  const base = {
    platform: rede,
    accountId: contaId,
    referral: null,
    identity: { phone: null, bsuid: null, anchor: null, username: null, displayName: null },
  };

  // Leitura (Instagram traz o `mid` lido). Sem `mid` não há o que marcar.
  const lida = obj(ev.read);
  if (lida) {
    const mid = str(lida.mid);
    if (!mid || !remetente) return null;
    return {
      ...base,
      participantId: remetente,
      conversationId: remetente,
      externalId: socialMessageId(contaId, mid),
      direction: "outbound",
      kind: "status",
      status: "read",
      statusAt: dataIso(ev.timestamp),
      text: null,
      sentAt: null,
      attachments: [],
    };
  }

  const postback = obj(ev.postback);
  const mensagem = obj(ev.message);
  if (!mensagem && !postback) return null;
  const eco = mensagem?.is_echo === true;
  // No eco quem enviou foi a própria conta: o contato é o destinatário.
  const participante = eco ? destinatario : remetente;
  if (!participante || participante === contaId) return null;
  const mid = str(mensagem?.mid) ?? str(postback?.mid);
  if (!mid) return null;

  const anexos = (Array.isArray(mensagem?.attachments) ? mensagem.attachments : [])
    .map((a) => obj(a))
    .map((a) => ({ tipo: str(a?.type), url: str(obj(a?.payload)?.url) }))
    .filter((a): a is { tipo: string; url: string } => !!a.tipo && !!a.url && /^https:\/\//.test(a.url))
    .map((a) => ({ type: TIPO_DO_ANEXO[a.tipo] ?? "document", url: a.url }));

  const texto =
    str(mensagem?.text) ??
    str(postback?.title) ??
    (anexos.length === 0 && Array.isArray(mensagem?.attachments) && mensagem.attachments.length > 0
      ? "[anexo recebido]"
      : null);
  if (!texto && anexos.length === 0) return null;

  return {
    ...base,
    participantId: participante,
    conversationId: participante,
    externalId: socialMessageId(contaId, mid),
    direction: eco ? "outbound" : "inbound",
    kind: "message",
    ...(eco ? { status: "sent" as const } : {}),
    text: texto,
    sentAt: dataIso(ev.timestamp),
    attachments: anexos,
  };
}
