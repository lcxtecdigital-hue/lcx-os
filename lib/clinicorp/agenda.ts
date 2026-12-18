/**
 * Clinicorp — as regras PURAS da agenda (sem rede, sem banco), testáveis.
 *
 * O formato da Clinicorp, pela documentação:
 *   - `/business/list_available_times` → `[{ date: YYYYMMDD, slots: [{ fromTime: "HH:mm", toTime: "HH:mm" }] }]`
 *   - datas de pesquisa em `YYYYMMDD`; agendamento com `date` em ISO 8601 e
 *     `fromTime`/`toTime` em `HH:mm`.
 * O leitor é tolerante (número ou texto, ordem dos campos) e o que não
 * reconhecer fica de fora — nunca inventa horário.
 */
import { z } from "zod";

export const configClinicorpSchema = z.object({
  clinica_id: z.number().int().positive().nullable().default(null),
  clinica_nome: z.string().max(200).nullable().default(null),
  /** Profissionais que o agente pode oferecer. Vazio = nenhum (o agente não agenda). */
  profissionais: z
    .array(z.object({ id: z.number().int().positive(), nome: z.string().max(200) }))
    .max(50)
    .default([]),
  /** Duração da consulta que o agente marca, em minutos. */
  duracao_min: z.number().int().min(5).max(480).default(60),
  /** Não oferece horário que começa antes de agora + N horas. */
  antecedencia_horas: z.number().int().min(0).max(168).default(2),
  /** Oferece horários só nos próximos N dias. */
  dias_a_frente: z.number().int().min(1).max(90).default(15),
  /** Categoria de agendamento da Clinicorp (opcional). */
  categoria_id: z.number().int().positive().nullable().default(null),
  /** Texto do procedimento gravado no agendamento (opcional), ex.: "Avaliação". */
  procedimento: z.string().max(200).nullable().default(null),
  /**
   * HORÁRIO DE ATENDIMENTO que o agente pode oferecer, definido no LCX OS (e não
   * a "disponibilidade" calculada pela Clinicorp). Cada item é um intervalo de um
   * dia da semana (0 = domingo … 6 = sábado); mais de um intervalo no mesmo dia
   * separa o almoço. As vagas saem daqui, e tudo que está marcado na agenda real
   * da Clinicorp (consulta, evento, bloqueio) é tirado antes de oferecer.
   */
  horarios: z
    .array(
      z.object({
        dia: z.number().int().min(0).max(6),
        inicio: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        fim: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
      }),
    )
    .max(28)
    .default([1, 2, 3, 4, 5].map((dia) => ({ dia, inicio: "08:00", fim: "18:00" }))),
  /** Só oferece horários cheios (09:00, 10:00…). */
  apenas_horas_cheias: z.boolean().default(false),
});
export type ConfigClinicorp = z.infer<typeof configClinicorpSchema>;

export function lerConfig(bruto: unknown): ConfigClinicorp {
  const r = configClinicorpSchema.safeParse(bruto ?? {});
  return r.success ? r.data : configClinicorpSchema.parse({});
}

const pad = (n: number) => String(n).padStart(2, "0");

/** `2026-12-09` → `20261209`. */
export function dataCompacta(iso: string): string {
  return iso.replace(/-/g, "");
}

