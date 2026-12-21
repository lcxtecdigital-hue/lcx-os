/**
 * Clinicorp — conexão da organização e as operações que o agente e a tela usam.
 *
 * A credencial mora em `clinicorp_connections` (sem grant de sessão): só este
 * arquivo lê e grava, com o cliente de serviço e SEMPRE filtrando pela
 * organização que veio de fonte confiável (sessão ou contexto do turno).
 */
import { createAdminClient } from "@/lib/supabase/admin";
import { logger } from "@/lib/logger";
import { decryptWebhookSecret, encryptWebhookSecret } from "@/lib/webhooks/secrets";

import {
  agoraNoFuso,
  dataCompacta,
  filtrarPelaRegra,
  lerAgendamentos,
  lerConfig,
  vagasDoExpediente,
  itensDaAgenda,
  minutosFlex,
  ocupadosDoProfissional,
  semOcupados,
  pacienteDaResposta,
  somarDias,
  somarMinutos,
  telefoneParaClinicorp,
  type ConfigClinicorp,
  type DiaLivre,
} from "./agenda";
import { ErroClinicorp, pedirAClinicorp, type CredenciaisClinicorp } from "./transport";

export const FUSO_DA_CLINICA_PADRAO = "America/Sao_Paulo";

export interface ConexaoClinicorp {
  creds: CredenciaisClinicorp;
  subscriberId: string;
  config: ConfigClinicorp;
}

/** Estado para a tela — nunca devolve o token. */
export interface EstadoDaConexao {
  conectada: boolean;
  usuario: string | null;
  status: string | null;
  ultimoErro: string | null;
  config: ConfigClinicorp;
}

export async function estadoDaConexao(organizationId: string): Promise<EstadoDaConexao> {
  const { data } = await createAdminClient()
    .from("clinicorp_connections")
    .select("api_user, status, last_error, config")
    .eq("organization_id", organizationId)
    .maybeSingle();
  const l = data as { api_user?: string; status?: string; last_error?: string | null; config?: unknown } | null;
  return {
    conectada: !!l,
    usuario: l?.api_user ?? null,
    status: l?.status ?? null,
    ultimoErro: l?.last_error ?? null,
    config: lerConfig(l?.config),
  };
}

export async function carregarConexao(organizationId: string): Promise<ConexaoClinicorp | null> {
  const admin = createAdminClient();
  const { data } = await admin
    .from("clinicorp_connections")
    .select("api_user, api_token_encrypted, subscriber_id, config")
    .eq("organization_id", organizationId)
    .maybeSingle();
  const l = data as { api_user?: string; api_token_encrypted?: unknown; subscriber_id?: string | null; config?: unknown } | null;
  if (!l?.api_user || !l.api_token_encrypted || !l.subscriber_id) return null;
  const token = await decryptWebhookSecret(admin, l.api_token_encrypted as string);
  if (!token) return null;
  return { creds: { usuario: l.api_user, token }, subscriberId: l.subscriber_id, config: lerConfig(l.config) };
}

export interface DescobertaDaConta {
  subscriberId: string;
  clinicas: Array<{ id: number; nome: string }>;
  profissionais: Array<{ id: number; nome: string }>;
}

/**
 * O id do assinante dentro da resposta de `group/list_subscribers`, aceitando as
 * formas que a API devolve na prática: objeto, lista, embrulhado em `data`, e a
 * chave com ou sem o erro de grafia da documentação (`SubscriberBussinessUID`).
 */
export function assinanteDaResposta(resposta: unknown): string | null {
  const achados: string[] = [];
  const visitar = (v: unknown, nivel: number) => {
    if (nivel > 4 || v === null || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const item of v) visitar(item, nivel + 1);
      return;
    }
    for (const [chave, valor] of Object.entries(v as Record<string, unknown>)) {
      if (/^subscriber.*(uid|id)$/i.test(chave) && (typeof valor === "string" || typeof valor === "number")) {
        const texto = String(valor).trim();
        if (texto) achados.push(texto);
      } else {
        visitar(valor, nivel + 1);
      }
    }
  };
  if (typeof resposta === "string" && resposta.trim()) return resposta.trim();
  visitar(resposta, 0);
  return achados[0] ?? null;
}

