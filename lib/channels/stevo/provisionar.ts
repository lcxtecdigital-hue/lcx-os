/**
 * Criar uma instância NOVA na conta Stevo da instalação e parear o número pelo
 * QR Code mostrado dentro do CRM — sem o cliente abrir o painel do provedor.
 *
 *   1. `POST /v1/instances` cria a instância (ocupa um slot da conta);
 *   2. `conectarInstanciaHospedada` grava a conexão (webhook de conta incluso);
 *      se a gravação falhar, a instância é apagada para devolver o slot;
 *   3. a tela pede o QR (`GET /v1/instances/{id}/qr`) e consulta o estado até
 *      o número parear.
 *
 * Toda leitura de sessão leva `organization_id`: o client é de service role.
 */
import { randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import QRCode from "qrcode";

import { CHANNEL_PROVIDER_STEVO } from "../capabilities";
import { buscarInstancia, StevoApiError, stevoRequest } from "./client";
import { conectarInstanciaHospedada, idDaInstanciaColada } from "./connect";

export type Desfecho<T> = { ok: true; valor: T } | { ok: false; reason: string; status: number };

/** Mensagem para a pessoa a partir do erro da API de Gestão. */
export function motivoDoErro(err: unknown): { reason: string; status: number } {
  if (err instanceof StevoApiError) {
    if (err.code === "stevo_not_configured") {
      return { reason: "A chave da conta (STEVO_API_KEY) não está configurada nesta instalação.", status: 422 };
    }
    if (err.code === "no_available_slot") {
      return { reason: "Sem instância disponível na conta do provedor. Libere ou contrate mais um slot.", status: 409 };
    }
    if (err.code === "key_restricted" || err.status === 401 || err.status === 403) {
      return { reason: "A chave da conta não tem permissão para criar instâncias.", status: 422 };
    }
    if (err.code === "not_ready" || err.status === 409) {
      return { reason: "O QR Code ainda está sendo gerado. Aguarde alguns segundos.", status: 409 };
    }
    if (err.status === 404) return { reason: "A instância não existe mais no provedor.", status: 404 };
  }
  return { reason: "Não foi possível falar com o provedor. Tente de novo.", status: 502 };
}

/** Nome válido para a instância (3 a 60 caracteres). */
export function nomeDaInstancia(nome: string | null | undefined): string {
  const limpo = (nome ?? "").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 60);
  return limpo.length >= 3 ? limpo : "WhatsApp LCX";
}

/** Converte o QR que o provedor devolve (data-URI, base64 de PNG ou o texto do QR) em data-URI de imagem. */
export async function qrComoImagem(qr: unknown): Promise<string | null> {
  if (typeof qr !== "string" || !qr.trim()) return null;
  const v = qr.trim();
  if (v.startsWith("data:image/")) return v;
  if (/^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(v)) return `data:image/png;base64,${v}`;
  return QRCode.toDataURL(v, { margin: 1, width: 280 });
}

/** Cria a instância e grava a conexão. Em falha depois de criar, apaga a instância (devolve o slot). */
export async function criarEConectarInstancia(
  admin: SupabaseClient,
  input: { organizationId: string; nome: string; baseUrlPublica: string; userId: string; requestId: string },
): Promise<Desfecho<{ channelSessionId: string; instanceId: string }>> {
  let id: string | null = null;
  try {
    const criada = await stevoRequest<Record<string, unknown>>("POST", "/v1/instances", {
      name: nomeDaInstancia(input.nome),
      engine: "smv2",
      external_ref: `lcx:${input.organizationId}:${randomBytes(4).toString("hex")}`,
      metadata: { origem: "lcx-os", organization_id: input.organizationId },
    });
    const inst = (criada && typeof criada.instance === "object" ? criada.instance : criada) as Record<string, unknown>;
    id = typeof inst?.id === "string" ? idDaInstanciaColada(inst.id) : null;
  } catch (err) {
    return { ok: false, ...motivoDoErro(err) };
  }
  if (!id) return { ok: false, reason: "O provedor não devolveu a instância criada.", status: 502 };

  const r = await conectarInstanciaHospedada(admin, { ...input, instanceId: id });
  if (!r.ok) {
    await stevoRequest("DELETE", `/v1/instances/${encodeURIComponent(id)}`).catch(() => undefined);
    return { ok: false, reason: r.reason, status: r.status };
  }
  return { ok: true, valor: { channelSessionId: r.channelSessionId, instanceId: id } };
}

