"use client";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/api/client";
import { useT } from "@/hooks/i18n/useT";

/** QR Code do WhatsApp hospedado, mostrado aqui; consulta a cada 3 s até parear. */
const ROTA = "/api/v1/channels/hospedado/pareamento";

interface Estado {
  conectado: boolean;
  telefone: string | null;
  qr: string | null;
  codigo: string | null;
}

export function PareamentoQr({ conexaoId, onConectado }: { conexaoId: string; onConectado: () => void }) {
  const t = useT();
  const [estado, setEstado] = useState<Estado | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [renovando, setRenovando] = useState(false);

  useEffect(() => {
    let vivo = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const consultar = async () => {
      try {
        const r = await apiClient.get<{ data: Estado }>(`${ROTA}?id=${encodeURIComponent(conexaoId)}`);
        if (!vivo) return;
        setEstado(r.data);
        setErro(null);
        if (r.data.conectado) {
          toast.success(t("WhatsApp conectado."));
          onConectado();
          return;
        }
      } catch (e) {
        if (vivo) setErro(e instanceof Error ? t(e.message) : t("Não foi possível ler o QR Code."));
      }
      if (vivo) timer = setTimeout(consultar, 3000);
    };
    void consultar();
    return () => {
      vivo = false;
      if (timer) clearTimeout(timer);
    };
  }, [conexaoId, onConectado, t]);

  const renovar = async () => {
    setRenovando(true);
    try {
      const r = await apiClient.post<{ data: Estado }>(ROTA, { id: conexaoId });
      setEstado(r.data);
    } catch (e) {
      toast.error(e instanceof Error ? t(e.message) : t("Não foi possível gerar outro QR Code."));
    } finally {
      setRenovando(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-3 rounded-md border border-border bg-background p-4 text-center">
      <p className="text-sm font-medium">{t("Leia o QR Code com o WhatsApp do celular")}</p>
      <p className="text-xs text-muted-foreground">
        {t("No celular: WhatsApp → Configurações → Aparelhos conectados → Conectar um aparelho.")}
      </p>
      {estado?.qr ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={estado.qr} alt={t("QR Code do WhatsApp")} className="h-64 w-64 rounded bg-white p-2" />
      ) : (
        <div className="flex h-64 w-64 items-center justify-center rounded bg-muted text-xs text-muted-foreground">
          {erro ?? t("Gerando QR Code…")}
        </div>
      )}
      {estado?.codigo && (
        <p className="text-xs text-muted-foreground">
          {t("Ou use o código de pareamento:")} <span className="font-mono font-semibold">{estado.codigo}</span>
        </p>
      )}
      <Button variant="outline" size="sm" onClick={renovar} disabled={renovando}>
        {renovando ? t("Gerando…") : t("Gerar outro QR Code")}
      </Button>
    </div>
  );
}