/** Só a FORMA da resposta (tipos e chaves), nunca os valores — para o log de diagnóstico. */
function formatoDaResposta(v: unknown): string {
  if (Array.isArray(v)) return `lista(${v.length})[${v[0] && typeof v[0] === "object" ? Object.keys(v[0]).join(",") : typeof v[0]}]`;
  if (v && typeof v === "object") return `objeto{${Object.keys(v).join(",")}}`;
  return typeof v;
}

/** Testa a credencial e descobre assinante, clínicas e profissionais. */
export async function descobrirConta(creds: CredenciaisClinicorp): Promise<DescobertaDaConta> {
  const assinantes = await pedirAClinicorp<unknown>(creds, "GET", "group/list_subscribers");
  // Sem o campo na resposta, o id do assinante costuma ser o próprio "Usuário API"
  // (o ID de acesso ao sistema). A lista de clínicas abaixo confirma se ele vale.
  const subscriberId = assinanteDaResposta(assinantes) ?? creds.usuario.trim();
  if (!subscriberId) throw new ErroClinicorp(200, "sem_assinante");

  const [clinicasBruto, profBruto] = await Promise.all([
    pedirAClinicorp<unknown>(creds, "GET", "business/list", { consulta: { subscriber_id: subscriberId } }).catch((e: unknown) => {
      // Assinante errado volta erro da API, não "credencial recusada": é o mesmo desfecho.
      if (e instanceof ErroClinicorp && e.codigo === "credencial_recusada") throw e;
      logger.warn("clinicorp: business/list recusou o assinante", { formato: formatoDaResposta(assinantes) });
      throw new ErroClinicorp(200, "sem_assinante");
    }),
    pedirAClinicorp<unknown>(creds, "GET", "professional/list_all_professionals"),
  ]);
  const listaDeClinicas = Array.isArray(clinicasBruto)
    ? clinicasBruto
    : Array.isArray((clinicasBruto as { data?: unknown } | null)?.data)
      ? ((clinicasBruto as { data: unknown[] }).data)
      : [];
  const clinicas = listaDeClinicas
    .map((c) => c as Record<string, unknown>)
    .filter((c) => Number.isInteger(Number(c?.id)))
    .map((c) => ({ id: Number(c.id), nome: String(c.Name ?? c.BusinessName ?? `Clínica ${c.id}`) }));
  const listaDeProf = Array.isArray(profBruto)
    ? profBruto
    : Array.isArray((profBruto as { data?: unknown } | null)?.data)
      ? ((profBruto as { data: unknown[] }).data)
      : [];
  const profissionais = listaDeProf
    .map((p) => p as Record<string, unknown>)
    .filter((p) => Number.isInteger(Number(p?.id)) && Number(p.id) > 0)
    .map((p) => ({ id: Number(p.id), nome: String(p.name ?? p.Name ?? `Profissional ${p.id}`) }));
  if (clinicas.length === 0) {
    logger.warn("clinicorp: nenhuma clínica para o assinante", { formato: formatoDaResposta(assinantes) });
    throw new ErroClinicorp(200, "sem_assinante");
  }
  return { subscriberId, clinicas, profissionais };
}

export async function salvarConexao(input: {
  organizationId: string;
  userId: string;
  usuario: string;
  token: string;
}): Promise<DescobertaDaConta> {
  const creds = { usuario: input.usuario.trim(), token: input.token.trim() };
  const conta = await descobrirConta(creds);
  const admin = createAdminClient();
  const cifrado = await encryptWebhookSecret(admin, creds.token);
  if (!cifrado) throw new ErroClinicorp(0, "cifra_indisponivel");
  const atual = await estadoDaConexao(input.organizationId);
  // Uma clínica só: já vem escolhida. Com várias, a tela pede a escolha.
  const config: ConfigClinicorp = {
    ...atual.config,
    ...(conta.clinicas.length === 1 && !atual.config.clinica_id
      ? { clinica_id: conta.clinicas[0]!.id, clinica_nome: conta.clinicas[0]!.nome }
      : {}),
  };
  const { error } = await admin.from("clinicorp_connections").upsert(
    {
      organization_id: input.organizationId,
      api_user: creds.usuario,
      api_token_encrypted: cifrado,
      subscriber_id: conta.subscriberId,
      config,
      status: "connected",
      last_error: null,
      updated_at: new Date().toISOString(),
      updated_by: input.userId,
    },
    { onConflict: "organization_id" },
  );
  if (error) throw new ErroClinicorp(0, "gravacao_falhou");
  return conta;
}

