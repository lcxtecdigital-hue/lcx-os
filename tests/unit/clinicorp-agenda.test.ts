import { describe, expect, it } from "vitest";

import {
  agoraNoFuso,
  filtrarPelaRegra,
  lerAgendamentos,
  lerConfig,
  lerHorariosLivres,
  pacienteDaResposta,
  somarMinutos,
  telefoneParaClinicorp,
} from "@/lib/clinicorp/agenda";
import { escritaCabeNoTurno, ESCOPO_DAS_ESCRITAS } from "@/lib/ai/runtime/escopo-das-escritas";
import { FERRAMENTAS_CLINICORP } from "@/lib/mcp/tools/catalogo/clinicorp";

/** Agenda da Clinicorp: leitura tolerante da API e as regras da clínica. */
describe("horários livres da Clinicorp", () => {
  it("lê dias e horários, ignorando o que não reconhece, com o início sendo o menor horário do slot", () => {
    const dias = lerHorariosLivres([
      { date: 20261210, slots: [{ fromTime: "10:30", toTime: "10:00" }, { fromTime: "09:00", toTime: "09:30" }] },
      { date: "20261209", slots: [{ fromTime: "14:00", toTime: "14:30" }, { fromTime: "xx" }] },
      { date: "lixo", slots: [{ fromTime: "08:00" }] },
      { date: 20261211, slots: [] },
    ]);
    expect(dias).toEqual([
      { data: "2026-12-09", horarios: ["14:00"] },
      { data: "2026-12-10", horarios: ["09:00", "10:00"] },
    ]);
    expect(lerHorariosLivres({ erro: true })).toEqual([]);
  });

  it("respeita a antecedência e a janela de dias da clínica", () => {
    const dias = [
      { data: "2026-12-09", horarios: ["09:00", "11:00", "15:00"] },
      { data: "2026-12-10", horarios: ["08:00"] },
      { data: "2026-12-30", horarios: ["08:00"] },
    ];
    expect(
      filtrarPelaRegra(dias, { hojeData: "2026-12-09", agoraHora: "08:30", antecedenciaHoras: 2, ultimoDia: "2026-12-24" }),
    ).toEqual([
      { data: "2026-12-09", horarios: ["11:00", "15:00"] },
      { data: "2026-12-10", horarios: ["08:00"] },
    ]);
    // Antecedência que passa da meia-noite pula para o dia seguinte.
    expect(
      filtrarPelaRegra(dias, { hojeData: "2026-12-09", agoraHora: "23:00", antecedenciaHoras: 8, ultimoDia: "2026-12-24" }),
    ).toEqual([{ data: "2026-12-10", horarios: ["08:00"] }]);
  });

  it("calcula o fim pela duração e recusa virar o dia", () => {
    expect(somarMinutos("14:00", 30)).toBe("14:30");
    expect(somarMinutos("23:45", 30)).toBeNull();
  });

  it("hora local da clínica no fuso de São Paulo", () => {
    expect(agoraNoFuso("America/Sao_Paulo", new Date("2026-12-09T12:00:00Z"))).toEqual({ data: "2026-12-09", hora: "09:00" });
  });
});

describe("paciente e agendamentos", () => {
  it("telefone E.164 vira o número que a clínica cadastra", () => {
    expect(telefoneParaClinicorp("+5521999998888")).toBe("21999998888");
    expect(telefoneParaClinicorp("+351912345678")).toBe("351912345678");
    expect(telefoneParaClinicorp(null)).toBeNull();
  });

  it("lê o paciente da busca (objeto ou lista) e os agendamentos", () => {
    expect(pacienteDaResposta({ PatientId: 42, Name: "Maria" })).toEqual({ id: 42, nome: "Maria" });
    expect(pacienteDaResposta([{ PatientId: 7 }])).toEqual({ id: 7, nome: null });
    expect(pacienteDaResposta({})).toBeNull();
    expect(lerAgendamentos([{ id: 9, date: "2026-12-10T00:00:00Z", fromTime: "14:00", toTime: "14:30" }, { id: 0 }])).toEqual([
      { id: 9, data: "2026-12-10", inicio: "14:00", fim: "14:30" },
    ]);
  });

  it("configuração inválida volta ao padrão seguro (nenhum profissional = não agenda)", () => {
    expect(lerConfig({ duracao_min: -1 })).toMatchObject({ profissionais: [], duracao_min: 60, antecedencia_horas: 2 });
  });
});

