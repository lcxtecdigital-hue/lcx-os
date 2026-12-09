"use client";
/**
 * Configurações do agente no MODO SIMPLES.
 *
 * Monta o formulário do editor completo a partir da versão vigente
 * (`buildState`), troca só os campos desta tela e grava pelas MESMAS Actions
 * (`saveAgentDraftAction` + `publishAgentAction`). O resto da configuração
 * (modelo, chave, ferramentas, follow-up…) segue exatamente como estava.
 */
import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/hooks/i18n/useT";
import type { AgentRow } from "@/hooks/ai/useAgent";
import type { AgentVersionRow } from "@/hooks/ai/useAgentVersions";
import type { SelectableChannel } from "@/lib/channels/selectable";
import { agentMcpPatchSchema } from "@/lib/ai/agents/validation";
import {
  DIAS_DA_SEMANA,
  JANELAS_DE_HISTORICO,
  TEMPOS_DE_RESPOSTA,
  horaValida,
  opcaoDoTempo,
  tempoDoSeletor,
} from "@/lib/ai/agents/basico/opcoes";
import { FERRAMENTAS_CLINICORP } from "@/lib/mcp/tools/catalogo/clinicorp";
import { FERRAMENTAS_DA_COLETA, aplicarColeta, chavesDaColeta, semColeta } from "@/lib/ai/agents/basico/coleta";
import { CODIGO_NOME_DE_AGENTE_EM_USO, NOME_DE_AGENTE_EM_USO } from "@/lib/ai/agents/nome-repetido";

import { buildState, toVersionPayload, type FormState } from "../../_components/AgentForm";
import { BasesDoAgente, type MaterialDoAcervo } from "../../_components/BasesDoAgente";
import { TestPanel } from "../../_components/TestPanel";
import { publishAgentAction, saveAgentDraftAction } from "../../_actions";

interface Props {
  agent: AgentRow;
  base: AgentVersionRow;
  canais: SelectableChannel[];
  readOnly: boolean;
  organizationTimezone: string;
  /** Módulo `clinicorp` ligado e conexão feita: mostra "Agendar pela Clinicorp". */
  clinicorpDisponivel?: boolean;
  /** Módulo `clinicorp` ligado (conectada ou não): sem conexão, mostra o atalho para conectar. */
  clinicorpModulo?: boolean;
  /** Material da organização que o agente pode consultar. */
  materiais?: MaterialDoAcervo[];
  /** Versões salvas, para o chat de teste (ele testa o que está SALVO). */
  draft?: AgentVersionRow | null;
  published?: AgentVersionRow | null;
  /** Canal escolhido ao chegar de Conexões (`?canal=`): já vem marcado, falta salvar. */
  canalSugerido?: string | null;
  /** Funis da organização com os campos do negócio (coleta de dados). */
  funis?: Array<{ id: string; nome: string; padrao: boolean; campos: Array<{ key: string; label: string }> }>;
}

const SELECT =
  "h-9 w-full rounded-md border border-input bg-background px-3 text-sm sm:w-56 disabled:opacity-60";

function Linha(props: { titulo: string; ajuda: string; children: React.ReactNode; htmlFor?: string }) {
  return (
    <div className="flex flex-col gap-3 border-b py-4 last:border-b-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-0.5">
        <Label htmlFor={props.htmlFor} className="text-sm font-medium">
          {props.titulo}
        </Label>
        <p className="text-xs text-muted-foreground">{props.ajuda}</p>
      </div>
      <div className="shrink-0">{props.children}</div>
    </div>
  );
}