export async function salvarConfig(organizationId: string, userId: string, config: ConfigClinicorp): Promise<boolean> {
  const { error, count } = await createAdminClient()
    .from("clinicorp_connections")
    .update({ config, updated_at: new Date().toISOString(), updated_by: userId }, { count: "exact" })
    .eq("organization_id", organizationId);
  return !error && (count ?? 0) > 0;
}

export async function removerConexao(organizationId: string): Promise<void> {
  await createAdminClient().from("clinicorp_connections").delete().eq("organization_id", organizationId);
}

// ─── Operações do agente ────────────────────────────────────────────────────

export async function horariosLivres(
  conexao: ConexaoClinicorp,
  filtro: { de?: string; ate?: string; profissionalId?: number },
  agora: Date = new Date(),
): Promise<Array<{ profissional: { id: number; nome: string }; dias: DiaLivre[] }>> {
  const { config } = conexao;
  if (!config.clinica_id) throw new ErroClinicorp(0, "sem_clinica");
  const local = agoraNoFuso(FUSO_DA_CLINICA_PADRAO, agora);
  const ultimoDia = somarDias(local.data, config.dias_a_frente);
  const de = filtro.de && filtro.de > local.data ? filtro.de : local.data;
  const ate = filtro.ate && filtro.ate < ultimoDia ? filtro.ate : ultimoDia;
  if (de > ate) return [];
  const profissionais = config.profissionais.filter((p) => !filtro.profissionalId || p.id === filtro.profissionalId);
  // A agenda REAL do período: a disponibilidade da Clinicorp pode devolver horário
  // que já tem paciente (encaixe/cadeira). Tudo que está marcado sai da oferta.
  // Se esta leitura falhar, nada é oferecido (melhor "a equipe confirma" que horário tomado).
  const agendaDoPeriodo = await pedirAClinicorp<unknown>(conexao.creds, "GET", "appointment/list", {
    consulta: {
      from: de,
      to: ate,
      subscriber_id: conexao.subscriberId,
      businessId: config.clinica_id,
      includeAssigns: "true",
    },
  });
  let itensAtivos = itensDaAgenda(agendaDoPeriodo);
  // Período pedido SEM nenhum item (ex.: só o dia 23, que está vazio): pode ser
  // agenda livre de verdade ou leitura que não pegou nada. A prova é ler uma
  // janela larga: se a agenda da clínica tem itens nela, a leitura funciona e o
  // período pedido está mesmo livre.
  if (itensAtivos !== null && itensAtivos.length === 0) {
    const prova = await pedirAClinicorp<unknown>(conexao.creds, "GET", "appointment/list", {
      consulta: {
        from: somarDias(de, -30),
        to: somarDias(de, 30),
        subscriber_id: conexao.subscriberId,
        businessId: config.clinica_id,
        includeAssigns: "true",
      },
    }).catch(() => null);
    const itensDaProva = itensDaAgenda(prova);
    if (itensDaProva !== null && itensDaProva.length > 0) itensAtivos = [];
    else itensAtivos = null;
  }
  // Agenda ilegível OU vazia no período inteiro: não há como garantir que a leitura
  // pegou as consultas (uma clínica em funcionamento tem agenda). Nada é oferecido;
  // a tela "Conferir a agenda" mostra a contagem para investigar.
  if (itensAtivos === null) {
    logger.warn("clinicorp: agenda do período ilegível", { formato: formatoDaResposta(agendaDoPeriodo) });
    throw new ErroClinicorp(200, "agenda_ilegivel");
  }
  const idsDaAgenda = new Set(itensAtivos.map((i) => i.dono).filter((d): d is number => d !== null));
  const casaPorProfissional = config.profissionais.some((p) => idsDaAgenda.has(p.id));
  if (itensAtivos.length > 0 && !casaPorProfissional) {
    logger.warn("clinicorp: ids dos profissionais não casam com a agenda — bloqueando por todos", {
      formato: formatoDaResposta(agendaDoPeriodo),
    });
  }
  const resultado = [];
  // As vagas saem do HORÁRIO DE ATENDIMENTO configurado no LCX OS; a agenda real
  // da Clinicorp (acima) tira tudo que já está marcado. Encaixe é só da recepção.
  const expediente = vagasDoExpediente({
    de,
    ate,
    horarios: config.horarios,
    duracaoMin: config.duracao_min,
    apenasHorasCheias: config.apenas_horas_cheias,
  });
  for (const prof of profissionais) {
    const dias = semOcupados(
      filtrarPelaRegra(expediente, {
        hojeData: local.data,
        agoraHora: local.hora,
        antecedenciaHoras: config.antecedencia_horas,
        ultimoDia: ate,
      }),
      ocupadosDoProfissional(itensAtivos, prof.id, casaPorProfissional),
      config.duracao_min,
    );
    resultado.push({ profissional: prof, dias });
  }
  return resultado;
}

