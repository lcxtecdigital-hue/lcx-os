/**
 * GET /api/v1/meta-social/retorno — a volta do login da Meta (Instagram/Messenger).
 *
 * Retorno de NAVEGADOR: todo desfecho volta para Conexões por PÁGINA-PONTE
 * (`respostaDePonte`), nunca por redirect — a navegação começou em facebook.com
 * e o cookie Strict só viaja quando um documento nosso dispara a seguinte.
 *
 * Sem sessão aqui, por construção: quem prova organização e pessoa é o estado
 * assinado; quem prova a conta é a Meta, ao trocar o `code` pelo App Secret.
 */
import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";

import { audit } from "@/lib/audit";
import { marcaDaSaida } from "@/lib/branding/saida";
import { respostaDePonte } from "@/lib/auth/ponte-de-volta";
import { ErroDaRedeDireta, concluirConexaoDireta } from "@/lib/channels/redes-diretas";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";
import { basePublicaConfiguradaDaInstalacao } from "@/lib/webhooks/url-publica";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const DESTINO = "/app/connections?aba=sociais";

async function voltar(parametro: string, mensagem: string): Promise<Response> {
  const marca = await marcaDaSaida(null).catch(() => ({ nome: "LCX OS" }));
  return respostaDePonte(`${DESTINO}&${parametro}`, marca.nome, mensagem);
}

export async function GET(req: NextRequest): Promise<Response> {
  const q = req.nextUrl.searchParams;
  // Quem clicou "Cancelar" na Meta volta por aqui: não é falha.
  if (q.get("error")) return voltar("rede=cancelado", "Conexão cancelada. Voltando…");
  const code = q.get("code");
  const estado = q.get("state");
  if (!code || !estado) return voltar("rede=erro_estado", "Link de conexão incompleto. Voltando…");
  const publicBase = basePublicaConfiguradaDaInstalacao({ aceitarMaquinaLocal: false });
  if (!publicBase) return voltar("rede=erro_config", "Configuração incompleta. Voltando…");

  const requestId = randomUUID();
  try {
    const r = await concluirConexaoDireta(createAdminClient(), { estado, code, publicBase, segredo: env.INTERNAL_SECRET });
    for (const c of r.conectadas) {
      void audit({
        action: "channel.connected",
        actorUserId: r.userId,
        organizationId: r.organizationId,
        resourceType: "channel_session",
        resourceId: c.channelSessionId,
        requestId,
        metadata: { origem: "rede_direta", rede: r.rede, webhook_inscrito: c.webhookInscrito },
      });
    }
    if (r.conectadas.length === 0 && r.emOutraEmpresa > 0) {
      return voltar("rede=erro_outra_empresa", "Esta conta já está conectada em outra empresa. Voltando…");
    }
    return voltar(`rede=ok&n=${r.conectadas.length}`, "Conta conectada. Voltando…");
  } catch (erro) {
    if (erro instanceof ErroDaRedeDireta) return voltar(`rede=erro_${erro.code}`, "A conexão não foi concluída. Voltando…");
    logger.warn("[meta-social.retorno] conexão não concluída", {
      erro: erro instanceof Error ? erro.message : String(erro),
    });
    return voltar("rede=erro_meta", "A Meta não concluiu a conexão. Voltando…");
  }
}
