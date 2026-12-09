"use client";
/**
 * Instagram e Messenger com UM CLIQUE — o login da Meta pelo app da instalação.
 *
 * O cliente escolhe a rede, dá um nome ao canal e vai para o login da Meta. A
 * volta chega em Conexões (`?aba=sociais&rede=…`) e esta tela diz o desfecho.
 * Nenhuma chave passa por aqui: o app e o segredo são da instalação.
 */
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiClient } from "@/lib/api/client";
import { InstagramLogo, MessengerLogo } from "@/lib/ui/icons";
import { useT } from "@/hooks/i18n/useT";

type Rede = "instagram" | "facebook";
interface Conta {
  id: string;
  nome: string;
  status: string;
  rede: string | null;
  usuario: string | null;
  /** Agente publicado que responde esta conta, se houver. */
  agente: { id: string; nome: string } | null;
}
interface AgenteDaLista {
  id: string;
  nome: string;
}
const NOVO_AGENTE = "__novo__";

export function RedesDiretasClient() {
  const t = useT();
  const params = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const [aberta, setAberta] = useState<Rede | null>(null);
  const [nome, setNome] = useState("");
  const [indo, setIndo] = useState(false);
  const [removendo, setRemovendo] = useState<string | null>(null);

  const { data } = useQuery({
    queryKey: ["redes-diretas"],
    queryFn: () => apiClient.get<{ data: { contas: Conta[]; redes: Rede[]; agentes?: AgenteDaLista[] } }>("/api/v1/meta-social/contas"),
  });
  const agentes = data?.data.agentes ?? [];
  /** Escolher o agente leva à tela "Configurar" dele com o canal já marcado: lá a pessoa confere e publica. */
  const escolherAgente = (contaId: string, agenteId: string) => {
    if (!agenteId) return;
    const canal = encodeURIComponent(contaId);
    router.push(
      agenteId === NOVO_AGENTE ? `/app/ai/agents/basico?canal=${canal}` : `/app/ai/agents/${encodeURIComponent(agenteId)}/simples?canal=${canal}`,
    );
  };
  const contas = data?.data.contas ?? [];
  const redes = data?.data.redes ?? [];

  useEffect(() => {
    const r = params.get("rede");
    if (!r) return;
    if (r === "ok") toast.success(t("Conta conectada. As mensagens passam a chegar no Inbox."));
    else if (r === "cancelado") toast.info(t("Conexão cancelada."));
    else if (r === "erro_outra_empresa") toast.error(t("Esta conta já está conectada em outra empresa."));
    else if (r === "erro_sem_instagram")
      toast.error(t("Nenhuma conta profissional do Instagram foi autorizada. Confira se a conta é Profissional e está vinculada a uma Página."));
    else if (r === "erro_sem_pagina") toast.error(t("Nenhuma Página foi autorizada no login."));
    else toast.error(t("A conexão não foi concluída. Tente novamente."));
  }, [params, t]);

  const cartoes: Array<{ id: Rede; titulo: string; ajuda: string; Icone: typeof InstagramLogo }> = [
    { id: "instagram", titulo: "Instagram", ajuda: t("Responda o Direct da conta profissional com o agente de IA."), Icone: InstagramLogo },
    { id: "facebook", titulo: "Messenger", ajuda: t("Responda as mensagens da sua Página do Facebook."), Icone: MessengerLogo },
  ];

  async function conectar() {
    if (!aberta) return;
    setIndo(true);
    try {
      const r = await apiClient.post<{ data: { url: string } }>("/api/v1/meta-social/conectar", { rede: aberta, nome });
      window.location.assign(r.data.url);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("A conexão não foi concluída. Tente novamente."));
      setIndo(false);
    }
  }

  async function desconectar(id: string) {
    setRemovendo(id);
    try {
      await apiClient.delete(`/api/v1/meta-social/contas?id=${encodeURIComponent(id)}`);
      toast.success(t("Conta desconectada."));
      await qc.invalidateQueries({ queryKey: ["redes-diretas"] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Não foi possível desconectar."));
    } finally {
      setRemovendo(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {cartoes.map(({ id, titulo, ajuda, Icone }) => {
          const disponivel = redes.includes(id);
          return (
            <Card key={id} className="flex flex-col gap-3 p-4">
              <div className="flex items-center gap-2">
                <Icone size={22} aria-hidden />
                <span className="font-medium">{titulo}</span>
              </div>
              <p className="text-sm text-muted-foreground">{ajuda}</p>
              <Button
                disabled={!disponivel}
                onClick={() => {
                  setNome("");
                  setAberta(id);
                }}
              >
                {disponivel ? t("Conectar") : t("Aguardando configuração da plataforma")}
              </Button>
            </Card>
          );
        })}
      </div>

      {contas.length > 0 && (
        <Card className="divide-y">
          {contas.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
              <div className="flex items-center gap-2">
                {c.rede === "instagram" ? <InstagramLogo size={18} aria-hidden /> : <MessengerLogo size={18} aria-hidden />}
                <span className="font-medium">{c.nome}</span>
                {c.usuario && <span className="text-muted-foreground">@{c.usuario}</span>}
                <Badge variant={c.status === "WORKING" ? "default" : "destructive"}>
                  {c.status === "WORKING" ? t("Conectado") : t("Precisa de atenção")}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-muted-foreground" data-testid="agente-da-conta">
                  {c.agente ? `${t("Agente:")} ${c.agente.nome}` : t("Nenhum agente respondendo")}
                </span>
                <select
                  aria-label={t("Escolher o agente que responde esta conta")}
                  className="h-8 rounded-md border border-input bg-background px-2 text-xs"
                  value=""
                  onChange={(e) => escolherAgente(c.id, e.target.value)}
                >
                  <option value="">{c.agente ? t("Trocar agente…") : t("Escolher agente…")}</option>
                  {agentes
                    .filter((a) => a.id !== c.agente?.id)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.nome}
                      </option>
                    ))}
                  <option value={NOVO_AGENTE}>{t("+ Criar agente novo")}</option>
                </select>
                <Button variant="outline" size="sm" disabled={removendo === c.id} onClick={() => void desconectar(c.id)}>
                  {t("Desconectar")}
                </Button>
              </div>
            </div>
          ))}
        </Card>
      )}

      <Dialog open={aberta !== null} onOpenChange={(v) => !v && setAberta(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{aberta === "instagram" ? t("Criar canal Instagram") : t("Criar canal Messenger")}</DialogTitle>
            <DialogDescription>{t("Você vai entrar na Meta e escolher a conta que o agente vai atender.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="nome-do-canal-direto">{t("Nome do canal")}</Label>
            <Input
              id="nome-do-canal-direto"
              maxLength={60}
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder={t("Escolha um nome para o canal")}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAberta(null)} disabled={indo}>
              {t("Cancelar")}
            </Button>
            <Button onClick={() => void conectar()} disabled={indo}>
              {indo ? t("Abrindo a Meta…") : t("Criar canal e conectar")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
