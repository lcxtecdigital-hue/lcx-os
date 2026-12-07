import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { requireRole } from "@/lib/auth/require-role";
import { roleAtLeast } from "@/lib/auth/types";
import { estadoDaConexao } from "@/lib/clinicorp/service";
import { moduloLigado } from "@/lib/instalacao/modulos";
import { createAdminClient } from "@/lib/supabase/admin";

import { ClinicorpClient } from "./_client";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Clinicorp" };

/** Integração com a agenda da Clinicorp (módulo opcional `clinicorp`). */
export default async function ClinicorpPage() {
  const auth = await requireRole("agent", { resource: "clinicorp" });
  if (!auth.ok) redirect("/app/inbox");
  if (!(await moduloLigado(createAdminClient(), "clinicorp"))) notFound();
  const estado = await estadoDaConexao(auth.org.orgId);
  return (
    <div className="flex h-full flex-col gap-6 p-6">
      <ClinicorpClient inicial={estado} podeConfigurar={roleAtLeast(auth.org.role, "admin")} />
    </div>
  );
}
