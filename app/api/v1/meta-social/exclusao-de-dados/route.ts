/**
 * POST /api/v1/meta-social/exclusao-de-dados — pedido de exclusão de dados da Meta.
 *
 * Contrato da Meta: responder `{ url, confirmation_code }`, onde a pessoa
 * acompanha o pedido. O código é derivado do usuário com escopo do app; o
 * atendimento do pedido segue a política de privacidade da instalação.
 */
import { createHash } from "node:crypto";
import type { NextRequest } from "next/server";

import { appDaInstalacaoNaMeta } from "@/lib/channels/redes-diretas";
import { lerSignedRequest } from "@/lib/channels/meta-social-pedido-assinado";
import { env } from "@/lib/env";
import { fail } from "@/lib/api/wrappers";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: NextRequest): Promise<Response> {
  const form = await req.formData().catch(() => null);
  const { appSecret } = await appDaInstalacaoNaMeta();
  const carga = lerSignedRequest(String(form?.get("signed_request") ?? ""), appSecret);
  if (!carga) return fail("unauthorized", "Assinatura inválida.", 401);
  const usuario = typeof carga.user_id === "string" ? carga.user_id : "desconhecido";
  const codigo = createHash("sha256").update(`exclusao:${usuario}`).digest("hex").slice(0, 16);
  logger.info("[meta-social.exclusao] pedido de exclusão de dados recebido", { codigo });
  const base = (env.NEXT_PUBLIC_APP_URL || "").replace(/\/+$/, "");
  return Response.json({ url: `${base}/legal/privacy`, confirmation_code: codigo });
}
