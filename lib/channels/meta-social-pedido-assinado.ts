/**
 * `signed_request` da Meta (desautorização e exclusão de dados):
 * `<assinatura base64url>.<carga base64url>`, HMAC-SHA256 da carga com o App Secret.
 * `null` para qualquer coisa que não confira. Nunca lança.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

export function lerSignedRequest(bruto: string, appSecret: string | null): Record<string, unknown> | null {
  if (!appSecret || !bruto || bruto.length > 4096) return null;
  const [assinatura = "", carga = ""] = bruto.split(".");
  if (!assinatura || !carga) return null;
  const esperada = createHmac("sha256", appSecret).update(carga).digest();
  const recebida = Buffer.from(assinatura, "base64url");
  if (recebida.length !== esperada.length || !timingSafeEqual(recebida, esperada)) return null;
  try {
    const json = JSON.parse(Buffer.from(carga, "base64url").toString("utf8"));
    return json && typeof json === "object" ? (json as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
