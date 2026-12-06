import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";

import { corpoDoEnvio } from "@/lib/channels/adapters/meta-social";
import { lerSignedRequest } from "@/lib/channels/meta-social-pedido-assinado";
import { contasDaResposta, contasDoInstagramDaResposta, montarUrlDeLogin } from "@/lib/channels/meta-social/login";
import { assinaturaConfere, traduzirWebhookDaMeta } from "@/lib/channels/meta-social/webhook";
import { isPublicPath } from "@/lib/auth/public-paths";

/**
 * Instagram e Messenger diretos pela Meta: login unificado, contas autorizadas,
 * webhook do app e envio pela Página.
 */

const SEGREDO = "segredo-do-app-de-teste";

describe("login unificado", () => {
  it("monta a URL com config_id e code (token de usuário do sistema)", () => {
    const url = new URL(
      montarUrlDeLogin({ appId: "123", configId: "456", redirectUri: "https://x.tech/api/v1/meta-social/retorno", estado: "abc", versao: "v22.0" }),
    );
    expect(url.origin + url.pathname).toBe("https://www.facebook.com/v22.0/dialog/oauth");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      client_id: "123",
      config_id: "456",
      response_type: "code",
      override_default_response_type: "true",
      state: "abc",
    });
    expect(url.searchParams.has("scope")).toBe(false);
  });

  it("lê Páginas para o Messenger e as contas do Instagram vinculadas", () => {
    const resposta = {
      data: [
        { id: "P1", name: "Clínica", access_token: "tok1", instagram_business_account: { id: "IG1", username: "clinica" } },
        { id: "P2", name: "Loja", access_token: "tok2" },
        { id: "P3", name: "Sem token" },
      ],
    };
    expect(contasDaResposta(resposta, "facebook").map((c) => c.contaId)).toEqual(["P1", "P2"]);
    expect(contasDaResposta(resposta, "instagram")).toEqual([
      { rede: "instagram", contaId: "IG1", paginaId: "P1", tokenDaPagina: "tok1", nome: "clinica", usuario: "clinica" },
    ]);
  });
});

describe("login unificado — Instagram sem Página", () => {
  it("lê as contas compartilhadas e usa o id da conta e o token do usuário de sistema", () => {
    expect(contasDoInstagramDaResposta({ data: [{ id: "IG7", username: "lcxdigital" }, { username: "sem-id" }] }, "SUAT")).toEqual([
      { rede: "instagram", contaId: "IG7", paginaId: "IG7", tokenDaPagina: "SUAT", nome: "lcxdigital", usuario: "lcxdigital" },
    ]);
    expect(contasDoInstagramDaResposta(null, "SUAT")).toEqual([]);
  });
});

describe("webhook do app", () => {
  it("confere a assinatura X-Hub-Signature-256", () => {
    const corpo = '{"object":"page"}';
    const assinatura = `sha256=${createHmac("sha256", SEGREDO).update(corpo).digest("hex")}`;
    expect(assinaturaConfere(corpo, assinatura, SEGREDO)).toBe(true);
    expect(assinaturaConfere(corpo + " ", assinatura, SEGREDO)).toBe(false);
    expect(assinaturaConfere(corpo, null, SEGREDO)).toBe(false);
    expect(assinaturaConfere(corpo, assinatura, null)).toBe(false);
  });

  it("mensagem do Instagram com texto e áudio vira entrada da conta certa", () => {
    const lotes = traduzirWebhookDaMeta({
      object: "instagram",
      entry: [
        {
          id: "IG1",
          time: 1,
          messaging: [
            { sender: { id: "U9" }, recipient: { id: "IG1" }, timestamp: 1764000000000, message: { mid: "m1", text: "Oi" } },
            {
              sender: { id: "U9" },
              recipient: { id: "IG1" },
              timestamp: 1764000001000,
              message: { mid: "m2", attachments: [{ type: "audio", payload: { url: "https://cdn.fbsbx.com/a.mp4" } }] },
            },
          ],
        },
      ],
    });
    expect(lotes).toHaveLength(1);
    expect(lotes[0]!.contaId).toBe("IG1");
    const [texto, audio] = lotes[0]!.eventos.map((e) => e.mensagem);
    expect(texto).toMatchObject({
      platform: "instagram",
      direction: "inbound",
      kind: "message",
      participantId: "U9",
      conversationId: "U9",
      externalId: "social:IG1:m1",
      text: "Oi",
    });
    expect(audio!.attachments).toEqual([{ type: "audio", url: "https://cdn.fbsbx.com/a.mp4" }]);
  });

  it("eco do próprio envio vira saída para o contato; leitura vira desfecho", () => {
    const [lote] = traduzirWebhookDaMeta({
      object: "instagram",
      entry: [
        {
          id: "IG1",
          messaging: [
            { sender: { id: "IG1" }, recipient: { id: "U9" }, timestamp: 1, message: { mid: "m3", text: "Olá!", is_echo: true } },
            { sender: { id: "U9" }, recipient: { id: "IG1" }, timestamp: 2, read: { mid: "m3" } },
          ],
        },
      ],
    });
    const [eco, lida] = lote!.eventos.map((e) => e.mensagem);
    expect(eco).toMatchObject({ direction: "outbound", status: "sent", participantId: "U9", externalId: "social:IG1:m3" });
    expect(lida).toMatchObject({ kind: "status", status: "read", externalId: "social:IG1:m3" });
  });

  it("Messenger é a rede facebook; objeto desconhecido é ignorado", () => {
    const [lote] = traduzirWebhookDaMeta({
      object: "page",
      entry: [{ id: "P1", messaging: [{ sender: { id: "U1" }, recipient: { id: "P1" }, timestamp: 1, message: { mid: "x", text: "a" } }] }],
    });
    expect(lote!.rede).toBe("facebook");
    expect(traduzirWebhookDaMeta({ object: "whatsapp_business_account", entry: [] })).toEqual([]);
  });
});

describe("envio e pedidos assinados", () => {
  it("texto e anexo no formato da Plataforma do Messenger", () => {
    expect(corpoDoEnvio({ kind: "text", body: "Oi" }, "U9")).toEqual({
      recipient: { id: "U9" },
      messaging_type: "RESPONSE",
      message: { text: "Oi" },
    });
    expect(
      corpoDoEnvio({ kind: "image", media: { url: "https://x/y.png" } as never }, "U9"),
    ).toMatchObject({ message: { attachment: { type: "image", payload: { url: "https://x/y.png" } } } });
    expect(() => corpoDoEnvio({ kind: "text", body: "  " }, "U9")).toThrow();
  });

  it("signed_request só vale com a assinatura do App Secret", () => {
    const carga = Buffer.from(JSON.stringify({ user_id: "42" })).toString("base64url");
    const assinatura = createHmac("sha256", SEGREDO).update(carga).digest("base64url");
    expect(lerSignedRequest(`${assinatura}.${carga}`, SEGREDO)).toEqual({ user_id: "42" });
    expect(lerSignedRequest(`${assinatura}.${carga}`, "outro")).toBeNull();
  });

  it("as rotas que a Meta chama são públicas; conectar e contas não", () => {
    for (const r of ["retorno", "webhook", "desautorizou", "exclusao-de-dados"]) {
      expect(isPublicPath(`/api/v1/meta-social/${r}`)).toBe(true);
    }
    expect(isPublicPath("/api/v1/meta-social/conectar")).toBe(false);
    expect(isPublicPath("/api/v1/meta-social/contas")).toBe(false);
  });
});