export function ConfiguracoesSimples({
  agent,
  base,
  canais,
  readOnly,
  organizationTimezone,
  clinicorpDisponivel = false,
  clinicorpModulo = false,
  materiais = [],
  draft = null,
  published = null,
  canalSugerido = null,
  funis = [],
}: Props) {
  const t = useT();
  const router = useRouter();
  const inicial = React.useMemo(() => buildState({ agent, version: base, t }), [agent, base, t]);
  // "Comportamento" mostra só o texto da pessoa; a seção da coleta é montada ao salvar.
  const [form, setForm] = React.useState<FormState>(() => ({
    ...inicial,
    system_prompt: semColeta(inicial.system_prompt),
    ...(canalSugerido ? { channel_session_id: canalSugerido } : {}),
  }));
  const [funilDaColeta, setFunilDaColeta] = React.useState<string>(
    () => inicial.pipeline_ids.find((id) => funis.some((f) => f.id === id)) ?? funis.find((f) => f.padrao)?.id ?? funis[0]?.id ?? "",
  );
  const [coletar, setColetar] = React.useState<string[]>(() => chavesDaColeta(inicial.system_prompt));
  const camposDoFunilEscolhido = funis.find((f) => f.id === funilDaColeta)?.campos ?? [];
  function alternarColeta(chave: string) {
    setColetar((atual) => (atual.includes(chave) ? atual.filter((c) => c !== chave) : [...atual, chave]));
  }
  const canalMudouAoChegar = !!canalSugerido && canalSugerido !== inicial.channel_session_id;
  const [salvando, setSalvando] = React.useState(false);
  const [erroNoNome, setErroNoNome] = React.useState<string | null>(null);
  const patch = (p: Partial<FormState>) => setForm((f) => ({ ...f, ...p }));

  // Rótulos literais em `t()` (o guarda de tradução lê só chave escrita).
  const rotuloDoTempo: Record<number, string> = {
    0: t("Imediatamente"),
    5000: t("5 segundos"),
    10000: t("10 segundos"),
    30000: t("30 segundos"),
    60000: t("1 minuto"),
  };
  const rotuloDaMemoria: Record<number, string> = {
    10: t("Curto (10 mensagens)"),
    20: t("Normal (20 mensagens)"),
    40: t("Longo (40 mensagens)"),
  };
  const rotuloDoDia: Record<number, string> = {
    0: t("Dom"),
    1: t("Seg"),
    2: t("Ter"),
    3: t("Qua"),
    4: t("Qui"),
    5: t("Sex"),
    6: t("Sáb"),
  };
  const horario = form.trigger_config.filters.business_hours;
  const clinicorpLigada = FERRAMENTAS_CLINICORP.every((n) => form.tool_ids.includes(n));
  function ligarClinicorp(ligar: boolean) {
    const semElas = form.tool_ids.filter((n) => !FERRAMENTAS_CLINICORP.includes(n));
    patch({ tool_ids: ligar ? [...semElas, ...FERRAMENTAS_CLINICORP] : semElas });
  }
  const tempo = opcaoDoTempo(form.inbound_debounce_ms);

  function setHorario(h: FormState["trigger_config"]["filters"]["business_hours"]) {
    patch({ trigger_config: { ...form.trigger_config, filters: { ...form.trigger_config.filters, business_hours: h } } });
  }
  function ligarHorario(ligado: boolean) {
    setHorario(
      ligado
        ? (horario ?? { timezone: organizationTimezone, start: "08:00", end: "18:00", weekdays: [1, 2, 3, 4, 5] })
        : null,
    );
  }
  function alternarDia(d: number) {
    if (!horario) return;
    const tem = horario.weekdays.includes(d);
    setHorario({ ...horario, weekdays: tem ? horario.weekdays.filter((x) => x !== d) : [...horario.weekdays, d].sort() });
  }

  const horarioInvalido =
    !!horario && (!horaValida(horario.start) || !horaValida(horario.end) || horario.weekdays.length === 0);
  const podeSalvar = !readOnly && !salvando && form.name.trim().length > 0 && !horarioInvalido && form.channel_session_id !== "";

  async function salvarEPublicar() {
    const cadastro = agentMcpPatchSchema.safeParse({
      name: form.name.trim(),
      description: form.description.trim() === "" ? null : form.description.trim(),
      priority: form.priority,
    });
    if (!cadastro.success) {
      toast.error(t("Validação falhou."));
      return;
    }
    setSalvando(true);
    try {
      // Coleta de dados: a seção do prompt + o funil + as ferramentas do negócio.
      const campos = camposDoFunilEscolhido.filter((c) => coletar.includes(c.key));
      const final: FormState = {
        ...form,
        system_prompt: aplicarColeta(form.system_prompt, campos),
        ...(campos.length > 0
          ? {
              pipeline_ids: form.pipeline_ids.includes(funilDaColeta) ? form.pipeline_ids : [...form.pipeline_ids, funilDaColeta],
              tool_ids: [...new Set([...form.tool_ids, ...FERRAMENTAS_DA_COLETA])],
            }
          : {}),
      };
      const salvo = await saveAgentDraftAction(agent.id, toVersionPayload(final), cadastro.data);
      if (!salvo.ok) {
        if (salvo.error === CODIGO_NOME_DE_AGENTE_EM_USO) {
          setErroNoNome(t(NOME_DE_AGENTE_EM_USO));
          return;
        }
        toast.error(salvo.message ?? `${t("Erro")}: ${salvo.error}`);
        return;
      }
      const publicado = await publishAgentAction(agent.id, salvo.data!.version_id);
      if (!publicado.ok) {
        toast.error(t("As alterações foram salvas como rascunho, mas não puderam ser publicadas. Confira no modo avançado."));
        return;
      }
      toast.success(t("Alterações salvas e publicadas."));
      router.refresh();
    } finally {
      setSalvando(false);
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{form.name || t("Agente")}</h1>
          <p className="text-sm text-muted-foreground">{t("Configurações simples do agente")}</p>
        </div>
        <Link href={`/app/ai/agents/${agent.id}`} className="text-sm underline">
          {t("Abrir modo avançado")}
        </Link>
      </div>

      {canalMudouAoChegar && (
        <Card className="border-primary/40 bg-primary/5 p-4 text-sm" data-testid="canal-sugerido">
          {t("O canal escolhido já está marcado abaixo. Confira e clique em \"Salvar e publicar\" para o agente passar a responder nele. Cada agente atende um canal por vez: o canal anterior dele fica sem este agente.")}
        </Card>
      )}

      <Card className="space-y-3 p-5">
        <h2 className="text-sm font-semibold">{t("Perfil")}</h2>
        <div className="space-y-1">
          <Label htmlFor="simples-nome">{t("Nome do agente")}</Label>
          <Input
            id="simples-nome"
            maxLength={120}
            value={form.name}
            disabled={readOnly}
            onChange={(e) => {
              patch({ name: e.target.value });
              setErroNoNome(null);
            }}
          />
          {erroNoNome && <p className="text-xs text-destructive">{erroNoNome}</p>}
        </div>
        <div className="space-y-1">
          <Label htmlFor="simples-instrucoes">{t("Comportamento")}</Label>
          <p className="text-xs text-muted-foreground">
            {t("As instruções que o agente segue em toda conversa: quem ele é, o que a empresa faz e como deve atender.")}
          </p>
          <Textarea
            id="simples-instrucoes"
            rows={10}
            maxLength={20000}
            value={form.system_prompt}
            disabled={readOnly}
            onChange={(e) => patch({ system_prompt: e.target.value })}
          />
          <p className="text-right text-xs text-muted-foreground">{form.system_prompt.length}/20000</p>
        </div>
      </Card>

      <Card className="p-5">
        <h2 className="text-sm font-semibold">{t("Configurações")}</h2>

        <Linha titulo={t("Canal")} ajuda={t("Por qual WhatsApp, Instagram ou Messenger ele atende.")} htmlFor="simples-canal">
          <select
            id="simples-canal"
            className={SELECT}
            value={form.channel_session_id}
            disabled={readOnly}
            onChange={(e) => patch({ channel_session_id: e.target.value })}
          >
            <option value="">{t("Escolha um canal")}</option>
            {canais.map((c) => (
              <option key={c.id} value={c.id}>
                {c.display_name}
                {c.phone_number ? ` · ${c.phone_number}` : ""}
              </option>
            ))}
          </select>
        </Linha>

        <Linha
          titulo={t("Tempo de resposta")}
          ajuda={t("Quanto o agente espera antes de responder. Mensagens seguidas do cliente nesse tempo viram uma resposta só.")}
          htmlFor="simples-tempo"
        >
          <select
            id="simples-tempo"
            className={SELECT}
            value={tempo.valor}
            disabled={readOnly}
            onChange={(e) => patch({ inbound_debounce_ms: tempoDoSeletor(e.target.value) })}
          >
            {tempo.valor === "padrao" && <option value="padrao">{t("Padrão da plataforma")}</option>}
            {tempo.personalizado && <option value={tempo.valor}>{tempo.personalizado}</option>}
            {TEMPOS_DE_RESPOSTA.map((o) => (
              <option key={o.ms} value={String(o.ms)}>
                {rotuloDoTempo[o.ms]}
              </option>
            ))}
          </select>
        </Linha>

        <Linha
          titulo={t("Transferir para humano")}
          ajuda={t("O agente pode passar a conversa para a equipe quando o cliente pedir ou quando não souber resolver.")}
          htmlFor="simples-humano"
        >
          <Switch
            id="simples-humano"
            checked={form.handoff_tool_enabled}
            disabled={readOnly}
            onCheckedChange={(v) => patch({ handoff_tool_enabled: v })}
          />
        </Linha>

        <Linha
          titulo={t("Dividir resposta em partes")}
          ajuda={t("Respostas longas saem em mensagens menores, como uma pessoa digitando.")}
          htmlFor="simples-dividir"
        >
          <Switch
            id="simples-dividir"
            checked={form.split_messages}
            disabled={readOnly}
            onCheckedChange={(v) => patch({ split_messages: v })}
          />
        </Linha>

        <Linha
          titulo={t("Memória da conversa")}
          ajuda={t("Quantas mensagens anteriores o agente lê para responder. Mais memória custa um pouco mais.")}
          htmlFor="simples-memoria"
        >
          <select
            id="simples-memoria"
            className={SELECT}
            value={String(form.history_message_window)}
            disabled={readOnly}
            onChange={(e) => patch({ history_message_window: Number(e.target.value) })}
          >
            {!JANELAS_DE_HISTORICO.some((j) => j.n === form.history_message_window) && (
              <option value={String(form.history_message_window)}>{`${form.history_message_window} ${t("mensagens")}`}</option>
            )}
            {JANELAS_DE_HISTORICO.map((j) => (
              <option key={j.n} value={String(j.n)}>
                {rotuloDaMemoria[j.n]}
              </option>
            ))}
          </select>
        </Linha>

        <Linha
          titulo={t("Horário de atendimento")}
          ajuda={t("Desligado, o agente responde 24 horas, todos os dias.")}
          htmlFor="simples-horario"
        >
          <Switch id="simples-horario" checked={!!horario} disabled={readOnly} onCheckedChange={ligarHorario} />
        </Linha>
        {horario && (
          <div className="space-y-3 rounded-md bg-muted/40 p-3">
            <div className="flex flex-wrap gap-2">
              {DIAS_DA_SEMANA.map((d) => (
                <Button
                  key={d.id}
                  type="button"
                  size="sm"
                  variant={horario.weekdays.includes(d.id) ? "default" : "outline"}
                  aria-pressed={horario.weekdays.includes(d.id)}
                  disabled={readOnly}
                  onClick={() => alternarDia(d.id)}
                >
                  {rotuloDoDia[d.id]}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Label htmlFor="simples-inicio">{t("Das")}</Label>
              <Input
                id="simples-inicio"
                type="time"
                className="w-28"
                value={horario.start}
                disabled={readOnly}
                onChange={(e) => setHorario({ ...horario, start: e.target.value })}
              />
              <Label htmlFor="simples-fim">{t("às")}</Label>
              <Input
                id="simples-fim"
                type="time"
                className="w-28"
                value={horario.end}
                disabled={readOnly}
                onChange={(e) => setHorario({ ...horario, end: e.target.value })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="simples-aviso">{t("Mensagem fora do horário (opcional)")}</Label>
              <Textarea
                id="simples-aviso"
                rows={2}
                maxLength={1000}
                value={horario.notice ?? ""}
                disabled={readOnly}
                onChange={(e) => setHorario({ ...horario, notice: e.target.value || null })}
              />
            </div>
            {horarioInvalido && <p className="text-xs text-destructive">{t("Escolha pelo menos um dia e um horário válido.")}</p>}
          </div>
        )}

        {clinicorpDisponivel && (
          <Linha
            titulo={t("Agendar pela Clinicorp")}
            ajuda={t("O agente consulta horários livres, cadastra o paciente e conclui o agendamento na Clinicorp, sempre confirmando com o cliente antes.")}
            htmlFor="simples-clinicorp"
          >
            <div className="flex items-center gap-3">
              <Link href="/app/integrations/clinicorp" className="text-xs underline">
                {t("Configurar")}
              </Link>
              <Switch id="simples-clinicorp" checked={clinicorpLigada} disabled={readOnly} onCheckedChange={ligarClinicorp} />
            </div>
          </Linha>
        )}
        {!clinicorpDisponivel && clinicorpModulo && (
          <Linha
            titulo={t("Agendar pela Clinicorp")}
            ajuda={t("Conecte a agenda da Clinicorp para o agente marcar consultas direto na agenda da clínica.")}
          >
            <Link href="/app/integrations/clinicorp" className="text-sm underline" data-testid="conectar-clinicorp-simples">
              {t("Conectar Agenda Clinicorp")}
            </Link>
          </Linha>
        )}

        <Linha
          titulo={t("Entender fotos")}
          ajuda={t("Ligado, o agente vê o que a foto mostra (cada foto custa uma chamada à IA). Desligado, ele só avisa que recebeu.")}
          htmlFor="simples-fotos"
        >
          <Switch
            id="simples-fotos"
            checked={form.image_vision_enabled}
            disabled={readOnly}
            onCheckedChange={(v) => patch({ image_vision_enabled: v })}
          />
        </Linha>
      </Card>

      <Card className="space-y-3 p-5" data-testid="coleta-simples">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">{t("O que o agente deve perguntar")}</h2>
            <p className="text-xs text-muted-foreground">
              {t("Marque as informações que o agente descobre na conversa. Cada resposta é gravada sozinha no card do cliente no funil, e a equipe vê sem ler a conversa.")}
            </p>
          </div>
          <Link href="/app/settings/tenant/pipelines" target="_blank" className="text-sm underline">
            {t("Criar ou editar campos")}
          </Link>
        </div>
        {funis.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("Crie um funil primeiro para o agente ter onde gravar as respostas.")}</p>
        ) : (
          <>
            {funis.length > 1 && (
              <div className="space-y-1">
                <Label htmlFor="simples-funil-coleta">{t("Funil onde as respostas são gravadas")}</Label>
                <select
                  id="simples-funil-coleta"
                  className={SELECT}
                  value={funilDaColeta}
                  disabled={readOnly}
                  onChange={(e) => {
                    setFunilDaColeta(e.target.value);
                    setColetar([]);
                  }}
                >
                  {funis.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.nome}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {camposDoFunilEscolhido.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("Este funil ainda não tem campos. Em \"Criar ou editar campos\", adicione por exemplo: Procedimento de interesse, Convênio e Como conheceu a clínica. Depois recarregue esta página.")}
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {camposDoFunilEscolhido.map((c) => (
                  <label key={c.key} className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-sm">
                    <input
                      type="checkbox"
                      checked={coletar.includes(c.key)}
                      disabled={readOnly}
                      onChange={() => alternarColeta(c.key)}
                    />
                    {c.label}
                  </label>
                ))}
              </div>
            )}
          </>
        )}
      </Card>

      <Card className="space-y-3 p-5" data-testid="conhecimento-simples">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">{t("Conhecimento")}</h2>
            <p className="text-xs text-muted-foreground">
              {t("Materiais que o agente consulta para responder: tabela de preços, serviços, perguntas frequentes. Envie um PDF, cole um texto ou informe o site.")}
            </p>
          </div>
          <Link href="/app/ai/knowledge/sources" target="_blank" className="text-sm underline">
            {t("Enviar material")}
          </Link>
        </div>
        <BasesDoAgente
          materiais={materiais}
          value={form.knowledge_source_ids}
          onChange={(ids) => patch({ knowledge_source_ids: ids })}
          agentId={agent.id}
          modoInicial={(agent.config ?? {}).knowledge_mode}
          disabled={readOnly}
        />
        <p className="text-xs text-muted-foreground">
          {t("Enviou um material agora? Recarregue esta página para ele aparecer na lista e marque-o.")}
        </p>
      </Card>

      {!readOnly && (
        <div className="flex justify-end">
          <Button type="button" disabled={!podeSalvar} onClick={() => void salvarEPublicar()}>
            {salvando ? t("Publicando…") : t("Salvar e publicar")}
          </Button>
        </div>
      )}

      <Card className="space-y-3 p-5" data-testid="teste-simples">
        <div>
          <h2 className="text-sm font-semibold">{t("Testar o agente")}</h2>
          <p className="text-xs text-muted-foreground">
            {t("Converse como se fosse um cliente. Nada é enviado de verdade. O teste usa a versão SALVA: depois de mudar algo acima, clique em \"Salvar e publicar\" e teste de novo.")}
          </p>
        </div>
        <TestPanel agent={agent} draft={draft} published={published} readOnly={readOnly} channelSessions={canais} />
      </Card>
    </div>
  );
}
