/**
 * A porta NEUTRA das redes sociais diretas (Instagram e Messenger pela Meta).
 *
 * As rotas do app importam daqui — nunca de `./meta-social/` — para que o nome
 * do provedor e das colunas dele fique dentro de `lib/channels/` (doutrina de
 * `pnpm lint:channels`).
 */
export {
  CAMINHO_DA_VOLTA as CAMINHO_DA_VOLTA_DIRETA,
  ErroDaRedeDireta,
  concluirConexaoDireta,
  desconectarContaDireta,
  iniciarConexaoDireta,
  listarContasDiretas,
  receberWebhookDireto,
  redesDiretasDisponiveis,
} from "./meta-social/connect";
export { REDES_DIRETAS, type RedeDireta } from "./meta-social/login";
export { HEADER_ASSINATURA_META, assinaturaConfere } from "./meta-social/webhook";
export { appDaMeta as appDaInstalacaoNaMeta } from "./meta/app";
