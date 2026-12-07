/**
 * GET    /api/v1/meta-social/contas        — conexões diretas da organização + redes disponíveis.
 * DELETE /api/v1/meta-social/contas?id=<uuid> — desconecta (admin).
 */
import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { desconectarContaDireta, listarContasDiretas, redesDiretasDisponiveis } from "@/lib/channels/redes-diretas";
import { traduzir } from "@/lib/i18n/dicionario";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

export async function GET(): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await requireRole("manager", { requestId, resource: "channels_social" });
  if (!authz.ok) return authz.response;
  const [contas, redes] = await Promise.all([
    listarContasDiretas(createAdminClient(), authz.org.orgId),
    redesDiretasDisponiveis(),
  ]);
  return ok({ contas, redes }, { requestId, headers });
}

export async function DELETE(req: NextRequest): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "channels_social" });
  if (!authz.ok) return authz.response;
  const t = (texto: string) => traduzir(texto, authz.user.idioma);
  const id = z.uuid().safeParse(req.nextUrl.searchParams.get("id"));
  if (!id.success) return fail("validation_failed", t("Conexão inválida."), 400, { requestId, headers });
  const channelSessionId = id.data;
  const feito = await desconectarContaDireta(createAdminClient(), {
    organizationId: authz.org.orgId,
    channelSessionId: id.data,
  });
  if (!feito) return fail("not_found", t("Conexão não encontrada."), 404, { requestId, headers });
  void audit({
    action: "channel.social_disconnected",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "channel_session",
    resourceId: channelSessionId,
    requestId,
    metadata: { origem: "rede_direta" },
  });
  return ok({ disconnected: true }, { requestId, headers });
}