export async function acharPaciente(
  conexao: ConexaoClinicorp,
  telefoneE164: string | null,
): Promise<{ id: number; nome: string | null } | null> {
  const telefone = telefoneParaClinicorp(telefoneE164);
  if (!telefone) return null;
  try {
    const r = await pedirAClinicorp<unknown>(conexao.creds, "GET", "patient/get", {
      consulta: { subscriber_id: conexao.subscriberId, Phone: telefone },
    });
    return pacienteDaResposta(r);
  } catch (e) {
    // "Não achado" costuma vir como 400/404 nesta API.
    if (e instanceof ErroClinicorp && e.codigo === "recusado") return null;
    throw e;
  }
}

export async function cadastrarPaciente(
  conexao: ConexaoClinicorp,
  dados: { nome: string; telefoneE164: string; email?: string | null },
): Promise<{ id: number }> {
  const telefone = telefoneParaClinicorp(dados.telefoneE164);
  if (!telefone) throw new ErroClinicorp(0, "sem_telefone");
  const r = await pedirAClinicorp<unknown>(conexao.creds, "POST", "patient/create", {
    corpo: {
      subscriber_id: conexao.subscriberId,
      Name: dados.nome,
      // "Celular com DDD, com ou sem DDI (+55)" — texto, como a documentação pede.
      MobilePhone: dados.telefoneE164,
      ...(dados.email ? { Email: dados.email } : {}),
      IgnoreSameName: "X",
    },
  });
  const p = pacienteDaResposta(r);
  if (p) return { id: p.id };
  // A resposta pode não trazer o id: confirma pela busca do telefone.
  const achado = await acharPaciente(conexao, dados.telefoneE164);
  if (!achado) throw new ErroClinicorp(0, "cadastro_sem_confirmacao");
  return { id: achado.id };
}

export async function agendar(
  conexao: ConexaoClinicorp,
  pedido: { pacienteId: number; nomePaciente: string; telefoneE164: string; data: string; hora: string; profissionalId: number },
  agora: Date = new Date(),
): Promise<{ id: number | null; inicio: string; fim: string }> {
  const { config } = conexao;
  const prof = config.profissionais.find((p) => p.id === pedido.profissionalId);
  if (!prof || !config.clinica_id) throw new ErroClinicorp(0, "profissional_nao_oferecido");
  const fim = somarMinutos(pedido.hora, config.duracao_min);
  if (!fim) throw new ErroClinicorp(0, "horario_invalido");
  // Confere de novo, na hora, se a vaga ainda está livre: entre oferecer e
  // confirmar outra pessoa pode ter marcado.
  const livres = await horariosLivres(conexao, { de: pedido.data, ate: pedido.data, profissionalId: prof.id }, agora);
  const livre = livres.some((l) => l.dias.some((d) => d.data === pedido.data && d.horarios.includes(pedido.hora)));
  if (!livre) throw new ErroClinicorp(0, "horario_ocupado");
  const r = await pedirAClinicorp<unknown>(conexao.creds, "POST", "appointment/create_appointment_by_api", {
    corpo: {
      Patient_PersonId: pedido.pacienteId,
      // O nome NA CONSULTA (não no cadastro do paciente) leva a marca, para a
      // recepção ver na agenda que foi a IA que marcou.
      PatientName: `${pedido.nomePaciente.replace(/\s*-\s*\(Agendado pela IA\)\s*$/i, "").trim()} - (Agendado pela IA)`,
      MobilePhone: pedido.telefoneE164,
      // Meia-noite de BRASÍLIA em UTC: `T00:00Z` caía no dia ANTERIOR no horário local.
      date: `${pedido.data}T03:00:00.000Z`,
      fromTime: pedido.hora,
      toTime: fim,
      Clinic_BusinessId: config.clinica_id,
      Dentist_PersonId: prof.id,
      ...(config.procedimento ? { Procedures: config.procedimento } : {}),
      ...(config.categoria_id ? { CategoryId: config.categoria_id } : {}),
    },
  });
  const primeiro = Array.isArray(r) ? r[0] : r;
  const id = Number((primeiro as Record<string, unknown> | null)?.id);
  // PROVA na agenda real: só é "marcado" se a consulta aparece lá, no dia e na
  // hora pedidos. Sem a prova o agente não pode dizer que marcou.
  const conferencia = await pedirAClinicorp<unknown>(conexao.creds, "GET", "appointment/list", {
    consulta: { from: pedido.data, to: pedido.data, subscriber_id: conexao.subscriberId, businessId: config.clinica_id },
  }).catch(() => null);
  const inicioMin = minutosFlex(pedido.hora);
  const apareceu = (itensDaAgenda(conferencia) ?? []).some(
    (i) => i.data === pedido.data && i.inicio === inicioMin && (i.dono === null || i.dono === prof.id || !config.profissionais.some((p) => p.id === i.dono)),
  );
  if (!apareceu) {
    logger.warn("clinicorp: agendamento enviado mas não apareceu na agenda", {
      formato: formatoDaResposta(r),
      conferencia: formatoDaResposta(conferencia),
    });
    throw new ErroClinicorp(0, "agendamento_sem_confirmacao");
  }
  return { id: Number.isInteger(id) && id > 0 ? id : null, inicio: pedido.hora, fim };
}

