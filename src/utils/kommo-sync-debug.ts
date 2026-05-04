/**
 * Rastreio da sincronização Kommo → CHATS.
 * - Em dev: sempre activo.
 * - Em produção: VITE_KOMMO_SYNC_DEBUG=true no build, ou no console:
 *   localStorage.setItem('coachpro_kommo_debug', '1'); location.reload();
 */
export const isKommoSyncDebug = (): boolean => {
  if (import.meta.env.DEV) return true;
  if (import.meta.env.VITE_KOMMO_SYNC_DEBUG === "true") return true;
  if (
    typeof window !== "undefined" &&
    window.localStorage?.getItem("coachpro_kommo_debug") === "1"
  ) {
    return true;
  }
  return false;
};

const shortId = (id: string | undefined, keep = 8): string => {
  if (!id) return "—";
  if (id.length <= keep) return id;
  return `${id.slice(0, keep)}…`;
};

export const kommoSyncLog = (
  step: string,
  data?: Record<string, unknown>,
): void => {
  if (!isKommoSyncDebug()) return;
  if (data && Object.keys(data).length > 0) {
    console.info(`[CoachPro:Kommo] ${step}`, data);
  } else {
    console.info(`[CoachPro:Kommo] ${step}`);
  }
};

export const kommoSyncLogUser = (userId: string | undefined, label: string) => {
  if (!isKommoSyncDebug()) return;
  kommoSyncLog(label, { user: shortId(userId, 8) });
};