/** `20261209` (número ou texto) → `2026-12-09`, ou `null`. */
export function dataIsoDeCompacta(v: unknown): string | null {
  const s = String(v ?? "").replace(/\D/g, "");
  if (s.length !== 8) return null;
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

export function horaValida(h: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(h);
}

export function minutosDe(h: string): number {
  const [a, b] = h.split(":").map(Number);
  return (a ?? 0) * 60 + (b ?? 0);
}

/** `"14:00"` + 30 → `"14:30"`. Passou da meia-noite → `null` (não marca virando o dia). */
export function somarMinutos(h: string, minutos: number): string | null {
  const total = minutosDe(h) + minutos;
  if (total >= 24 * 60) return null;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

export interface DiaLivre {
  data: string; // YYYY-MM-DD
  horarios: string[]; // HH:mm de início
}

/**
 * A resposta de horários livres → dias e horários de início.
 *
 * A documentação mostra os exemplos de `fromTime`/`toTime` trocados; por isso o
 * início é o MENOR dos dois.
 */
export function lerHorariosLivres(resposta: unknown): DiaLivre[] {
  if (!Array.isArray(resposta)) return [];
  const dias: DiaLivre[] = [];
  for (const item of resposta) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const data = dataIsoDeCompacta(o.date ?? o.Date);
    if (!data) continue;
    const horarios = new Set<string>();
    for (const s of Array.isArray(o.slots) ? o.slots : []) {
      if (!s || typeof s !== "object") continue;
      const so = s as Record<string, unknown>;
      const candidatos = [so.fromTime, so.toTime]
        .map((x) => (typeof x === "string" ? x.slice(0, 5) : ""))
        .filter(horaValida)
        .sort((a, b) => minutosDe(a) - minutosDe(b));
      if (candidatos[0]) horarios.add(candidatos[0]);
    }
    if (horarios.size > 0) dias.push({ data, horarios: [...horarios].sort((a, b) => minutosDe(a) - minutosDe(b)) });
  }
  return dias.sort((a, b) => a.data.localeCompare(b.data));
}

/**
 * Tira o que a clínica não quer oferecer: antes de agora + antecedência, e
 * depois da janela de dias. `agora` é a hora LOCAL da clínica em `YYYY-MM-DD` e `HH:mm`.
 */
export function filtrarPelaRegra(
  dias: DiaLivre[],
  regra: { hojeData: string; agoraHora: string; antecedenciaHoras: number; ultimoDia: string },
): DiaLivre[] {
  const limite = minutosDe(regra.agoraHora) + regra.antecedenciaHoras * 60;
  const diasExtras = Math.floor(limite / (24 * 60));
  const limiteNoDia = limite % (24 * 60);
  const primeiroDia = somarDias(regra.hojeData, diasExtras);
  return dias
    .filter((d) => d.data >= primeiroDia && d.data <= regra.ultimoDia)
    .map((d) => ({
      ...d,
      horarios: d.data === primeiroDia ? d.horarios.filter((h) => minutosDe(h) >= limiteNoDia) : d.horarios,
    }))
    .filter((d) => d.horarios.length > 0);
}

export function somarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(a!, (m ?? 1) - 1, d ?? 1));
  dt.setUTCDate(dt.getUTCDate() + dias);
  return dt.toISOString().slice(0, 10);
}

/** Data e hora LOCAL de um fuso (ex.: America/Sao_Paulo). */
export function agoraNoFuso(fuso: string, agora: Date = new Date()): { data: string; hora: string } {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: fuso,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(agora);
  const v = (t: string) => partes.find((p) => p.type === t)?.value ?? "00";
  const hora = v("hour") === "24" ? "00" : v("hour");
  return { data: `${v("year")}-${v("month")}-${v("day")}`, hora: `${hora}:${v("minute")}` };
}

/** Telefone E.164 do contato (`+5521999998888`) → só dígitos sem o 55, como a clínica cadastra. */
export function telefoneParaClinicorp(e164: string | null | undefined): string | null {
  const d = (e164 ?? "").replace(/\D/g, "");
  if (d.length < 10) return null;
  return d.startsWith("55") && d.length >= 12 ? d.slice(2) : d;
}

/** O id de paciente que `/patient/get` devolve (objeto ou lista). */
export function pacienteDaResposta(resposta: unknown): { id: number; nome: string | null } | null {
  const lista = Array.isArray(resposta) ? resposta : resposta ? [resposta] : [];
  for (const p of lista) {
    if (!p || typeof p !== "object") continue;
    const o = p as Record<string, unknown>;
    const id = Number(o.PatientId ?? o.id ?? o.Id);
    if (Number.isInteger(id) && id > 0) return { id, nome: typeof o.Name === "string" ? o.Name : null };
  }
  return null;
}

