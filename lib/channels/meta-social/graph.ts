/**
 * Instagram e Messenger pela conexão DIRETA com a Meta — as chamadas à Graph.
 *
 * PURO na montagem (URL, corpo, prova do segredo); a rede só em `pedirAGraph`.
 * O host e a versão vêm do lugar único do canal (`../meta/graph-base.ts`).
 *
 * `appsecret_proof` vai em toda chamada com token: é o HMAC do token com o App
 * Secret, e impede que um token vazado seja usado fora deste servidor quando o
 * app exige a prova (Configurações avançadas do app → "Exigir segredo do app").
 */
import { createHmac } from "node:crypto";

import { graphBaseUrl } from "../meta/graph-base";

const TIMEOUT_MS = 20_000;

export class ErroDaGraph extends Error {
  constructor(
    readonly status: number,
    readonly codigo: number | null,
    message: string,
  ) {
    super(message);
    this.name = "ErroDaGraph";
  }
}

export function provaDoSegredo(token: string, appSecret: string): string {
  return createHmac("sha256", appSecret).update(token).digest("hex");
}

export async function pedirAGraph<T = unknown>(opcoes: {
  metodo: "GET" | "POST" | "DELETE";
  caminho: string;
  token?: string | null;
  appSecret?: string | null;
  consulta?: Record<string, string>;
  corpo?: unknown;
}): Promise<T> {
  const url = new URL(`${graphBaseUrl()}/${opcoes.caminho.replace(/^\/+/, "")}`);
  for (const [k, v] of Object.entries(opcoes.consulta ?? {})) url.searchParams.set(k, v);
  if (opcoes.token) {
    url.searchParams.set("access_token", opcoes.token);
    if (opcoes.appSecret) url.searchParams.set("appsecret_proof", provaDoSegredo(opcoes.token, opcoes.appSecret));
  }
  const res = await fetch(url, {
    method: opcoes.metodo,
    headers: opcoes.corpo !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    redirect: "error",
  });
  const texto = await res.text();
  let json: unknown = null;
  try {
    json = texto ? JSON.parse(texto) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const erro = (json as { error?: { message?: string; code?: number } } | null)?.error;
    throw new ErroDaGraph(res.status, typeof erro?.code === "number" ? erro.code : null, erro?.message ?? `Graph respondeu ${res.status}`);
  }
  return json as T;
}
