/**
 * /api/v1/integrations/clinicorp — a conexão da organização com a Clinicorp.
 *
 *   GET    → estado (sem o token) e configuração da clínica.
 *   POST   { acao: "conectar", usuario, token } → testa, descobre o assinante,
 *          clínicas e profissionais, e grava a credencial cifrada.
 *   POST   { acao: "descobrir" } → relê clínicas e profissionais com a credencial gravada.
 *   PUT    { config } → profissionais oferecidos, duração, antecedência, dias.
 *   DELETE → desconecta (apaga a credencial).
 *
 * Módulo opcional `clinicorp`: desligado, tudo responde 404.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { fail, ok } from "@/lib/api/wrappers";
import { audit } from "@/lib/audit";
import { requireRole } from "@/lib/auth/require-role";
import { configClinicorpSchema } from "@/lib/clinicorp/agenda";
import {
  carregarConexao,
  conferirAgenda,
  descobrirConta,
  estadoDaConexao,
  removerConexao,
  salvarConexao,
  salvarConfig,
} from "@/lib/clinicorp/service";
import { ErroClinicorp } from "@/lib/clinicorp/transport";
import { requireSupportWrite } from "@/lib/impersonate/support";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

const postSchema = z.discriminatedUnion("acao", [
  z.strictObject({
    acao: z.literal("conectar"),
    usuario: z.string().trim().min(1).max(200),
    token: z.string().trim().min(1).max(4096),
  }),
  z.strictObject({ acao: z.literal("descobrir") }),
  z.strictObject({ acao: z.literal("conferir") }),
]);

async function desligado(): Promise<boolean> {
  return !(await moduloLigado(createAdminClient(), "clinicorp"));
}

function recusa(e: unknown, requestId: string) {
  if (e instanceof ErroClinicorp) {
    if (e.codigo === "credencial_recusada")
      return fail("credencial_recusada", "A Clinicorp recusou o Usuário API e o Token API. Confira os dois e se a integração via API está ativada.", 422, { requestId, headers });
    if (e.codigo === "sem_assinante")
      return fail("sem_assinante", "A credencial foi aceita, mas nenhuma clínica foi encontrada nessa conta. Confira se o Usuário API é o da clínica e se a integração via API está ativada.", 422, { requestId, headers });
    return fail("clinicorp_indisponivel", "A Clinicorp não respondeu agora. Tente novamente em instantes.", 502, { requestId, headers });
  }
  throw e;
}

export async function GET() {
  const requestId = randomUUID();
  const auth = await requireRole("agent", { requestId, resource: "clinicorp" });
  if (!auth.ok) return auth.response;
  if (await desligado()) return fail("not_found", "Não encontrado.", 404, { requestId, headers });
  return ok(await estadoDaConexao(auth.org.orgId), { requestId, headers });
}

export async function POST(req: Request) {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const auth = await requireRole("admin", { requestId, resource: "clinicorp" });
  if (!auth.ok) return auth.response;
  if (await desligado()) return fail("not_found", "Não encontrado.", 404, { requestId, headers });
  const parsed = postSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("validation_failed", "Confira os dados.", 400, { requestId, headers });
  try {
    if (parsed.data.acao === "conectar") {
      const conta = await salvarConexao({
        organizationId: auth.org.orgId,
        userId: auth.user.id,
        usuario: parsed.data.usuario,
        token: parsed.data.token,
      });
      void audit({
        action: "clinicorp.configured",
        actorUserId: auth.user.id,
        organizationId: auth.org.orgId,
        resourceType: "clinicorp_connection",
        resourceId: auth.org.orgId,
        requestId,
        metadata: { etapa: "credencial", clinicas: conta.clinicas.length, profissionais: conta.profissionais.length },
      });
      return ok({ clinicas: conta.clinicas, profissionais: conta.profissionais }, { requestId, headers });
    }
    const conexao = await carregarConexao(auth.org.orgId);
    if (!conexao) return fail("nao_conectada", "Conecte a Clinicorp primeiro.", 409, { requestId, headers });
    if (parsed.data.acao === "conferir") return ok(await conferirAgenda(conexao), { requestId, headers });
    const conta = await descobrirConta(conexao.creds);
    return ok({ clinicas: conta.clinicas, profissionais: conta.profissionais }, { requestId, headers });
  } catch (e) {
    return recusa(e, requestId);
  }
}

export async function PUT(req: Request) {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const auth = await requireRole("admin", { requestId, resource: "clinicorp" });
  if (!auth.ok) return auth.response;
  if (await desligado()) return fail("not_found", "Não encontrado.", 404, { requestId, headers });
  const body = (await req.json().catch(() => null)) as { config?: unknown } | null;
  const config = configClinicorpSchema.safeParse(body?.config);
  if (!config.success) return fail("validation_failed", "Confira a configuração.", 400, { requestId, headers });
  const salvo = await salvarConfig(auth.org.orgId, auth.user.id, config.data);
  if (!salvo) return fail("nao_conectada", "Conecte a Clinicorp primeiro.", 409, { requestId, headers });
  void audit({
    action: "clinicorp.configured",
    actorUserId: auth.user.id,
    organizationId: auth.org.orgId,
    resourceType: "clinicorp_connection",
    resourceId: auth.org.orgId,
    requestId,
    metadata: { etapa: "config", profissionais: config.data.profissionais.length },
  });
  return ok({ config: config.data }, { requestId, headers });
}

export async function DELETE() {
  const supportDenied = await requireSupportWrite();
  if (supportDenied) return supportDenied;
  const requestId = randomUUID();
  const auth = await requireRole("admin", { requestId, resource: "clinicorp" });
  if (!auth.ok) return auth.response;
  if (await desligado()) return fail("not_found", "Não encontrado.", 404, { requestId, headers });
  await removerConexao(auth.org.orgId);
  void audit({
    action: "clinicorp.disconnected",
    actorUserId: auth.user.id,
    organizationId: auth.org.orgId,
    resourceType: "clinicorp_connection",
    resourceId: auth.org.orgId,
    requestId,
  });
  return ok({ desconectada: true }, { requestId, headers });
}