describe("escopo das escritas do turno", () => {
  it("as escritas da Clinicorp estão declaradas", () => {
    for (const nome of ["crm_clinicorp_agendar", "crm_clinicorp_cancelar"]) {
      expect(ESCOPO_DAS_ESCRITAS[nome]).toBeDefined();
      expect(FERRAMENTAS_CLINICORP).toContain(nome);
    }
  });

  it("cancelar exige id inteiro positivo (a pertença ao paciente é conferida no handler)", async () => {
    const db = {} as never;
    await expect(escritaCabeNoTurno(db, "org", "contato", "crm_clinicorp_cancelar", { agendamento_id: 12 })).resolves.toEqual({
      permitido: true,
    });
    const recusa = await escritaCabeNoTurno(db, "org", "contato", "crm_clinicorp_cancelar", { agendamento_id: "12" });
    expect(recusa.permitido).toBe(false);
  });
});

describe("assinante da conta Clinicorp", () => {
  it("acha o id em objeto, lista, data embrulhada e grafia corrigida", async () => {
    const { assinanteDaResposta } = await import("@/lib/clinicorp/service");
    expect(assinanteDaResposta({ SubscriberBussinessUID: "abc" })).toBe("abc");
    expect(assinanteDaResposta([{ SubscriberBusinessUID: "x1" }])).toBe("x1");
    expect(assinanteDaResposta({ data: [{ subscriber_id: 42 }] })).toBe("42");
    expect(assinanteDaResposta({ Namespace: "n" })).toBeNull();
    expect(assinanteDaResposta(null)).toBeNull();
  });
});

describe("horário ocupado nunca é oferecido", () => {
  it("tira o que já tem paciente, evento do profissional ou da unidade, e ignora desmarcado", async () => {
    const { lerOcupados, semOcupados } = await import("@/lib/clinicorp/agenda");
    const agenda = [
      { ItemType: "APPOINTMENT", AtomicDate: 20261218, fromTime: "15:00", toTime: "15:30", Dentist_PersonId: 7 },
      { ItemType: "APPOINTMENT", AtomicDate: 20261218, fromTime: "16:00", toTime: "16:30", Dentist_PersonId: 7, Canceled: "X" },
      { ItemType: "APPOINTMENT", AtomicDate: 20261218, fromTime: "09:00", toTime: "09:30", Dentist_PersonId: 99 },
      { ItemType: "EVENT", AtomicDate: 20261219, fromTime: "10:00", toTime: "11:00" },
      { ItemType: "ASSIGN", AtomicDate: 20261221, AllDay: "X", Dentist_PersonId: 7 },
    ];
    const ocupados = lerOcupados(agenda, 7);
    const dias = [
      { data: "2026-12-18", horarios: ["09:00", "14:30", "15:00", "16:00"] },
      { data: "2026-12-19", horarios: ["10:00", "11:00"] },
      { data: "2026-12-21", horarios: ["10:00"] },
    ];
    expect(semOcupados(dias, ocupados, 30)).toEqual([
      { data: "2026-12-18", horarios: ["09:00", "14:30", "16:00"] },
      { data: "2026-12-19", horarios: ["11:00"] },
    ]);
    // Consulta de 60 min às 14:30 invade o paciente das 15:00.
    expect(semOcupados([{ data: "2026-12-18", horarios: ["14:30"] }], ocupados, 60)).toEqual([]);
  });
});

