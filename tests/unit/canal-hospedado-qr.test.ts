import { describe, expect, it } from "vitest";

import { StevoApiError } from "@/lib/channels/stevo/client";
import { motivoDoErro, nomeDaInstancia, qrComoImagem } from "@/lib/channels/stevo/provisionar";

describe("QR Code do WhatsApp hospedado", () => {
  it("aceita data-URI, base64 de PNG e texto puro do QR", async () => {
    expect(await qrComoImagem("data:image/png;base64,AAA")).toBe("data:image/png;base64,AAA");
    expect(await qrComoImagem("iVBORw0KGgoAAAA")).toBe("data:image/png;base64,iVBORw0KGgoAAAA");
    expect(await qrComoImagem("2@abc,def,ghi")).toMatch(/^data:image\/png;base64,/);
    expect(await qrComoImagem(null)).toBeNull();
  });

  it("nome da instância fica entre 3 e 60 caracteres", () => {
    expect(nomeDaInstancia("Clínica <Sorriso>")).toBe("Clínica Sorriso");
    expect(nomeDaInstancia("a")).toBe("WhatsApp LCX");
    expect(nomeDaInstancia("x".repeat(80))).toHaveLength(60);
  });

  it("traduz os erros da conta (sem slot, chave restrita, QR não pronto)", () => {
    const e = (status: number, code: string) => new StevoApiError(status, code, "", false, null, null);
    expect(motivoDoErro(e(409, "no_available_slot")).reason).toMatch(/Sem instância disponível/);
    expect(motivoDoErro(e(403, "key_restricted")).reason).toMatch(/permissão/);
    expect(motivoDoErro(e(409, "not_ready")).status).toBe(409);
  });
});
