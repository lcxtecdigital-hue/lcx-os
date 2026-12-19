"use client";
/**
 * Tela da integração Clinicorp: credencial (Usuário API + Token API), escolha
 * da clínica e dos profissionais que o agente pode oferecer, duração da
 * consulta, antecedência e janela de dias.
 */
import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api/client";
import type { ConfigClinicorp } from "@/lib/clinicorp/agenda";
import type { ConferenciaDaAgenda, EstadoDaConexao } from "@/lib/clinicorp/service";
import { useT } from "@/hooks/i18n/useT";

type Item = { id: number; nome: string };

export function ClinicorpClient({ inicial, podeConfigurar }: { inicial: EstadoDaConexao; podeConfigurar: boolean }) {
  const t = useT();
  const [estado, setEstado] = React.useState(inicial);
  const [config, setConfig] = React.useState<ConfigClinicorp>(inicial.config);
  const [usuario, setUsuario] = React.useState(inicial.usuario ?? "");
  const [token, setToken] = React.useState("");
  const [clinicas, setClinicas] = React.useState<Item[]>([]);
  const [profissionais, setProfissionais] = React.useState<Item[]>([]);
  const [ocupado, setOcupado] = React.useState<string | null>(null);
  const [conferencia, setConferencia] = React.useState<ConferenciaDaAgenda | null>(null);

  async function conferir() {
    setOcupado("conferir");
    try {
      const r = await apiClient.post<{ data: ConferenciaDaAgenda }>("/api/v1/integrations/clinicorp", { acao: "conferir" });
      setConferencia(r.data);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Não foi possível conferir a agenda."));
    } finally {
      setOcupado(null);
    }
  }

  const carregarListas = React.useCallback(async () => {
    try {
      const r = await apiClient.post<{ data: { clinicas: Item[]; profissionais: Item[] } }>("/api/v1/integrations/clinicorp", {
        acao: "descobrir",
      });
      setClinicas(r.data.clinicas);
      setProfissionais(r.data.profissionais);
    } catch {
      // Sem a lista, a tela segue com o que já está salvo.
    }
  }, []);

  React.useEffect(() => {
    if (inicial.conectada && podeConfigurar) void carregarListas();
  }, [inicial.conectada, podeConfigurar, carregarListas]);

  async function conectar() {
    setOcupado("conectar");
    try {
      const r = await apiClient.post<{ data: { clinicas: Item[]; profissionais: Item[] } }>("/api/v1/integrations/clinicorp", {
        acao: "conectar",
        usuario,
        token,
      });
      setClinicas(r.data.clinicas);
      setProfissionais(r.data.profissionais);
      setToken("");
      const novo = await apiClient.get<{ data: EstadoDaConexao }>("/api/v1/integrations/clinicorp");
      setEstado(novo.data);
      setConfig(novo.data.config);
      toast.success(t("Clinicorp conectada. Agora escolha os profissionais e salve a configuração."));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Não foi possível conectar."));
    } finally {
      setOcupado(null);
    }
  }

  async function salvar() {
    setOcupado("salvar");
    try {
      await apiClient.put("/api/v1/integrations/clinicorp", { config });
      toast.success(t("Configuração salva."));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Não foi possível salvar."));
    } finally {
      setOcupado(null);
    }
  }

  async function desconectar() {
    setOcupado("desconectar");
    try {
      await apiClient.delete("/api/v1/integrations/clinicorp");
      setEstado({ ...estado, conectada: false, usuario: null });
      setClinicas([]);
      setProfissionais([]);
      toast.success(t("Clinicorp desconectada."));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Não foi possível desconectar."));
    } finally {
      setOcupado(null);
    }
  }

  function alternarProfissional(p: Item) {
    const tem = config.profissionais.some((x) => x.id === p.id);
    setConfig({
      ...config,
      profissionais: tem ? config.profissionais.filter((x) => x.id !== p.id) : [...config.profissionais, p],
    });
  }

  const numero = (v: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(v) || min)));
  const listaDeProfissionais = profissionais.length > 0 ? profissionais : config.profissionais;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Clinicorp</h1>
        <p className="text-sm text-muted-foreground">
          {t("O agente de IA consulta os horários livres, cadastra o paciente e conclui o agendamento na agenda da clínica.")}
        </p>
      </div>

      <Card className="space-y-3 p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">{t("Conexão")}</h2>
          <span className={`text-xs ${estado.conectada ? "text-emerald-600" : "text-muted-foreground"}`}>
            {estado.conectada ? t("Conectada") : t("Não conectada")}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">
          {t("Na Clinicorp: clique no seu nome → Gerenciar assinatura → Acesso externo e integrações → Integração via API. Ative a integração e copie o Usuário API e o Token API.")}
        </p>
        {podeConfigurar ? (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="clinicorp-usuario">{t("Usuário API")}</Label>
                <Input id="clinicorp-usuario" value={usuario} onChange={(e) => setUsuario(e.target.value)} autoComplete="off" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="clinicorp-token">{t("Token API")}</Label>
                <Input
                  id="clinicorp-token"
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={estado.conectada ? t("•••••• (já cadastrado)") : ""}
                  autoComplete="new-password"
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{t("O token é guardado cifrado e não é mostrado de novo.")}</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={!usuario.trim() || !token.trim() || ocupado !== null} onClick={() => void conectar()}>
                {ocupado === "conectar" ? t("Testando…") : estado.conectada ? t("Trocar credencial e testar") : t("Conectar e testar")}
              </Button>
              {estado.conectada && (
                <Button variant="outline" disabled={ocupado !== null} onClick={() => void desconectar()}>
                  {t("Desconectar")}
                </Button>
              )}
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{t("Só quem administra a empresa altera esta integração.")}</p>
        )}
      </Card>

      {estado.conectada && podeConfigurar && (
        <Card className="space-y-4 p-5">
          <h2 className="text-sm font-semibold">{t("Como o agente agenda")}</h2>

          <div className="space-y-1">
            <Label htmlFor="clinicorp-clinica">{t("Clínica")}</Label>
            <select
              id="clinicorp-clinica"
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              value={config.clinica_id ?? ""}
              onChange={(e) => {
                const c = clinicas.find((x) => x.id === Number(e.target.value));
                setConfig({ ...config, clinica_id: c?.id ?? null, clinica_nome: c?.nome ?? null });
              }}
            >
              <option value="">{t("Escolha a clínica")}</option>
              {config.clinica_id && !clinicas.some((c) => c.id === config.clinica_id) && (
                <option value={config.clinica_id}>{config.clinica_nome ?? config.clinica_id}</option>
              )}
              {clinicas.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nome}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2">
            <Label>{t("Profissionais que o agente pode oferecer")}</Label>
            {listaDeProfissionais.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t("Nenhum profissional encontrado na Clinicorp.")}</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {listaDeProfissionais.map((p) => {
                  const marcado = config.profissionais.some((x) => x.id === p.id);
                  return (
                    <label key={p.id} className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-sm">
                      <input type="checkbox" checked={marcado} onChange={() => alternarProfissional(p)} />
                      {p.nome}
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <p className="text-xs text-muted-foreground">
            {t("O agente nunca faz encaixe: ele só oferece horários do atendimento abaixo que estejam totalmente livres na agenda da Clinicorp (sem consulta, evento ou bloqueio). Encaixes ficam com a recepção.")}
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="clinicorp-duracao">{t("Duração da consulta (min)")}</Label>
              <Input
                id="clinicorp-duracao"
                type="number"
                min={5}
                max={480}
                value={config.duracao_min}
                onChange={(e) => setConfig({ ...config, duracao_min: numero(e.target.value, 5, 480) })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="clinicorp-antecedencia">{t("Antecedência mínima (horas)")}</Label>
              <Input
                id="clinicorp-antecedencia"
                type="number"
                min={0}
                max={168}
                value={config.antecedencia_horas}
                onChange={(e) => setConfig({ ...config, antecedencia_horas: numero(e.target.value, 0, 168) })}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="clinicorp-dias">{t("Oferecer até quantos dias à frente")}</Label>
              <Input
                id="clinicorp-dias"
                type="number"
                min={1}
                max={90}
                value={config.dias_a_frente}
                onChange={(e) => setConfig({ ...config, dias_a_frente: numero(e.target.value, 1, 90) })}
              />
            </div>
          </div>

          <HorariosDeAtendimento
            horarios={config.horarios}
            apenasHorasCheias={config.apenas_horas_cheias}
            onChange={(horarios) => setConfig({ ...config, horarios })}
            onHorasCheias={(v) => setConfig({ ...config, apenas_horas_cheias: v })}
          />

          <div className="space-y-1">
            <Label htmlFor="clinicorp-procedimento">{t("Procedimento gravado no agendamento (opcional)")}</Label>
            <Input
              id="clinicorp-procedimento"
              maxLength={200}
              value={config.procedimento ?? ""}
              placeholder={t("Ex.: Avaliação")}
              onChange={(e) => setConfig({ ...config, procedimento: e.target.value.trim() ? e.target.value : null })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">
              {t("Depois de salvar, ligue \"Agendar pela Clinicorp\" na tela Configurar do agente.")}{" "}
              <Link href="/app/ai/agents" className="underline">
                {t("Ir para Agentes")}
              </Link>
            </p>
            <Button disabled={ocupado !== null || !config.clinica_id} onClick={() => void salvar()}>
              {ocupado === "salvar" ? t("Salvando…") : t("Salvar configuração")}
            </Button>
          </div>
        </Card>
      )}

      {estado.conectada && podeConfigurar && (
        <Card className="space-y-3 p-5" data-testid="conferir-agenda">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold">{t("Conferir a agenda")}</h2>
              <p className="text-xs text-muted-foreground">
                {t("Mostra, dia a dia, os horários que o agente ofereceria no período configurado (\"Oferecer até quantos dias à frente\", até 31), já tirando tudo que está marcado na Clinicorp. Compare com a agenda da clínica. Salve a configuração antes.")}
              </p>
            </div>
            <Button variant="outline" disabled={ocupado !== null} onClick={() => void conferir()}>
              {ocupado === "conferir" ? t("Conferindo…") : t("Conferir agora")}
            </Button>
          </div>
          {conferencia && (
            <div className="space-y-2 text-sm">
              <p className="text-xs text-muted-foreground">
                {t("Itens lidos na agenda")}: {conferencia.itensLidos} · {t("sem profissional")}: {conferencia.semProfissional} ·{" "}
                {conferencia.idsCasam ? t("profissionais reconhecidos") : t("profissionais NÃO reconhecidos (bloqueando pela agenda inteira)")}
              </p>
              {conferencia.itensLidos === 0 && (
                <p className="text-xs text-destructive">
                  {t("A Clinicorp não devolveu nenhum item da agenda neste período. Por segurança, o agente NÃO oferece horários até a leitura funcionar. Envie este resultado ao suporte.")}
                </p>
              )}
              {conferencia.profissionais.map((p) => (
                <div key={p.nome}>
                  <p className="font-medium">
                    {p.nome} <span className="text-xs text-muted-foreground">({p.itensNaAgenda} {t("itens na agenda")})</span>
                  </p>
                  {p.dias.length === 0 ? (
                    <p className="text-xs">{t("Nenhum horário seria oferecido.")}</p>
                  ) : (
                    <div className="mt-1 grid gap-1 text-xs sm:grid-cols-2">
                      {p.dias.map((d) => (
                        <p key={d.dia}>
                          <span className="font-medium">{d.dia}</span>: {d.horarios.join(" · ")}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

const DIAS: Array<{ dia: number; curto: string; longo: string }> = [
  { dia: 1, curto: "Seg", longo: "Segunda-feira" },
  { dia: 2, curto: "Ter", longo: "Terça-feira" },
  { dia: 3, curto: "Qua", longo: "Quarta-feira" },
  { dia: 4, curto: "Qui", longo: "Quinta-feira" },
  { dia: 5, curto: "Sex", longo: "Sexta-feira" },
  { dia: 6, curto: "Sáb", longo: "Sábado" },
  { dia: 0, curto: "Dom", longo: "Domingo" },
];

/** Horário de atendimento por dia, com mais de um intervalo (ex.: almoço). */
function HorariosDeAtendimento({
  horarios,
  apenasHorasCheias,
  onChange,
  onHorasCheias,
}: {
  horarios: ConfigClinicorp["horarios"];
  apenasHorasCheias: boolean;
  onChange: (h: ConfigClinicorp["horarios"]) => void;
  onHorasCheias: (v: boolean) => void;
}) {
  const t = useT();
  const rotulo: Record<string, string> = {
    Seg: t("Seg"), Ter: t("Ter"), Qua: t("Qua"), Qui: t("Qui"), Sex: t("Sex"), Sáb: t("Sáb"), Dom: t("Dom"),
    "Segunda-feira": t("Segunda-feira"), "Terça-feira": t("Terça-feira"), "Quarta-feira": t("Quarta-feira"),
    "Quinta-feira": t("Quinta-feira"), "Sexta-feira": t("Sexta-feira"), Sábado: t("Sábado"), Domingo: t("Domingo"),
  };
  const doDia = (dia: number) => horarios.map((h, i) => ({ ...h, i })).filter((h) => h.dia === dia);
  const alternarDia = (dia: number) =>
    onChange(
      doDia(dia).length > 0
        ? horarios.filter((h) => h.dia !== dia)
        : [...horarios, { dia, inicio: "08:00", fim: "18:00" }],
    );
  const mudar = (i: number, campo: "inicio" | "fim", valor: string) =>
    onChange(horarios.map((h, j) => (j === i ? { ...h, [campo]: valor } : h)));
  const remover = (i: number) => onChange(horarios.filter((_, j) => j !== i));
  const acrescentar = (dia: number) => onChange([...horarios, { dia, inicio: "13:00", fim: "18:00" }]);

  return (
    <div className="space-y-3" data-testid="horarios-de-atendimento">
      <div>
        <Label>{t("Horários de atendimento")}</Label>
        <p className="text-xs text-muted-foreground">
          {t("Os dias e horários em que o agente pode oferecer consulta. Use \"+ intervalo\" para separar o almoço.")}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {DIAS.map((d) => (
          <button
            key={d.dia}
            type="button"
            aria-pressed={doDia(d.dia).length > 0}
            onClick={() => alternarDia(d.dia)}
            className={`h-9 w-11 rounded-full border text-xs font-medium ${
              doDia(d.dia).length > 0 ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted"
            }`}
          >
            {rotulo[d.curto]}
          </button>
        ))}
      </div>
      {DIAS.filter((d) => doDia(d.dia).length > 0).map((d) => (
        <div key={d.dia} className="flex flex-wrap items-center gap-2 text-sm">
          <span className="w-28 shrink-0">{rotulo[d.longo]}</span>
          {doDia(d.dia).map((h) => (
            <span key={h.i} className="flex items-center gap-1">
              <Input type="time" className="h-8 w-24" value={h.inicio} onChange={(e) => mudar(h.i, "inicio", e.target.value)} />
              <span>–</span>
              <Input type="time" className="h-8 w-24" value={h.fim} onChange={(e) => mudar(h.i, "fim", e.target.value)} />
              <Button type="button" variant="ghost" size="sm" onClick={() => remover(h.i)} aria-label={t("Remover intervalo")}>
                ×
              </Button>
            </span>
          ))}
          <Button type="button" variant="outline" size="sm" onClick={() => acrescentar(d.dia)}>
            {t("+ intervalo")}
          </Button>
        </div>
      ))}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={apenasHorasCheias} onChange={(e) => onHorasCheias(e.target.checked)} />
        {t("Oferecer só horários cheios (ex.: 09:00, 10:00)")}
      </label>
    </div>
  );
}
