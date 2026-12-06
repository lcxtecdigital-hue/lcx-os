/**
 * O LOGIN UNIFICADO da Meta (Login do Facebook para Empresas) para Instagram e
 * Messenger — a ida, a troca do código e as contas que a pessoa autorizou.
 *
 * ─── O desenho ─────────────────────────────────────────────────────────────
 *
 * O app é DA INSTALAÇÃO (o dono do LCX OS cadastra uma vez). Cada rede tem uma
 * "configuração" no painel da Meta (`config_id`), que diz quais permissões e
 * ativos pedir. O cliente só clica, faz login e escolhe a conta — nunca vê
 * chave nenhuma. É o modelo dos produtos que revendem atendimento por IA.
 *
 * A volta traz um `code` de uso único, trocado NO SERVIDOR com o App Secret por
 * um token. Com ele listamos as Páginas autorizadas (`/me/accounts`), cada uma
 * com o token da Página e a conta profissional do Instagram vinculada. O token
 * da Página é o que fica guardado (cifrado): é com ele que a mensagem sai e que
 * a Página é inscrita no webhook do app.
 */
import { pedirAGraph } from "./graph";

export const REDES_DIRETAS = ["instagram", "facebook"] as const;
export type RedeDireta = (typeof REDES_DIRETAS)[number];

/** Campos do webhook que cada Página assina. `messages` traz também o eco no Instagram. */
export const CAMPOS_DO_WEBHOOK = ["messages", "messaging_postbacks", "messaging_seen"] as const;

export function montarUrlDeLogin(args: {
  appId: string;
  configId: string;
  redirectUri: string;
  estado: string;
  versao: string;
}): string {
  const url = new URL(`https://www.facebook.com/${args.versao}/dialog/oauth`);
  url.searchParams.set("client_id", args.appId);
  url.searchParams.set("config_id", args.configId);
  url.searchParams.set("redirect_uri", args.redirectUri);
  url.searchParams.set("state", args.estado);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("override_default_response_type", "true");
  return url.toString();
}

export async function trocarCodigoPorToken(args: {
  appId: string;
  appSecret: string;
  redirectUri: string;
  code: string;
}): Promise<string> {
  const r = await pedirAGraph<{ access_token?: string }>({
    metodo: "GET",
    caminho: "oauth/access_token",
    consulta: {
      client_id: args.appId,
      client_secret: args.appSecret,
      redirect_uri: args.redirectUri,
      code: args.code,
    },
  });
  if (!r?.access_token) throw new Error("meta_social_sem_token: a Meta não devolveu o token.");
  return r.access_token;
}

export interface ContaAutorizada {
  rede: RedeDireta;
  /** Quem RECEBE: id da Página (Messenger) ou da conta profissional (Instagram). */
  contaId: string;
  paginaId: string;
  tokenDaPagina: string;
  nome: string;
  usuario: string | null;
}

interface PaginaDaGraph {
  id?: string;
  name?: string;
  access_token?: string;
  instagram_business_account?: { id?: string; username?: string; name?: string } | null;
}

/** Lê a resposta de `/me/accounts` — puro, para teste. */
export function contasDaResposta(resposta: unknown, rede: RedeDireta): ContaAutorizada[] {
  const paginas = ((resposta as { data?: PaginaDaGraph[] } | null)?.data ?? []).filter(
    (p): p is Required<Pick<PaginaDaGraph, "id" | "access_token">> & PaginaDaGraph =>
      typeof p?.id === "string" && typeof p.access_token === "string" && p.access_token.length > 0,
  );
  if (rede === "facebook") {
    return paginas.map((p) => ({
      rede,
      contaId: p.id,
      paginaId: p.id,
      tokenDaPagina: p.access_token,
      nome: p.name ?? "Página",
      usuario: null,
    }));
  }
  return paginas
    .filter((p) => typeof p.instagram_business_account?.id === "string")
    .map((p) => ({
      rede,
      contaId: p.instagram_business_account!.id!,
      paginaId: p.id,
      tokenDaPagina: p.access_token,
      nome: p.instagram_business_account!.name || p.instagram_business_account!.username || p.name || "Instagram",
      usuario: p.instagram_business_account!.username ?? null,
    }));
}

