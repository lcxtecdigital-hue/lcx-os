import { describe, expect, it } from "vitest";

import { horaValida, opcaoDoTempo, tempoDoSeletor, TEMPO_DE_RESPOSTA_PADRAO_MS } from "@/lib/ai/agents/basico/opcoes";
import { versionCreateSchema } from "@/lib/ai/agents/validation";

/** Modo simples: "Tempo de resposta" é a espera antes de responder (inbound_debounce_ms). */
describe("tempo de resposta do modo simples", () => {
  it("cada opção cabe no que a versão do agente aceita", () => {
    for (const ms of [0, 5000, 10000, 30000, 60000, TEMPO_DE_RESPOSTA_PADRAO_MS]) {
      expect(versionCreateSchema.shape.inbound_debounce_ms.safeParse(ms).success).toBe(true);
    }
  });

  it("valor gravado aparece como está: padrão da plataforma e valor personalizado", () => {
    expect(opcaoDoTempo(null)).toEqual({ valor: "padrao", personalizado: null });
    expect(opcaoDoTempo(30000)).toEqual({ valor: "30000", personalizado: null });
    expect(opcaoDoTempo(15000)).toEqual({ valor: "15000", personalizado: "15 segundos" });
  });

  it("o seletor volta ao valor da versão, com o teto de 60 s", () => {
    expect(tempoDoSeletor("padrao")).toBeNull();
    expect(tempoDoSeletor("0")).toBe(0);
    expect(tempoDoSeletor("90000")).toBe(60000);
  });

  it("hora HH:MM", () => {
    expect(horaValida("08:00")).toBe(true);
    expect(horaValida("24:00")).toBe(false);
    expect(horaValida("8:00")).toBe(false);
  });
});
