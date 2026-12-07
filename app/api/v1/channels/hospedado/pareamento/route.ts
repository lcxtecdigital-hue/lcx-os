import { randomUUID } from "node:crypto";
import type { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { requireRole } from "@/lib/auth/require-role";
import { liberarInstancia, pareamentoDaConexao } from "@/lib/channels/hospedado";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * GET    ?id=<conexão>            — QR Code atual ou "conectado" (com o número).
 * POST   { id }                   — gera um QR Code novo.
 * DELETE ?id=<conexão>            — apaga a instância no provedor (libera o slot).
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const idSchema = z.string().uuid();

async function autorizar(requestId: string) {
  return requireRole("admin", { requestId, resource: "channels_hosted" });
}

export async function GET(req: NextRequest): Promise<NextResponse> {
  const requestId = randomUUID();
  const authz = await autorizar(requestId);
  if (!authz.ok) return authz.response;
  const id = idSchema.safeParse(req.nextUrl.searchParams.get("id"));
  if (!id.success) return fail("invalid_request", "Conexão inválida.", 422, { requestId });
  const r = await pareamentoDaConexao(createAdminClient(), { organizationId: authz.org.orgId, channelSessionId: id.data });
  if (!r.ok) return fail("invalid_request", r.reason, r.status, { requestId });
  return ok(r.valor, { requestId });
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await autorizar(requestId);
  if (!authz.ok) return authz.response;
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  const id = idSchema.safeParse(body?.id);
  if (!id.success) return fail("invalid_request", "Conexão inválida.", 422, { requestId });
  const r = await pareamentoDaConexao(createAdminClient(), {
    organizationId: authz.org.orgId,
    channelSessionId: id.data,
    renovar: true,
  });
  if (!r.ok) return fail("invalid_request", r.reason, r.status, { requestId });
  return ok(r.valor, { requestId });
}

export async function DELETE(req: NextRequest): Promise<NextResponse> {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const authz = await autorizar(requestId);
  if (!authz.ok) return authz.response;
  const id = idSchema.safeParse(req.nextUrl.searchParams.get("id"));
  if (!id.success) return fail("invalid_request", "Conexão inválida.", 422, { requestId });
  const r = await liberarInstancia(createAdminClient(), { organizationId: authz.org.orgId, channelSessionId: id.data });
  if (!r.ok) return fail("invalid_request", r.reason, r.status, { requestId });
  return ok({ liberada: true }, { requestId });
}
