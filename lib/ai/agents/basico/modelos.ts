/**
 * MODELOS POR SEGMENTO do modo básico.
 *
 * Um modelo só PREENCHE as respostas do assistente (função, tom, exemplo de
 * descrição e orientações). O cliente revisa e muda o que quiser antes de
 * publicar; nada aqui grava sozinho. Texto em português do Brasil porque vira
 * instrução para a IA (o mesmo motivo de `montar-instrucoes.ts`).
 */
import type { Finalidade, Tom } from "./montar-instrucoes";

export interface ModeloDeSegmento {
  id: string;
  finalidade: Finalidade;
  tom: Tom;
  /** Exemplo para o campo "Descreva a empresa" (só sugere; o cliente troca). */
  exemploDeDescricao: string;
  /** Vai para "Como o agente deve se comportar". */
  comportamento: string;
}

export const MODELOS: ReadonlyArray<ModeloDeSegmento> = [
  {
    id: "clinica_odonto",
    finalidade: "agendamento",
    tom: "normal",
    exemploDeDescricao:
      "Clínica odontológica no bairro X. Atendemos de segunda a sexta, das 8h às 18h. Serviços: avaliação, limpeza, clareamento, implantes, ortodontia (aparelho) e próteses.",
    comportamento: [
      "- Na primeira mensagem, pergunte o nome do paciente e o que ele procura.",
      "- Não passe preço de tratamento pelo WhatsApp: explique que o valor depende da avaliação e ofereça agendar a avaliação.",
      "- Para agendar: confirme nome completo, procedimento de interesse, dia e horário, e marque a consulta na agenda assim que o paciente confirmar.",
      "- Em caso de dor forte, sangramento ou trauma, trate como urgência e passe para a equipe na hora.",
      "- Nunca dê diagnóstico nem indique remédio.",
    ].join("\n"),
  },
  {
    id: "clinica_estetica",
    finalidade: "agendamento",
    tom: "descontraido",
    exemploDeDescricao:
      "Clínica de estética e saúde. Procedimentos: limpeza de pele, botox, preenchimento, depilação a laser e harmonização facial. Atendemos de segunda a sábado.",
    comportamento: [
      "- Seja acolhedor e pergunte o nome e qual procedimento interessa.",
      "- Explique de forma simples como o procedimento funciona, sem prometer resultado.",
      "- Valores só com base nos materiais da clínica; se não tiver, ofereça uma avaliação.",
      "- Para agendar, confirme nome, procedimento, dia e horário de preferência.",
    ].join("\n"),
  },
  {
    id: "loja",
    finalidade: "vendas",
    tom: "descontraido",
    exemploDeDescricao:
      "Loja de roupas femininas com entrega para todo o Brasil. Aceitamos Pix, cartão em até 6x e boleto. Trocas em até 30 dias.",
    comportamento: [
      "- Pergunte o que o cliente procura (peça, tamanho, cor, ocasião) antes de sugerir.",
      "- Sugira no máximo 3 opções por vez e mostre o preço quando estiver nos materiais da loja.",
      "- Informe formas de pagamento, prazo de entrega e política de troca quando perguntarem.",
      "- Quando o cliente decidir, colete nome, endereço com CEP e forma de pagamento, e passe para a equipe finalizar.",
    ].join("\n"),
  },
  {
    id: "restaurante",
    finalidade: "atendimento",
    tom: "descontraido",
    exemploDeDescricao:
      "Restaurante e delivery. Funcionamos de terça a domingo, das 11h às 23h. Entregamos num raio de 5 km. Cardápio com pratos executivos, massas e porções.",
    comportamento: [
      "- Informe horário de funcionamento, área de entrega e cardápio com base nos materiais.",
      "- Para pedidos, anote itens, quantidades, endereço, forma de pagamento e observações, e confirme o resumo com o cliente.",
      "- Para reservas, pergunte data, horário e número de pessoas.",
      "- Reclamações ou atrasos: peça desculpas e passe para a equipe.",
    ].join("\n"),
  },
  {
    id: "servicos",
    finalidade: "vendas",
    tom: "normal",
    exemploDeDescricao:
      "Empresa de serviços (ex.: instalação de ar-condicionado, reformas, assistência técnica). Atendemos a cidade X e região, de segunda a sábado.",
    comportamento: [
      "- Entenda o serviço que o cliente precisa, o local e a urgência.",
      "- Peça fotos ou detalhes quando ajudar a entender o problema.",
      "- Não feche preço sem visita ou orçamento da equipe: colete os dados e diga que um técnico vai retornar.",
      "- Colete nome, endereço/bairro e melhor horário para contato.",
    ].join("\n"),
  },
  {
    id: "imobiliaria",
    finalidade: "vendas",
    tom: "normal",
    exemploDeDescricao:
      "Imobiliária com imóveis para venda e aluguel na cidade X. Trabalhamos com casas, apartamentos e salas comerciais.",
    comportamento: [
      "- Pergunte se é compra ou aluguel, região, faixa de valor, número de quartos e prazo.",
      "- Apresente apenas imóveis que estejam nos materiais da imobiliária.",
      "- Para visitas, colete nome, telefone, imóvel de interesse e dia/horário preferidos, e passe para um corretor.",
    ].join("\n"),
  },
];

export function modeloPorId(id: string | null | undefined): ModeloDeSegmento | null {
  return MODELOS.find((m) => m.id === id) ?? null;
}
