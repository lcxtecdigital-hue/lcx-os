/**
 * Monitoramento de canais do painel da plataforma: qual conexão ATIVA (não
 * arquivada) está com problema, de qualquer rede (WhatsApp, Instagram,
 * Messenger…). Mora em `lib/channels/` porque traduz provider em rede.
 *
 * Vocabulário real de `channel_sessions.status`: STARTING / SCAN_QR_CODE /
 * WORKING / STOPPED / FAILED.
 */
import { channelBrand } from "./presentation";

export const STATUS_MONITORADOS = ["FAILED", "STOPPED", "SCAN_QR_CODE", "STARTING"] as const;

/** Tempo de tolerância para "esperando QR / reconectando" antes de virar alerta. */
export const TOLERANCIA_DE_ESPERA_MS = 15 * 60 * 1000;

const NOME_DA_REDE: Record<string, string> = {
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  messenger: "Messenger",
  telegram: "Telegram",
  webchat: "Chat do site",
  tiktok: "TikTok",
};

export interface LinhaDeCanal {
  provider: string | null;
  social_platform?: string | null;
  status: string | null;
  display_name?: string | null;
  phone_number?: string | null;
  last_status_change_at?: string | null;
  updated_at?: string | null;
}

export function nomeDaRede(linha: Pick<LinhaDeCanal, "provider" | "social_platform">): string {
  return NOME_DA_REDE[channelBrand(linha)] ?? "Canal";
}

/** O problema da conexão, ou `null` se ela está bem (ou ainda dentro da tolerância). */
export function problemaDoCanal(
  linha: LinhaDeCanal,
  agora: number,
): { severidade: "critical" | "warning"; mensagem: string } | null {
  const rede = nomeDaRede(linha);
  const quem = [linha.display_name, linha.phone_number].find(Boolean);
  const alvo = quem ? `${rede} (${quem})` : rede;
  if (linha.status === "FAILED") return { severidade: "critical", mensagem: `${alvo}: conexão com falha` };
  if (linha.status === "STOPPED") return { severidade: "critical", mensagem: `${alvo}: desconectado` };
  if (linha.status === "SCAN_QR_CODE" || linha.status === "STARTING") {
    const desde = Date.parse(linha.last_status_change_at ?? linha.updated_at ?? "");
    if (Number.isFinite(desde) && agora - desde < TOLERANCIA_DE_ESPERA_MS) return null;
    return {
      severidade: "warning",
      mensagem:
        linha.status === "SCAN_QR_CODE" ? `${alvo}: aguardando leitura do QR Code` : `${alvo}: não terminou de conectar`,
    };
  }
  return null;
}
