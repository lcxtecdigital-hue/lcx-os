import { describe, expect, it } from "vitest";

import { MODELOS, modeloPorId } from "@/lib/ai/agents/basico/modelos";
import { FINALIDADES, LIMITES, TONS, montarInstrucoes, validarRespostas } from "@/lib/ai/agents/basico/montar-instrucoes";

describe("modelos por segmento do agente básico", () => {
  it("cada modelo tem id único, função e tom válidos e cabe nos limites da tela", () => {
    expect(new Set(MODELOS.map((m) => m.id)).size).toBe(MODELOS.length);
    for (const m of MODELOS) {
      expect(FINALIDADES).toContain(m.finalidade);
      expect(TONS).toContain(m.tom);
      expect(m.comportamento.length).toBeLessThanOrEqual(LIMITES.comportamento);
      expect(m.exemploDeDescricao.length).toBeLessThanOrEqual(LIMITES.descricao);
    }
  });

  it("um modelo aplicado gera instruções válidas com as orientações dele", () => {
    const m = modeloPorId("clinica_odonto")!;
    const respostas = { nome: "Ana", empresa: "Sorriso", descricao: m.exemploDeDescricao, finalidade: m.finalidade, tom: m.tom, comportamento: m.comportamento };
    expect(validarRespostas(respostas)).toBeNull();
    expect(montarInstrucoes(respostas)).toContain("Nunca dê diagnóstico");
    expect(modeloPorId("nao-existe")).toBeNull();
  });
});
