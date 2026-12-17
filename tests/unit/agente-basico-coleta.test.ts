import { describe, expect, it } from "vitest";

import { aplicarColeta, chavesDaColeta, semColeta } from "@/lib/ai/agents/basico/coleta";

describe("coleta de dados do modo simples", () => {
  const campos = [
    { key: "procedimento", label: "Procedimento de interesse" },
    { key: "convenio", label: "Convênio" },
  ];

  it("acrescenta a seção e lê de volta as chaves marcadas", () => {
    const prompt = aplicarColeta("Você é a Ana.", campos);
    expect(prompt.startsWith("Você é a Ana.")).toBe(true);
    expect(chavesDaColeta(prompt)).toEqual(["procedimento", "convenio"]);
    expect(semColeta(prompt)).toBe("Você é a Ana.");
  });

  it("trocar a seleção substitui a seção, e nada marcado a remove", () => {
    const uma = aplicarColeta(aplicarColeta("Texto", campos), [campos[1]!]);
    expect(chavesDaColeta(uma)).toEqual(["convenio"]);
    expect(uma.match(/# Dados a coletar/g)).toHaveLength(1);
    expect(aplicarColeta(uma, [])).toBe("Texto");
  });

  it("prompt sem seção não tem chaves", () => {
    expect(chavesDaColeta("qualquer coisa")).toEqual([]);
  });
});