/** A instância de uma conexão DESTA organização (só as criadas pela chave de conta têm QR aqui). */
async function instanciaDaConexao(
  admin: SupabaseClient,
  organizationId: string,
  channelSessionId: string,
): Promise<string | null> {
  const { data } = await admin
    .from("channel_sessions")
    .select("stevo_instance_id")
    .eq("organization_id", organizationId)
    .eq("id", channelSessionId)
    .eq("provider", CHANNEL_PROVIDER_STEVO)
    .is("archived_at", null)
    .maybeSingle();
  const ref = (data as { stevo_instance_id: string | null } | null)?.stevo_instance_id ?? null;
  // Conexões por credenciais guardam `<nome>@<servidor>`: o QR delas é no painel.
  return ref ? idDaInstanciaColada(ref) : null;
}

export interface EstadoDoPareamento {
  conectado: boolean;
  telefone: string | null;
  qr: string | null;
  codigo: string | null;
}

/**
 * Estado do pareamento: se já conectou, atualiza a conexão (WORKING + número);
 * senão devolve o QR atual (e o código de pareamento, se houver).
 */
export async function pareamentoDaConexao(
  admin: SupabaseClient,
  input: { organizationId: string; channelSessionId: string; renovar?: boolean },
): Promise<Desfecho<EstadoDoPareamento>> {
  const id = await instanciaDaConexao(admin, input.organizationId, input.channelSessionId);
  if (!id) return { ok: false, reason: "Esta conexão não tem QR Code por aqui.", status: 404 };
  try {
    const inst = await buscarInstancia(id);
    if (inst.connected) {
      const telefone = inst.phone_number ? `+${inst.phone_number.replace(/\D/g, "")}` : null;
      await admin
        .from("channel_sessions")
        .update({ status: "WORKING", ...(telefone ? { phone_number: telefone } : {}) })
        .eq("organization_id", input.organizationId)
        .eq("id", input.channelSessionId);
      return { ok: true, valor: { conectado: true, telefone, qr: null, codigo: null } };
    }
    if (input.renovar) {
      await stevoRequest("POST", `/v1/instances/${encodeURIComponent(id)}/qr/refresh`);
    }
    const r = await stevoRequest<{ qr?: unknown; pairing_code?: unknown }>("GET", `/v1/instances/${encodeURIComponent(id)}/qr`);
    return {
      ok: true,
      valor: {
        conectado: false,
        telefone: null,
        qr: await qrComoImagem(r?.qr),
        codigo: typeof r?.pairing_code === "string" ? r.pairing_code : null,
      },
    };
  } catch (err) {
    return { ok: false, ...motivoDoErro(err) };
  }
}

/** Apaga a instância no provedor (libera o slot). A conexão é arquivada depois pela rota de sessões. */
export async function liberarInstancia(
  admin: SupabaseClient,
  input: { organizationId: string; channelSessionId: string },
): Promise<Desfecho<null>> {
  const id = await instanciaDaConexao(admin, input.organizationId, input.channelSessionId);
  if (!id) return { ok: false, reason: "Esta conexão não pode ser apagada por aqui.", status: 404 };
  try {
    await stevoRequest("DELETE", `/v1/instances/${encodeURIComponent(id)}`);
  } catch (err) {
    if (!(err instanceof StevoApiError && err.status === 404)) return { ok: false, ...motivoDoErro(err) };
  }
  return { ok: true, valor: null };
}
