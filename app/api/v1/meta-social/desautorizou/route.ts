/**
 * POST /api/v1/meta-social/desautorizou — a Meta avisa que alguém removeu o app.
 *
 * Chega como `signed_request` (form): `<assinatura>.<carga>` em base64url,
 * HMAC-SHA256 da carga com o App Secret. A carga traz o usuário com escopo do
 * app, não a conta conectada — então aqui só confirmamos o recebimento; a
 * conexão afetada aparece como falha na próxima verificação de saúde do canal.
 */
import type { NextRequest } from "next/server";

import { appDaInstalacaoNaMeta } from "@/lib/channels/redes-diretas";
import { fail } from "@/lib/api/wrappers";
import { logger } from "@/lib/logger";
import { lerSignedRequest } from "@/lib/channels/meta-social-pedido-assinado";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest): Promise<Response> {
  const form = await req.formData().catch(() => null);
  const { appSecret } = await appDaInstalacaoNaMeta();
  const carga = lerSignedRequest(String(form?.get("signed_request") ?? ""), appSecret);
  if (!carga) return fail("unauthorized", "Assinatura inválida.", 401);
  logger.info("[meta-social.desautorizou] app removido por um usuário na Meta");
  return Response.json({ ok: true });
}
