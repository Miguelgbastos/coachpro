import type { ChatSession } from "@/types";

/** ID numérico do lead Kommo a partir de contact_jid, session id ou nome. */
export const extractKommoLeadId = (
  session: Pick<ChatSession, "id" | "contactJid" | "contactName">,
): string | null => {
  const fromJid = /^kommo:(\d+)$/i.exec(String(session.contactJid || ""));
  if (fromJid) return fromJid[1];

  const fromCanonical = /^kommo-kommo:(\d+)$/i.exec(String(session.id || ""));
  if (fromCanonical) return fromCanonical[1];

  const fromLegacy = /^kommo-(\d+)$/i.exec(String(session.id || ""));
  if (fromLegacy) return fromLegacy[1];

  const fromName = /#(\d{5,})/.exec(String(session.contactName || ""));
  if (fromName) return fromName[1];

  const fromLeadLabel = /^lead\s*#?\s*(\d{5,})$/i.exec(
    String(session.contactName || "").trim(),
  );
  if (fromLeadLabel) return fromLeadLabel[1];

  return null;
};

export const sessionMatchesLeadSearch = (
  session: Pick<
    ChatSession,
    "id" | "contactJid" | "contactName" | "lastMessage"
  >,
  term: string,
): boolean => {
  const normalized = term.trim().toLowerCase();
  if (!normalized) return true;

  if (session.contactName.toLowerCase().includes(normalized)) return true;
  if (session.lastMessage.toLowerCase().includes(normalized)) return true;
  if (session.id.toLowerCase().includes(normalized)) return true;

  const leadId = extractKommoLeadId(session);
  if (leadId) {
    if (/^\d+$/.test(normalized)) {
      if (leadId === normalized) return true;
      if (leadId.includes(normalized)) return true;
    }
    if (`kommo:${leadId}`.includes(normalized)) return true;
  }

  return false;
};

/** Últimos dígitos para avatar (preferência: lead id Kommo). */
export const kommoLeadAvatarLabel = (
  session: Pick<ChatSession, "id" | "contactJid" | "contactName">,
): string => {
  const leadId = extractKommoLeadId(session);
  if (leadId) {
    if (leadId.length <= 3) return leadId;
    return leadId.slice(-2);
  }
  const name = String(session.contactName || "").trim();
  return name.charAt(0).toUpperCase() || "?";
};