/** Os agendamentos de `/patient/list_appointments`, futuros primeiro. */
export function lerAgendamentos(resposta: unknown): Array<{ id: number; data: string | null; inicio: string | null; fim: string | null }> {
  if (!Array.isArray(resposta)) return [];
  return resposta
    .map((a) => (a && typeof a === "object" ? (a as Record<string, unknown>) : null))
    .filter((a): a is Record<string, unknown> => !!a && Number.isInteger(Number(a.id)) && Number(a.id) > 0)
    .map((a) => {
      const bruta = typeof a.date === "string" ? a.date.slice(0, 10) : dataIsoDeCompacta(a.AtomicDate);
      return {
        id: Number(a.id),
        data: bruta && /^\d{4}-\d{2}-\d{2}$/.test(bruta) ? bruta : null,
        inicio: typeof a.fromTime === "string" && horaValida(a.fromTime.slice(0, 5)) ? a.fromTime.slice(0, 5) : null,
        fim: typeof a.toTime === "string" && horaValida(a.toTime.slice(0, 5)) ? a.toTime.slice(0, 5) : null,
      };
    });
}

/** Um horário OCUPADO na agenda do profissional (ou da unidade inteira). */
export interface Ocupado {
  data: string; // YYYY-MM-DD
  inicio: number; // minutos desde 00:00
  fim: number;
}

const marcado = (v: unknown) => typeof v === "string" && v.trim().toUpperCase() === "X";

/** Hora em qualquer formato que a API devolva ("9:00", "09:00:00", "0900", 900) → minutos, ou `null`. */
export function minutosFlex(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) {
    const h = Math.floor(v / 100);
    const m = v % 100;
    return h >= 0 && h < 24 && m >= 0 && m < 60 ? h * 60 + m : null;
  }
  if (typeof v !== "string") return null;
  const t = v.trim();
  const iso = t.match(/T(\d{2}):(\d{2})/);
  const m = iso ?? t.match(/^(\d{1,2})(?::|h)?(\d{2})?/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2] === undefined ? 0 : Number(m[2]);
  return h >= 0 && h < 24 && min >= 0 && min < 60 ? h * 60 + min : null;
}

/** A lista de itens dentro da resposta (lista crua, ou a primeira lista dentro do objeto). `null` = ilegível. */
export function listaDaResposta(resposta: unknown): unknown[] | null {
  if (Array.isArray(resposta)) return resposta;
  if (resposta && typeof resposta === "object") {
    for (const v of Object.values(resposta as Record<string, unknown>)) if (Array.isArray(v)) return v;
  }
  return null;
}

/** Um item ativo da agenda: data, intervalo e o profissional (ou `null` = da unidade / sem dono). */
export interface ItemDaAgenda extends Ocupado {
  dono: number | null;
}

/**
 * A agenda do período (`appointment/list` com `includeAssigns`) → itens ATIVOS.
 * Desmarcado/excluído fica de fora. Dia inteiro ocupa o dia todo. Item com data
 * mas sem hora legível ocupa O DIA TODO — na dúvida, ocupa: oferecer horário
 * tomado é o pior erro possível aqui. `null` = resposta ilegível (quem chama recusa).
 */
