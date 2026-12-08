import { describe, expect, it } from "vitest";

import { nomeDaRede, problemaDoCanal } from "@/lib/channels/monitoramento";

const agora = Date.parse("2026-12-08T18:00:00Z");

describe("monitoramento de canais da plataforma", () => {
  it("nomeia a rede, nunca o fornecedor", () => {
    expect(nomeDaRede({ provider: "stevo" })).toBe("WhatsApp");
    expect(nomeDaRede({ provider: "meta_social", social_platform: "instagram" })).toBe("Instagram");
    expect(nomeDaRede({ provider: "meta_social", social_platform: "facebook" })).toBe("Messenger");
  });

  it("parado ou com falha é crítico; conectado não alerta", () => {
    expect(problemaDoCanal({ provider: "stevo", status: "STOPPED", display_name: "Clínica" }, agora)).toEqual({
      severidade: "critical",
      mensagem: "WhatsApp (Clínica): desconectado",
    });
    expect(problemaDoCanal({ provider: "stevo", status: "FAILED" }, agora)?.severidade).toBe("critical");
    expect(problemaDoCanal({ provider: "stevo", status: "WORKING" }, agora)).toBeNull();
  });

  it("esperando QR só alerta depois de 15 minutos", () => {
    const recente = { provider: "stevo", status: "SCAN_QR_CODE", last_status_change_at: "2026-12-08T17:55:00Z" };
    const antigo = { ...recente, last_status_change_at: "2026-12-08T17:00:00Z" };
    expect(problemaDoCanal(recente, agora)).toBeNull();
    expect(problemaDoCanal(antigo, agora)?.mensagem).toBe("WhatsApp: aguardando leitura do QR Code");
  });
});