export async function agendamentosDoPaciente(conexao: ConexaoClinicorp, pacienteId: number) {
  const r = await pedirAClinicorp<unknown>(conexao.creds, "GET", "patient/list_appointments", {
    consulta: { PatientId: pacienteId },
  });
  return lerAgendamentos(r);
}

export async function cancelar(conexao: ConexaoClinicorp, agendamentoId: number): Promise<void> {
  await pedirAClinicorp(conexao.creds, "POST", "appointment/cancel_appointment", {
    corpo: { subscriber_id: conexao.subscriberId, id: String(agendamentoId) },
  });
}

export interface ConferenciaDaAgenda {
  de: string;
  ate: string;
  itensLidos: number;
  semProfissional: number;
  idsCasam: boolean;
  formato: string;
  profissionais: Array<{ nome: string; itensNaAgenda: number; dias: Array<{ dia: string; horarios: string[] }> }>;
}

/**
 * Diagnóstico para a TELA: quantos itens a agenda devolveu (só contagens, nunca
 * nome de paciente) e quais horários o agente ofereceria — para conferir lado a
 * lado com a agenda da Clinicorp.
 */
export async function conferirAgenda(conexao: ConexaoClinicorp, agora: Date = new Date()): Promise<ConferenciaDaAgenda> {
  const { config } = conexao;
  if (!config.clinica_id) throw new ErroClinicorp(0, "sem_clinica");
  const local = agoraNoFuso(FUSO_DA_CLINICA_PADRAO, agora);
  const de = local.data;
  const ate = somarDias(local.data, Math.min(config.dias_a_frente, 31));
  const bruto = await pedirAClinicorp<unknown>(conexao.creds, "GET", "appointment/list", {
    consulta: { from: de, to: ate, subscriber_id: conexao.subscriberId, businessId: config.clinica_id, includeAssigns: "true" },
  });
  const itens = itensDaAgenda(bruto) ?? [];
  const ids = new Set(itens.map((i) => i.dono).filter((d): d is number => d !== null));
  const livres = await horariosLivres(conexao, { de, ate }, agora).catch(() => []);
  return {
    de,
    ate,
    itensLidos: itens.length,
    semProfissional: itens.filter((i) => i.dono === null).length,
    idsCasam: config.profissionais.some((p) => ids.has(p.id)),
    formato: formatoDaResposta(bruto),
    profissionais: config.profissionais.map((p) => ({
      nome: p.nome,
      itensNaAgenda: itens.filter((i) => i.dono === p.id).length,
      dias: (livres.find((l) => l.profissional.id === p.id)?.dias ?? []).map((d) => ({
        dia: d.data.split("-").reverse().slice(0, 2).join("/"),
        horarios: d.horarios,
      })),
    })),
  };
}
