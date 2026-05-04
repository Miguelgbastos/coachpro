/**
 * Estado «Kommo activo» para UI e critérios — deve coincidir com
 * `POST /api/kommo/sync-leads` (só sincroniza se `webhooks_kommo.status === 'active'`).
 */
export const isKommoWebhookStatusActive = (
  status: string | null | undefined,
): boolean => String(status ?? "").trim().toLowerCase() === "active";

export const isKommoWebhookRowActive = (
  row: { status?: string | null; webhook_url?: string | null } | null | undefined,
): boolean =>
  Boolean(row?.webhook_url?.trim()) && isKommoWebhookStatusActive(row?.status);
