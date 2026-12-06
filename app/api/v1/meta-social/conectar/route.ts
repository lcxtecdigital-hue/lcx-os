/**
 * POST /api/v1/meta-social/conectar — { rede, nome } → { url } do login da Meta.
 *
 * Só monta a ida: o login acontece na Meta e a volta chega em `../retorno`.
 * Papel de admin (conectar canal é decisão de quem administra a empresa).
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { checkRateLimit } from "@/lib/ai/dispatcher/rate-limit";
import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { ErroDaRedeDireta, REDES_DIRETAS, iniciarConexaoDireta } from "@/lib/channels/redes-diretas";
import { env } from "@/lib/env";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { basePublicaConfiguradaDaInstalacao } from "@/lib/webhooks/url-publica";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };
const corpoSchema = z.object({ rede: z.enum(REDES_DIRETAS), nome: z.string().max(60).default("") }).strict();

export async function POST(req: NextRequest): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "channels_social" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const parsed = corpoSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", t("Confira os dados da conexão."), 400, { requestId, headers });
  const limite = await checkRateLimit(`meta-social-conectar:${authz.org.orgId}`, 20, 60);
  if (!limite.allowed) {
    return fail("rate_limited", t("Aguarde um minuto antes de tentar novamente."), 429, { requestId, headers });
  }
  const publicBase = basePublicaConfiguradaDaInstalacao({ aceitarMaquinaLocal: false });
  if (!publicBase) {
    return fail("base_publica_nao_configurada", t("O endereço público desta instalação não está configurado."), 503, {
      requestId,
      headers,
    });
  }
  try {
    const { url } = await iniciarConexaoDireta({
      organizationId: authz.org.orgId,
      userId: authz.user.id,
      rede: parsed.data.rede,
      nomeDoCanal: parsed.data.nome,
      publicBase,
      segredo: env.INTERNAL_SECRET,
    });
    return ok({ url }, { requestId, headers });
  } catch (erro) {
    if (erro instanceof ErroDaRedeDireta) return fail(erro.code, t(erro.message), erro.status, { requestId, headers });
    throw erro;
  }
}
