import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { criarEConectarInstancia } from "@/lib/channels/hospedado";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";
import { basePublicaDaInstalacao } from "@/lib/webhooks/url-publica";

/**
 * POST /api/v1/channels/hospedado/nova — cria uma instância nova na conta da
 * instalação e já grava a conexão; o QR Code é lido em `../pareamento`.
 * Ocupa um slot da conta: decisão de `admin`.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const schema = z.object({ nome: z.string().trim().max(60).optional() });

export async function POST(req: NextRequest): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;

  const requestId = randomUUID();
  const authz = await requireRole("admin", { requestId, resource: "channels_hosted" });
  if (!authz.ok) return authz.response;

  const parsed = schema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return fail("invalid_request", "Nome inválido.", 422, { requestId });

  const r = await criarEConectarInstancia(createAdminClient(), {
    organizationId: authz.org.orgId,
    nome: parsed.data.nome ?? "",
    baseUrlPublica: basePublicaDaInstalacao(req),
    userId: authz.user.id,
    requestId,
  });
  if (!r.ok) return fail("invalid_request", r.reason, r.status, { requestId });

  void audit({
    action: "channel.connected",
    actorUserId: authz.user.id,
    organizationId: authz.org.orgId,
    resourceType: "channel_session",
    resourceId: r.valor.channelSessionId,
    requestId,
    metadata: { canal: "hospedado", modo: "criada_aqui" },
  });
  return ok({ channel_session_id: r.valor.channelSessionId }, { requestId });
}
