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
  const admin = createAdminClient();
  const [contas, redes, agentesRes] = await Promise.all([
    listarContasDiretas(admin, authz.org.orgId),
    redesDiretasDisponiveis(),
    admin
      .from("ai_agents")
      .select("id, name, published_version_id")
      .eq("organization_id", authz.org.orgId)
      .is("archived_at", null)
      .order("name"),
  ]);
  // Qual agente PUBLICADO responde cada conta (uma versão atende um canal).
  const agentes = (agentesRes.data ?? []) as Array<{ id: string; name: string; published_version_id: string | null }>;
  const publicadas = agentes.map((a) => a.published_version_id).filter((v): v is string => !!v);
  const versoesRes = publicadas.length
    ? await admin
        .from("ai_agent_versions")
        .select("id, agent_id, channel_session_id")
        .eq("organization_id", authz.org.orgId)
        .in("id", publicadas)
    : null;
  const agentePorCanal = new Map<string, { id: string; nome: string }>();
  for (const v of (versoesRes?.data ?? []) as Array<{ agent_id: string; channel_session_id: string | null }>) {
    const a = agentes.find((x) => x.id === v.agent_id);
    if (a && v.channel_session_id) agentePorCanal.set(v.channel_session_id, { id: a.id, nome: a.name });
  }
  return ok(
    {
      contas: contas.map((c) => ({ ...c, agente: agentePorCanal.get(c.id) ?? null })),
      redes,
      agentes: agentes.map((a) => ({ id: a.id, nome: a.name })),
    },
    { requestId, headers },
  );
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
