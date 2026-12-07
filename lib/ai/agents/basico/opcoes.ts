/**
 * Opções do MODO SIMPLES em linguagem do dia a dia → valores da versão do agente.
 *
 * PURO. Cada opção é um valor que o editor completo já aceita: nada aqui cria
 * comportamento novo no motor, só um jeito mais fácil de escolher.
 */

/**
 * "Tempo de resposta" = `inbound_debounce_ms`: a espera antes de responder, em
 * que as mensagens seguidas do cliente viram uma resposta só. 0 responde na
 * hora; o teto do motor é 60 s.
 */
export const TEMPOS_DE_RESPOSTA = [
  { ms: 0, rotulo: "Imediatamente" },
  { ms: 5_000, rotulo: "5 segundos" },
  { ms: 10_000, rotulo: "10 segundos" },
  { ms: 30_000, rotulo: "30 segundos" },
  { ms: 60_000, rotulo: "1 minuto" },
] as const;

/** O padrão do modo simples: junta mensagens curtas sem parecer lento. */
export const TEMPO_DE_RESPOSTA_PADRAO_MS = 10_000;

/**
 * O que mostrar no seletor para o valor gravado. `null` (padrão da instalação)
 * e valores fora da lista aparecem como estão, para não trocar nada sem querer.
 */
export function opcaoDoTempo(ms: number | null | undefined): { valor: string; personalizado: string | null } {
  if (ms === null || ms === undefined) return { valor: "padrao", personalizado: null };
  const achada = TEMPOS_DE_RESPOSTA.find((o) => o.ms === ms);
  if (achada) return { valor: String(achada.ms), personalizado: null };
  return { valor: String(ms), personalizado: `${Math.round(ms / 1000)} segundos` };
}

/** Valor do seletor → `inbound_debounce_ms`. "padrao" volta a ser `null`. */
export function tempoDoSeletor(valor: string): number | null {
  if (valor === "padrao") return null;
  const n = Number(valor);
  return Number.isFinite(n) ? Math.min(60_000, Math.max(0, Math.round(n))) : null;
}

/** "Mensagens anteriores que ele lê" = `history_message_window`. */
export const JANELAS_DE_HISTORICO = [
  { n: 10, rotulo: "Curto (10 mensagens)" },
  { n: 20, rotulo: "Normal (20 mensagens)" },
  { n: 40, rotulo: "Longo (40 mensagens)" },
] as const;

export const DIAS_DA_SEMANA = [
  { id: 1, rotulo: "Seg" },
  { id: 2, rotulo: "Ter" },
  { id: 3, rotulo: "Qua" },
  { id: 4, rotulo: "Qui" },
  { id: 5, rotulo: "Sex" },
  { id: 6, rotulo: "Sáb" },
  { id: 0, rotulo: "Dom" },
] as const;

/** `HH:MM` válido (00:00–23:59). */
export function horaValida(h: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(h);
}