describe("vagas do horário de atendimento", () => {
  it("fatia o expediente pela duração, respeita o almoço e os dias da semana", async () => {
    const { vagasDoExpediente, lerConfig } = await import("@/lib/clinicorp/agenda");
    const vagas = vagasDoExpediente({
      de: "2026-12-18", // sexta
      ate: "2026-12-20", // domingo
      horarios: [
        { dia: 5, inicio: "08:00", fim: "12:00" },
        { dia: 5, inicio: "13:30", fim: "16:00" },
      ],
      duracaoMin: 60,
      apenasHorasCheias: false,
    });
    expect(vagas).toEqual([{ data: "2026-12-18", horarios: ["08:00", "09:00", "10:00", "11:00", "13:30", "14:30"] }]);
    const cheias = vagasDoExpediente({ de: "2026-12-18", ate: "2026-12-18", horarios: [{ dia: 5, inicio: "13:30", fim: "16:00" }], duracaoMin: 30, apenasHorasCheias: true });
    expect(cheias).toEqual([{ data: "2026-12-18", horarios: ["14:00", "15:00"] }]);
    // Config antiga (sem horários) ganha o padrão seg–sex 08–18 e não se perde.
    expect(lerConfig({ clinica_id: 3, duracao_min: 60 }).horarios).toHaveLength(5);
  });
});

describe("agenda real em formatos variados", () => {
  it("hora sem zero à esquerda, ISO, número; lista embrulhada; ids que não casam bloqueiam tudo", async () => {
    const { itensDaAgenda, ocupadosDoProfissional, semOcupados, minutosFlex } = await import("@/lib/clinicorp/agenda");
    expect(minutosFlex("9:00")).toBe(540);
    expect(minutosFlex("09:00:00")).toBe(540);
    expect(minutosFlex(900)).toBe(540);
    expect(minutosFlex("2026-12-21T09:30:00")).toBe(570);
    const itens = itensDaAgenda({ items: [{ AtomicDate: 20261221, fromTime: "9:00", toTime: "10:00", Dentist_PersonId: 555 }] })!;
    expect(itens).toHaveLength(1);
    // Profissional configurado com id 7, agenda com 555: não casa → ocupa para todos.
    const dias = [{ data: "2026-12-21", horarios: ["09:00", "14:00"] }];
    expect(semOcupados(dias, ocupadosDoProfissional(itens, 7, false), 60)).toEqual([{ data: "2026-12-21", horarios: ["14:00"] }]);
    // Hora ilegível: o dia inteiro fica ocupado.
    const semHora = itensDaAgenda([{ AtomicDate: 20261221, fromTime: "??", Dentist_PersonId: 7 }])!;
    expect(semOcupados(dias, ocupadosDoProfissional(semHora, 7, true), 60)).toEqual([]);
    expect(itensDaAgenda("erro")).toBeNull();
  });
});

describe("agendar na Clinicorp cabe no turno", () => {
  it("profissional_id numérico é aceito (antes era recusado como fora da conversa)", async () => {
    const db = {} as never;
    await expect(
      escritaCabeNoTurno(db, "org", "contato", "crm_clinicorp_agendar", { data: "2026-12-21", hora: "14:00", profissional_id: 123 }),
    ).resolves.toEqual({ permitido: true });
    const recusa = await escritaCabeNoTurno(db, "org", "contato", "crm_clinicorp_agendar", { profissional_id: "123" });
    expect(recusa.permitido).toBe(false);
  });
});

describe("o agente da Clinicorp marca, não encaminha", () => {
  it("quem tem crm_clinicorp_agendar recebe o bloco que manda marcar e proíbe 'a equipe confirma'", async () => {
    const { blocosDeAgendaResidentes, CLINICORP_SYSTEM_BLOCK } = await import("@/lib/agent-engine/agent/inbound-turn");
    expect(blocosDeAgendaResidentes(["crm_clinicorp_horarios_livres", "crm_clinicorp_agendar"])).toContain(CLINICORP_SYSTEM_BLOCK);
    expect(blocosDeAgendaResidentes(["crm_clinicorp_horarios_livres"])).not.toContain(CLINICORP_SYSTEM_BLOCK);
    expect(CLINICORP_SYSTEM_BLOCK).toContain("chame crm_clinicorp_agendar");
    expect(CLINICORP_SYSTEM_BLOCK).toContain("NUNCA diga");
  });
});
