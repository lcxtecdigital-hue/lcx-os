"use client";
/**
 * A agenda da Clinicorp na tela Agenda (módulo opcional `clinicorp`).
 *
 * Só aparece com o módulo ligado. Sem conexão: um botão que leva à tela da
 * integração. Conectada: diz onde os agendamentos acontecem — o agente marca
 * direto na agenda da Clinicorp, e é lá que a clínica vê as consultas.
 */
import Link from "next/link";

import { Button } from "@/components/ui/button";
import { useT } from "@/hooks/i18n/useT";
import { CalendarBlank } from "@/lib/ui/icons";

export function CartaoDaClinicorp({ conectada }: { conectada: boolean }) {
  const t = useT();
  return (
    <div data-testid="cartao-clinicorp" className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface p-3">
      <CalendarBlank size={16} weight="bold" className="shrink-0 text-text-muted" aria-hidden />
      <p className="min-w-0 flex-1 text-sm">
        {conectada ? (
          <>
            <span className="font-medium">{t("Agenda Clinicorp conectada")}</span>{" "}
            <span className="text-text-muted">
              {t("— o agente de IA consulta os horários livres e marca as consultas direto na Clinicorp.")}
            </span>
          </>
        ) : (
          <span className="text-text-muted">
            {t("Conecte a agenda da Clinicorp para o agente de IA marcar consultas direto na agenda da clínica.")}
          </span>
        )}
      </p>
      <Button variant="outline" size="sm" asChild>
        <Link href="/app/integrations/clinicorp" data-testid={conectada ? "configurar-clinicorp" : "conectar-clinicorp"}>
          {conectada ? t("Configurar") : t("Conectar Agenda Clinicorp")}
        </Link>
      </Button>
    </div>
  );
}
