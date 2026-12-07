import { notFound, redirect } from "next/navigation";

import { requireAuth, resolveActiveOrg } from "@/lib/auth/server";
import { ROLE_RANK } from "@/lib/auth/types";
import { listSelectableChannels } from "@/lib/channels/selectable";
import { createClient } from "@/lib/supabase/server";
import { escolherVersoesDaTela } from "@/lib/ai/agents/versoes-da-tela";
import { fusoUtilizavel } from "@/lib/tempo/fusos";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { estadoDaConexao } from "@/lib/clinicorp/service";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AgentRow } from "@/hooks/ai/useAgent";
import type { AgentVersionRow } from "@/hooks/ai/useAgentVersions";

import { ConfiguracoesSimples } from "./_components/ConfiguracoesSimples";

export const dynamic = "force-dynamic";

const AGENT_COLUMNS =
  "id, organization_id, name, description, model, system_prompt, is_active, is_default, kind, channel, priority, published_version_id, paused_at, operation_mode, operation_revision, archived_at, config, guardrails, active_kb_version_id, created_at, updated_at";

const VERSION_COLUMNS =
  "id, organization_id, agent_id, version_number, system_prompt, provider, model, credential_id, tool_ids, trigger_config, channel_session_id, max_steps, token_budget, cost_budget_cents, history_message_window, history_token_window, handoff_keywords, handoff_tool_enabled, handoff_legal_enabled, proposal_ai_draft_enabled, cases_enabled, split_messages, split_max_chars, followup, voz_enabled, voz_quando, operator_enabled, operator_model, operator_tool_ids, status, published_at, superseded_at, created_at, created_by,pipeline_ids,knowledge_source_ids,skill_names,image_vision_enabled,provisioning_origin,inbound_debounce_ms,reply_min_interval_ms";

/**
 * Configurações do agente — MODO SIMPLES.
 *
 * Os mesmos campos do editor completo, em linguagem do dia a dia e só os que
 * quem está começando precisa. Salvar grava um rascunho pela MESMA Action do
 * editor e publica em seguida: o agente continua um só, e abre igual no modo
 * avançado.
 */
export default async function ConfiguracoesSimplesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireAuth();
  const activeOrg = await resolveActiveOrg(user);
  if (!activeOrg) redirect("/app");
  if (ROLE_RANK[activeOrg.role] < ROLE_RANK.manager) redirect("/403");

  const supabase = await createClient();
  const { data: agentRow } = await supabase
    .from("ai_agents")
    .select(AGENT_COLUMNS)
    .eq("id", id)
    .eq("organization_id", activeOrg.orgId)
    .maybeSingle();
  if (!agentRow) notFound();
  const agent = agentRow as unknown as AgentRow;
  // Agente de voz e agente antigo sem versão: só o editor completo serve.
  if (agent.channel === "voice") redirect(`/app/ai/agents/${id}`);

  const [versionsRes, canais] = await Promise.all([
    supabase
      .from("ai_agent_versions")
      .select(VERSION_COLUMNS)
      .eq("organization_id", activeOrg.orgId)
      .eq("agent_id", id)
      .order("version_number", { ascending: false }),
    listSelectableChannels(supabase, activeOrg.orgId),
  ]);
  const versions = (versionsRes.data ?? []) as unknown as AgentVersionRow[];
  const { base } = escolherVersoesDaTela(versions, agent.published_version_id ?? null);
  if (!base) redirect(`/app/ai/agents/${id}`);

  // "Agendar pela Clinicorp" só aparece com o módulo ligado e a conexão feita.
  const clinicorp =
    (await moduloLigado(createAdminClient(), "clinicorp")) && (await estadoDaConexao(activeOrg.orgId)).conectada;

  return (
    <div className="flex h-full flex-col gap-6 p-6">
      <ConfiguracoesSimples
        clinicorpDisponivel={clinicorp}
        agent={agent}
        base={base}
        canais={canais}
        readOnly={ROLE_RANK[activeOrg.role] < ROLE_RANK.admin}
        organizationTimezone={fusoUtilizavel(activeOrg.timezone)}
      />
    </div>
  );
}
