/**
 * Clinicorp — o transporte HTTP (API REST v1).
 *
 * Autenticação Basic: usuário = "Usuário API", senha = "Token API" (Clinicorp →
 * Gerenciar assinatura → Acesso externo e integrações → Integração via API).
 * Documentação: https://api.clinicorp.com/api-docs/
 *
 * Nunca devolve o corpo da resposta de erro para fora: ele pode trazer nome,
 * telefone ou CPF de paciente. Quem chama recebe só o status e um código.
 */

export const CLINICORP_BASE_URL = "https://api.clinicorp.com/rest/v1";
const TIMEOUT_MS = 20_000;

export interface CredenciaisClinicorp {
  usuario: string;
  token: string;
}

export class ErroClinicorp extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
  ) {
    super(`clinicorp_${codigo}: ${status}`);
    this.name = "ErroClinicorp";
  }
}

function baseUrl(): string {
  const extra = process.env.CLINICORP_API_BASE_URL?.trim();
  return extra && /^https:\/\/[a-z0-9.-]+(\/[^?#]*)?$/i.test(extra) ? extra.replace(/\/+$/, "") : CLINICORP_BASE_URL;
}

export async function pedirAClinicorp<T = unknown>(
  creds: CredenciaisClinicorp,
  metodo: "GET" | "POST",
  caminho: string,
  opcoes: { consulta?: Record<string, string | number | undefined>; corpo?: unknown } = {},
): Promise<T> {
  const url = new URL(`${baseUrl()}/${caminho.replace(/^\/+/, "")}`);
  for (const [k, v] of Object.entries(opcoes.consulta ?? {})) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }
  const auth = Buffer.from(`${creds.usuario}:${creds.token}`, "utf8").toString("base64");
  let res: Response;
  try {
    res = await fetch(url, {
      method: metodo,
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: "application/json",
        ...(opcoes.corpo !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      redirect: "error",
    });
  } catch {
    throw new ErroClinicorp(0, "indisponivel");
  }
  const texto = await res.text();
  if (!res.ok) {
    throw new ErroClinicorp(
      res.status,
      res.status === 401 || res.status === 403 ? "credencial_recusada" : res.status === 429 ? "limite" : "recusado",
    );
  }
  if (!texto) return null as T;
  try {
    return JSON.parse(texto) as T;
  } catch {
    throw new ErroClinicorp(res.status, "resposta_invalida");
  }
}
