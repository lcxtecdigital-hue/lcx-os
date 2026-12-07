/**
 * Metadados client-safe das ferramentas da agenda da Clinicorp.
 *
 * `modulo: "clinicorp"`: com o módulo desligado, nenhuma destas ferramentas é
 * oferecida — nem ao agente, nem ao MCP, nem ao seletor. Ver `deModuloDesligado`.
 */
import { declararTools } from "./tipos";

export const TOOLS_CLINICORP = declararTools([
  {
    name: "crm_clinicorp_profissionais", category: "read" as const,
    rotulo: "Ver profissionais da Clinicorp",
    explicacao: "Mostra os profissionais que a clínica liberou para o agente agendar.",
    oQueToca: "Agenda da Clinicorp", risco: "seguro" as const, pacotes: ["organizar"] as const, modulo: "clinicorp" as const,
  },
  {
    name: "crm_clinicorp_horarios_livres", category: "read" as const,
    rotulo: "Ver horários livres na Clinicorp",
    explicacao: "Consulta os horários livres reais da agenda da clínica, dentro da antecedência e dos dias que ela permite.",
    oQueToca: "Agenda da Clinicorp", risco: "seguro" as const, pacotes: ["reter"] as const, modulo: "clinicorp" as const,
  },
  {
    name: "crm_clinicorp_meus_agendamentos", category: "read" as const,
    rotulo: "Ver agendamentos do cliente na Clinicorp",
    explicacao: "Mostra as consultas do cliente da conversa, encontrado pelo telefone.",
    oQueToca: "Agenda da Clinicorp", risco: "seguro" as const, pacotes: ["reter"] as const, modulo: "clinicorp" as const,
  },
  {
    name: "crm_clinicorp_agendar", category: "write" as const,
    rotulo: "Agendar na Clinicorp",
    explicacao: "Marca a consulta na agenda da clínica depois que o cliente confirma dia, hora e profissional; cadastra o paciente se for novo.",
    oQueToca: "Agenda da Clinicorp", risco: "critico" as const, pacotes: ["reter"] as const, modulo: "clinicorp" as const,
  },
  {
    name: "crm_clinicorp_cancelar", category: "write" as const,
    rotulo: "Cancelar agendamento na Clinicorp",
    explicacao: "Cancela uma consulta do cliente da conversa depois que ele confirma qual.",
    oQueToca: "Agenda da Clinicorp", risco: "critico" as const, pacotes: ["reter"] as const, modulo: "clinicorp" as const,
  },
]);

/** Os nomes, para o interruptor "Agendar pela Clinicorp" do modo simples. */
export const FERRAMENTAS_CLINICORP: readonly string[] = TOOLS_CLINICORP.map((t) => t.name);
