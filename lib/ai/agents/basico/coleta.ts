/**
 * "O QUE O AGENTE DEVE PERGUNTAR" — a coleta de dados do modo simples.
 *
 * Não cria tabela nem ferramenta nova: usa o que o CRM já tem.
 *   - os campos são os CAMPOS DO NEGÓCIO do funil (Configurações → Funis);
 *   - o agente grava com `crm_update_lead` (custom_fields), que já confere o
 *     valor contra a conversa e recusa o que o cliente não disse;
 *   - a lista do que perguntar vira uma seção marcada no `system_prompt`, que
 *     esta tela lê de volta para saber o que está marcado.
 *
 * PURO: sem banco, sem rede.
 */

/** As ferramentas que a coleta precisa: achar o negócio da conversa, ler e gravar. */
export const FERRAMENTAS_DA_COLETA = ["crm_list_leads", "crm_get_lead", "crm_update_lead"] as const;

export const INICIO_DA_COLETA = "# Dados a coletar";
export const FIM_DA_COLETA = "# Fim dos dados a coletar";

export interface CampoDaColeta {
  key: string;
  label: string;
}

const SECAO = new RegExp(`\\n*${escapar(INICIO_DA_COLETA)}[\\s\\S]*?${escapar(FIM_DA_COLETA)}\\n*`);

function escapar(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** O prompt sem a seção da coleta (o que a pessoa edita em "Comportamento"). */
export function semColeta(prompt: string): string {
  return prompt.replace(SECAO, "\n\n").trim();
}

/** As chaves marcadas na seção da coleta do prompt. */
export function chavesDaColeta(prompt: string): string[] {
  const secao = prompt.match(SECAO)?.[0];
  if (!secao) return [];
  return [...secao.matchAll(/\(chave: `([^`]+)`\)/g)].map((m) => m[1]!);
}

/** A seção da coleta para os campos escolhidos. */
export function montarSecaoDaColeta(campos: CampoDaColeta[]): string {
  return [
    INICIO_DA_COLETA,
    "Durante a conversa, descubra as informações abaixo. Pergunte de forma natural, UMA de cada vez, sem parecer formulário, e só quando fizer sentido no assunto. Se o cliente não quiser responder, não insista.",
    ...campos.map((c) => `- ${c.label} (chave: \`${c.key}\`)`),
    "Assim que o cliente responder uma delas, grave no negócio desta conversa: use crm_list_leads para achar o negócio do cliente e crm_update_lead com custom_fields usando a chave indicada, com o valor que o cliente disse. Nunca grave o que ele não disse.",
    FIM_DA_COLETA,
  ].join("\n");
}

/** O prompt final: o texto da pessoa + a seção da coleta (ou sem ela, se nada marcado). */
export function aplicarColeta(instrucoes: string, campos: CampoDaColeta[]): string {
  const base = semColeta(instrucoes);
  return campos.length === 0 ? base : `${base}\n\n${montarSecaoDaColeta(campos)}`;
}