export function itensDaAgenda(resposta: unknown): ItemDaAgenda[] | null {
  const lista = listaDaResposta(resposta);
  if (lista === null) return null;
  const out: ItemDaAgenda[] = [];
  for (const item of lista) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    if (marcado(o.Canceled) || marcado(o.Deleted) || o.Canceled === true || o.Deleted === true) continue;
    const donoBruto = Number(o.Dentist_PersonId ?? o.DentistPersonId ?? o.professionalId);
    const dono = Number.isFinite(donoBruto) && donoBruto > 0 ? donoBruto : null;
    const data =
      dataIsoDeCompacta(o.AtomicDate) ??
      (typeof o.date === "string" && /^\d{4}-\d{2}-\d{2}/.test(o.date) ? o.date.slice(0, 10) : null) ??
      (typeof o.Date === "string" && /^\d{4}-\d{2}-\d{2}/.test(o.Date) ? o.Date.slice(0, 10) : null);
    if (!data) continue;
    const a = minutosFlex(o.fromTime ?? o.FromTime);
    const b = minutosFlex(o.toTime ?? o.ToTime);
    if (marcado(o.AllDay) || a === null || b === null) {
      out.push({ data, inicio: 0, fim: 24 * 60, dono });
      continue;
    }
    const ini = Math.min(a, b);
    const fim = Math.max(a, b);
    out.push({ data, inicio: ini, fim: fim === ini ? ini + 1 : fim, dono });
  }
  return out;
}

/**
 * O que ocupa UM profissional. Os ids de `list_all_professionals` podem não ser
 * os `Dentist_PersonId` da agenda: se NENHUM item casa com nenhum profissional
 * configurado, não dá para separar por pessoa — tudo ocupa (`casaPorProfissional = false`).
 */
export function ocupadosDoProfissional(itens: ItemDaAgenda[], profissionalId: number, casaPorProfissional: boolean): Ocupado[] {
  return itens.filter((i) => !casaPorProfissional || i.dono === null || i.dono === profissionalId);
}

/** Compatível com o leitor anterior (testes): itens do profissional, sem resposta ilegível. */
export function lerOcupados(resposta: unknown, profissionalId: number): Ocupado[] {
  return ocupadosDoProfissional(itensDaAgenda(resposta) ?? [], profissionalId, true);
}

/** Tira os inícios cuja consulta (início + duração) encosta em algo ocupado. */
export function semOcupados(dias: DiaLivre[], ocupados: Ocupado[], duracaoMin: number): DiaLivre[] {
  return dias
    .map((d) => {
      const doDia = ocupados.filter((o) => o.data === d.data);
      return {
        ...d,
        horarios: d.horarios.filter((h) => {
          const ini = minutosDe(h);
          const fim = ini + duracaoMin;
          return !doDia.some((o) => ini < o.fim && o.inicio < fim);
        }),
      };
    })
    .filter((d) => d.horarios.length > 0);
}


/** Dia da semana (0 = domingo) de uma data `YYYY-MM-DD`. */
export function diaDaSemana(iso: string): number {
  const [a, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(a!, (m ?? 1) - 1, d ?? 1)).getUTCDay();
}

/**
 * As vagas do HORÁRIO DE ATENDIMENTO entre duas datas: cada intervalo do dia é
 * fatiado pela duração da consulta, e só entra a vaga que TERMINA dentro dele.
 */
export function vagasDoExpediente(input: {
  de: string;
  ate: string;
  horarios: ConfigClinicorp["horarios"];
  duracaoMin: number;
  apenasHorasCheias: boolean;
}): DiaLivre[] {
  const dias: DiaLivre[] = [];
  for (let data = input.de, i = 0; data <= input.ate && i < 120; data = somarDias(data, 1), i++) {
    const semana = diaDaSemana(data);
    const inicios = new Set<number>();
    for (const faixa of input.horarios.filter((h) => h.dia === semana)) {
      const fim = minutosDe(faixa.fim);
      for (let t = minutosDe(faixa.inicio); t + input.duracaoMin <= fim; t += input.duracaoMin) {
        if (input.apenasHorasCheias && t % 60 !== 0) continue;
        inicios.add(t);
      }
    }
    if (inicios.size > 0) {
      dias.push({
        data,
        horarios: [...inicios].sort((a, b) => a - b).map((t) => `${pad(Math.floor(t / 60))}:${pad(t % 60)}`),
      });
    }
  }
  return dias;
}
