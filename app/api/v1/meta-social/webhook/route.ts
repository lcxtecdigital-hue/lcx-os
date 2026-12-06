/**
 * GET  /api/v1/meta-social/webhook — o handshake da Meta (hub.challenge).
 * POST /api/v1/meta-social/webhook — mensagens do Instagram e do Messenger.
 *
 * UM endereço para todas as organizações (é o do app da instalação). A
 * assinatura `X-Hub-Signature-256` com o App Secret autentica o corpo; quem diz
 * de qual conexão é cada evento é a conta do evento, casada com a sessão.
 */
import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";

import {
  HEADER_ASSINATURA_META,
  appDaInstalacaoNaMeta,
  assinaturaConfere,
  receberWebhookDireto,
} from "@/lib/channels/redes-diretas";
import { fail } from "@/lib/api/wrappers";
import { logger } from "@/lib/logger";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function iguais(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function GET(req: NextRequest): Promise<Response> {
  const q = req.nextUrl.searchParams;
  const { verifyToken } = await appDaInstalacaoNaMeta();
  const token = q.get("hub.verify_token") ?? "";
  const desafio = q.get("hub.challenge") ?? "";
  if (q.get("hub.mode") === "subscribe" && verifyToken && iguais(token, verifyToken) && /^[A-Za-z0-9_-]{1,200}$/.test(desafio)) {
    return new Response(desafio, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return fail("forbidden", "Token de verificação inválido.", 403);
}

export async function POST(req: NextRequest): Promise<Response> {
  const cru = await req.text();
  const { appSecret } = await appDaInstalacaoNaMeta();
  if (!assinaturaConfere(cru, req.headers.get(HEADER_ASSINATURA_META), appSecret)) {
    return fail("unauthorized", "Assinatura inválida.", 401);
  }
  let corpo: unknown;
  try {
    corpo = JSON.parse(cru);
  } catch {
    return fail("invalid_json", "Corpo inválido.", 400);
  }
  try {
    const r = await receberWebhookDireto(createAdminClient(), corpo);
    return Response.json({ ok: true, ...r });
  } catch (erro) {
    // 500 faz a Meta reentregar: só para falha de infraestrutura (banco fora).
    logger.error("[meta-social.webhook] entrega não processada", {
      erro: erro instanceof Error ? erro.message : String(erro),
    });
    return fail("internal_error", "Entrega não processada.", 500);
  }
}