/**
 * Lê `/me/assigned_instagram_accounts` — o Instagram no LOGIN UNIFICADO.
 *
 * No login unificado (apps novos da Meta) o Instagram NÃO passa pela Página:
 * o token é do usuário de sistema da empresa do cliente, e as contas que ela
 * compartilhou vêm aqui, sem Página nenhuma. O envio e a inscrição no webhook
 * usam o id da conta do Instagram no caminho, com o MESMO token.
 */
export function contasDoInstagramDaResposta(resposta: unknown, token: string): ContaAutorizada[] {
  const itens = (resposta as { data?: Array<{ id?: unknown; username?: unknown; name?: unknown }> } | null)?.data ?? [];
  return itens
    .filter((c) => typeof c?.id === "string" && c.id.length > 0)
    .map((c) => {
      const usuario = typeof c.username === "string" && c.username ? c.username : null;
      return {
        rede: "instagram" as const,
        contaId: c.id as string,
        paginaId: c.id as string,
        tokenDaPagina: token,
        nome: (typeof c.name === "string" && c.name) || usuario || "Instagram",
        usuario,
      };
    });
}

async function listarTodasAsPaginas(args: { caminho: string; token: string; appSecret: string; fields: string }): Promise<unknown[]> {
  const itens: unknown[] = [];
  let depois: string | null = null;
  // Até 10 páginas de 100: uma empresa não compartilha mais que isso num login.
  for (let i = 0; i < 10; i++) {
    const consulta: Record<string, string> = { fields: args.fields, limit: "100" };
    if (depois) consulta.after = depois;
    const r: { data?: unknown[]; paging?: { cursors?: { after?: string }; next?: string } } | null = await pedirAGraph({
      metodo: "GET",
      caminho: args.caminho,
      token: args.token,
      appSecret: args.appSecret,
      consulta,
    });
    itens.push(...(r?.data ?? []));
    depois = r?.paging?.next ? (r.paging.cursors?.after ?? null) : null;
    if (!depois) break;
  }
  return itens;
}

export async function listarContasAutorizadas(args: {
  token: string;
  appSecret: string;
  rede: RedeDireta;
}): Promise<ContaAutorizada[]> {
  if (args.rede === "instagram") {
    const unificado = await listarTodasAsPaginas({
      caminho: "me/assigned_instagram_accounts",
      token: args.token,
      appSecret: args.appSecret,
      fields: "id,username",
    }).catch(() => [] as unknown[]);
    const contas = contasDoInstagramDaResposta({ data: unificado }, args.token);
    if (contas.length > 0) return contas;
    // Apps antigos (Instagram vinculado a uma Página): o caminho pela Página.
  }
  const paginas = await listarTodasAsPaginas({
    caminho: "me/accounts",
    token: args.token,
    appSecret: args.appSecret,
    fields: "id,name,access_token,instagram_business_account{id,username,name}",
  }).catch(() => [] as unknown[]);
  return contasDaResposta({ data: paginas }, args.rede);
}

/** Inscreve a Página no webhook do app. Sem isto nenhuma mensagem chega. */
export async function inscreverPagina(args: { paginaId: string; tokenDaPagina: string; appSecret: string }): Promise<void> {
  await pedirAGraph({
    metodo: "POST",
    caminho: `${encodeURIComponent(args.paginaId)}/subscribed_apps`,
    token: args.tokenDaPagina,
    appSecret: args.appSecret,
    consulta: { subscribed_fields: CAMPOS_DO_WEBHOOK.join(",") },
  });
}

/** Desfaz a inscrição ao desconectar. Falha aqui não impede desconectar. */
export async function desinscreverPagina(args: { paginaId: string; tokenDaPagina: string; appSecret: string }): Promise<void> {
  await pedirAGraph({
    metodo: "DELETE",
    caminho: `${encodeURIComponent(args.paginaId)}/subscribed_apps`,
    token: args.tokenDaPagina,
    appSecret: args.appSecret,
  });
}
