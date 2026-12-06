/**
 * As credenciais de envio de uma conexão direta (Instagram/Messenger).
 *
 * Arquivo à parte de `./connect.ts` de propósito: o adapter importa isto, e
 * `connect.ts` importa a ingestão — juntos, fechariam um ciclo de módulos.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

import { decryptWebhookSecret } from "@/lib/webhooks/secrets";

import { CHANNEL_PROVIDER_META_SOCIAL } from "../capabilities";

/** As credenciais de envio da conexão (Página + token decifrado), ou `null`. */
export async function credenciaisDaContaDireta(
  admin: SupabaseClient,
  lookup: { organizationId: string; contaId: string },
): Promise<{ paginaId: string; token: string; rede: string | null } | null> {
  const { data, error } = await admin
    .from("channel_sessions")
    .select("meta_social_page_id, meta_social_token_encrypted, metadata")
    .eq("organization_id", lookup.organizationId)
    .eq("provider", CHANNEL_PROVIDER_META_SOCIAL)
    .eq("meta_social_account_id", lookup.contaId)
    .is("archived_at", null)
    .maybeSingle();
  if (error) throw new Error(`meta_social_creds_lookup_failed: ${error.message ?? ""}`.trim());
  const linha = data as { meta_social_page_id?: string | null; meta_social_token_encrypted?: unknown; metadata?: unknown } | null;
  if (!linha?.meta_social_page_id || !linha.meta_social_token_encrypted) return null;
  const token = await decryptWebhookSecret(admin, linha.meta_social_token_encrypted as string);
  if (!token) return null;
  const rede = (linha.metadata as Record<string, unknown> | null)?.social_platform;
  return { paginaId: linha.meta_social_page_id, token, rede: typeof rede === "string" ? rede : null };
}

