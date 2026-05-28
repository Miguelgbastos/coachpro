import React, { useState, useEffect, useRef, useCallback } from "react";
import { QRCodeScanner } from "./components/qr-code-scanner/QRCodeScanner";
import {
  ChatSession,
  AnalysisEntry,
  Message,
  CriteriaConfig,
  HeatmapAnalysis,
  SalesScript,
} from "./types";
import { ChatWindow } from "./components/chat-window/ChatWindow";
import { ConnectionInstance } from "./components/sidebar/types";
import { Dashboard } from "./components/dashboard/Dashboard";
import { LoadingScreen } from "./components/loading";
import { MainLayout } from "./components/layout";
import { whatsappAPI } from "./src/services/whatsapp-api";
import { Login } from "./pages/login";
import { Register } from "./pages/register";
import { ResetPassword } from "./pages/reset-password";
import { NewPassword } from "./pages/new-password";
import { WelcomeScreen } from "./pages/welcome";
import { PaywallScreen } from "./pages/paywall";
import { useAuth } from "./src/hooks/useAuth";
import { useAccountMembership } from "./src/hooks/useAccountMembership";
import { usePlan } from "./src/hooks/usePlan";
import { supabasePersistence } from "./src/services/supabase-persistence";
import { promptService } from "./src/services/prompt-service";
import { CreditsPage } from "./pages/credits/CreditsPage";
import { EmbedDashboardPage } from "./pages/embed-dashboard/EmbedDashboardPage";
import { KommoWidgetBridgePage } from "./pages/kommo-widget-bridge/KommoWidgetBridgePage";
import { SettingsPanel } from "./components/settings/SettingsPanel";
import { KanbanBoard } from "./components/kanban/KanbanBoard";
import {
  createCheckout,
  claimPendingSubscription,
  incrementAnalysisUsage,
} from "./src/services/plan-api";
import { KommoWebhookModal } from "./components/kommo/KommoWebhookModal";
import { publishNotice } from "./src/utils/notice-bus";
import { DashboardCriteriaEditFlow } from "./components/dashboard/DashboardCriteriaEditFlow";
import { WORKSPACE_CRITERIA_FLOW_ID } from "./constants/workspace-criteria";
import { publishAnalysisToKommoNote, publishSaleCompletedToKommoNote } from "./src/services/coachpro-analysis-webhook";
import { fetchKommoLeadNotesAsMessages } from "./src/services/kommo-lead-notes-api";
import { resumeKommoLeadsSyncUntilDone } from "./src/services/kommo-sync-api";
import { fetchConversationStats } from "./src/services/dashboard-api";
import {
  isKommoWebhookRowActive,
  isKommoWebhookStatusActive,
} from "./src/utils/kommo-webhook-status";
import { isKommoSyncDebug, kommoSyncLog } from "./src/utils/kommo-sync-debug";

type AuthPage = "login" | "register" | "reset";

type OnboardingPhase = "idle" | "instance" | "questions" | "criteria";

// Constantes para localStorage
const STORAGE_KEY_SESSIONS_LEGACY = "whatsapp_coach_sessions";
const STORAGE_KEY_CRITERIA = "whatsapp_coach_criteria";

const sessionsStorageKey = (userId: string): string =>
  `whatsapp_coach_sessions_${userId}`;

const getSessionInstanceIdFromSession = (session: ChatSession): string => {
  const dash = session.id.lastIndexOf("-");
  return dash > 0 ? session.id.substring(0, dash) : session.id;
};

const buildAllowedInstanceIds = (
  connectionList: Array<{ id: string }>,
  hasKommo: boolean,
): Set<string> => {
  const ids = new Set(connectionList.map((c) => c.id));
  if (hasKommo) ids.add("kommo");
  return ids;
};

const isSessionInAllowedInstances = (
  session: ChatSession,
  allowedInstanceIds: Set<string>,
): boolean => allowedInstanceIds.has(getSessionInstanceIdFromSession(session));
/** Marca último sync manual (ativar Kommo) para não duplicar lógica de UI. */
const KOMMO_SYNC_STORAGE_KEY = "coachpro_kommo_last_full_sync_ms";

/**
 * Lista Kommo com texto só de placeholder da sync (sem prévia de conversa).
 * Não dispara GET /api/kommo/leads/:id/messages (evita 502 e sobrecarga).
 */
const isKommoMetadataOnlyListPreview = (session: ChatSession): boolean => {
  const lm = (session.lastMessage || "").trim();
  if (!lm) return false;
  return /metadados da api|metadatos de la api|api metadata/i.test(lm);
};

// Limite de conversas para exibir na interface (melhora performance)
// Exibe apenas as N conversas mais recentes
const MAX_DISPLAYED_CONVERSATIONS = 100;
const PERSISTED_CONVERSATIONS_POLL_MS = 90000;
const MAX_PROFILE_PICTURES_PER_SYNC = 60;
const MAX_MESSAGES_IN_MEMORY_PER_SESSION = 120;

const connectionsFromSavedInstances = (
  rows: Array<{
    instance_id: string;
    name?: string;
    status?: string | null;
    phone_number?: string | null;
  }>,
): ConnectionInstance[] =>
  rows.map((r) => ({
    id: r.instance_id,
    name: r.name || r.instance_id,
    status:
      (r.status || "").toLowerCase() === "disconnected"
        ? ("inactive" as const)
        : ("connecting" as const),
    connectedAt: undefined,
    phoneNumber: r.phone_number || undefined,
  }));

const isValidLeadSessionForDisplay = (session: ChatSession): boolean => {
  if (!session.contactJid || !session.id) return false;
  if (session.contactJid.includes("status@") || session.id.includes("status@")) {
    return false;
  }
  if (session.contactJid.includes("@broadcast") || session.id.includes("@broadcast")) {
    return false;
  }
  if (session.contactJid.includes("@g.us") || session.id.includes("@g.us")) {
    return false;
  }
  const dash = session.id.lastIndexOf("-");
  return dash > 0;
};

/**
 * Normaliza um JID para garantir consistência e evitar duplicatas
 * Remove sufixos como :18, converte LIDs para PNs quando possível
 */
const normalizeJid = (jid: string | undefined): string => {
  if (!jid) return "";

  // Remover sufixos como :18 (device ID)
  let normalized = jid.split(":")[0];

  // Se for grupo, retornar como está
  if (normalized.includes("@g.us")) {
    return normalized;
  }

  // Se for LID, tentar manter como está por enquanto (será normalizado pelo backend)
  // O backend já envia o JID normalizado via extractBestIdentifier
  return normalized;
};

// Funções utilitárias para persistência
const loadSessionsFromStorage = (userId: string): ChatSession[] => {
  if (!userId) return [];
  try {
    const stored =
      localStorage.getItem(sessionsStorageKey(userId)) ??
      localStorage.getItem(STORAGE_KEY_SESSIONS_LEGACY);
    console.log(
      "📦 Carregando sessões do localStorage:",
      stored ? "encontrado" : "vazio",
    );
    if (stored) {
      const parsed = JSON.parse(stored);
      // Validar estrutura básica
      if (Array.isArray(parsed)) {
        // FILTRO CRÍTICO: Remover grupos e status imediatamente ao carregar
        const filtered = parsed.filter((session: ChatSession) => {
          // Remover grupos
          const isGroup =
            session.contactJid?.includes("@g.us") ||
            session.id?.includes("@g.us");
          if (isGroup) {
            console.log("🧹 Removendo grupo do localStorage:", session.id);
            return false;
          }

          // Remover status (pode vir em diferentes formatos: status@broadcast, status@lid, status@, etc)
          // Conforme documentação do Baileys, status aparecem como status@broadcast
          const isStatus =
            session.contactJid?.includes("status@") ||
            session.id?.includes("status@") ||
            session.contactJid?.includes("@broadcast") ||
            session.id?.includes("@broadcast") ||
            session.contactJid === "status@broadcast" ||
            session.id === "status@broadcast";
          if (isStatus) {
            console.log("🧹 Removendo status do localStorage:", session.id);
            return false;
          }

          // FILTRO ADICIONAL: Remover sessões que têm apenas mensagens não suportadas
          // Essas geralmente são status ou protocolMessages que já foram salvas
          if (session.messages && session.messages.length > 0) {
            const allUnsupported = session.messages.every(
              (msg) =>
                msg.text === "[Mídia ou mensagem não suportada]" ||
                msg.text?.trim() === "[Mídia ou mensagem não suportada]",
            );
            if (allUnsupported) {
              console.log(
                "🧹 Removendo sessão com apenas mensagens não suportadas (possível status):",
                session.id,
              );
              return false;
            }
          }

          return true;
        });

        // Para sessões Kommo, o dashboard deve ser sempre autoritativo do Supabase
        // (evita inflar heatmaps/análises com cache local antigo).
        const normalizedForKommo = filtered.map((session: ChatSession) => {
          const isKommo =
            session.contactJid?.startsWith("kommo:") ||
            session.id?.startsWith("kommo-");
          if (!isKommo) return session;
          return {
            ...session,
            analysisHistory: [],
            heatmapHistory: [],
          } as ChatSession;
        });

        // Se grupos ou status foram removidos, salvar de volta imediatamente
        if (filtered.length !== parsed.length) {
          localStorage.setItem(
            sessionsStorageKey(userId),
            JSON.stringify(normalizedForKommo),
          );
          const removedCount = parsed.length - filtered.length;
          console.log(
            `🧹 ${removedCount} sessão(ões) inválida(s) removida(s) do localStorage (grupos e status)`,
          );
        }

        console.log(
          `📦 ${normalizedForKommo.length} sessões carregadas do localStorage`,
        );
        return normalizedForKommo;
      }
    }
  } catch (error) {
    console.error("Erro ao carregar sessões do localStorage:", error);
  }
  return [];
};

/** Evita QuotaExceededError com muitos leads Kommo + históricos. */
const MAX_CACHED_SESSIONS = 100;

const trimSessionsForLocalStorage = (
  validSessions: ChatSession[],
): ChatSession[] => {
  const sorted = [...validSessions].sort(
    (a, b) => (b.lastMessageTimestamp || 0) - (a.lastMessageTimestamp || 0),
  );
  const cap = sorted.slice(0, MAX_CACHED_SESSIONS);
  return cap.map((session) => {
    const isKommo =
      session.contactJid?.startsWith("kommo:") ||
      session.id.startsWith("kommo-");
    if (isKommo) {
      return {
        ...session,
        messages: [],
        // Kommo deve usar histórico do Supabase como fonte única para o dashboard.
        analysisHistory: [],
        heatmapHistory: [],
        salesScriptHistory: (session.salesScriptHistory || []).slice(0, 2),
      };
    }
    return {
      ...session,
      messages: session.messages.slice(-100),
    };
  });
};

const saveSessionsToStorage = (sessions: ChatSession[], userId: string) => {
  if (!userId) return;
  try {
    // Filtrar sessões inválidas antes de salvar
    const validSessions = sessions
      .filter((session) => {
        // Remover sessões de status (pode vir em diferentes formatos)
        if (session.contactJid?.includes("status@")) return false;
        if (session.id?.includes("status@")) return false;
        if (session.contactJid?.includes("@broadcast")) return false;
        if (session.id?.includes("@broadcast")) return false;

        // FILTRO ADICIONAL: Remover sessões que têm apenas mensagens não suportadas
        // Essas geralmente são status ou protocolMessages
        if (session.messages && session.messages.length > 0) {
          const allUnsupported = session.messages.every(
            (msg) =>
              msg.text === "[Mídia ou mensagem não suportada]" ||
              msg.text?.trim() === "[Mídia ou mensagem não suportada]",
          );
          if (allUnsupported) {
            return false;
          }
        }

        // FILTRO: Remover conversas de grupo
        if (session.contactJid?.includes("@g.us")) return false;
        if (session.id?.includes("@g.us")) return false;
        if (!session.contactJid || !session.id) return false;
        return true;
      })
      .filter(
        (session, idx, arr) =>
          // Remover duplicatas por ID
          arr.findIndex((s) => s.id === session.id) === idx,
      );

    const sessionsToStore = trimSessionsForLocalStorage(validSessions);
    localStorage.setItem(sessionsStorageKey(userId), JSON.stringify(sessionsToStore));
    console.log(
      `💾 ${sessionsToStore.length} sessões válidas salvas no localStorage (${sessions.length - sessionsToStore.length} filtradas)`,
    );
  } catch (error) {
    console.error("Erro ao salvar sessões no localStorage:", error);
    // Se der erro de quota, tentar salvar com menos mensagens
    try {
      const validSessions = sessions
        .filter((session) => {
          // Remover sessões de status (pode vir em diferentes formatos)
          if (session.contactJid?.includes("status@")) return false;
          if (session.id?.includes("status@")) return false;
          if (session.contactJid?.includes("@broadcast")) return false;
          if (session.id?.includes("@broadcast")) return false;
          // FILTRO: Remover conversas de grupo
          if (session.contactJid?.includes("@g.us")) return false;
          if (session.id?.includes("@g.us")) return false;
          if (!session.contactJid || !session.id) return false;
          return true;
        })
        .filter(
          (session, idx, arr) =>
            arr.findIndex((s) => s.id === session.id) === idx,
        );

      const minimalSessions = trimSessionsForLocalStorage(validSessions).map(
        (session) => ({
          ...session,
          messages: session.messages.slice(-25),
          analysisHistory: (session.analysisHistory || []).slice(0, 2),
          heatmapHistory: (session.heatmapHistory || []).slice(0, 2),
          salesScriptHistory: (session.salesScriptHistory || []).slice(0, 2),
        }),
      );
      localStorage.setItem(
        sessionsStorageKey(userId),
        JSON.stringify(minimalSessions),
      );
    } catch {
      console.error(
        "Não foi possível salvar sessões mesmo com dados reduzidos",
      );
    }
  }
};

const loadCriteriaFromStorage = (): Map<string, CriteriaConfig> => {
  try {
    const stored = localStorage.getItem(STORAGE_KEY_CRITERIA);
    if (stored) {
      const parsed = JSON.parse(stored);
      return new Map(Object.entries(parsed));
    }
  } catch (error) {
    console.error("Erro ao carregar critérios do localStorage:", error);
  }
  return new Map();
};

const saveCriteriaToStorage = (criteria: Map<string, CriteriaConfig>) => {
  try {
    const obj = Object.fromEntries(criteria);
    localStorage.setItem(STORAGE_KEY_CRITERIA, JSON.stringify(obj));
  } catch (error) {
    console.error("Erro ao salvar critérios no localStorage:", error);
  }
};

/**
 * Kommo: unifica id de eventos (`kommo-<leadId>`) com persistência em BD (`kommo-kommo:<leadId>`).
 */
const canonicalKommoSessionId = (session: ChatSession): string => {
  const m = /^kommo:(\d+)$/.exec(session.contactJid || "");
  if (m) return `kommo-kommo:${m[1]}`;
  return session.id;
};

const isKommoSession = (session: ChatSession): boolean => {
  const key = canonicalKommoSessionId(session);
  return key.startsWith("kommo-");
};

const extractKommoLeadKey = (session: ChatSession): string | null => {
  const fromContact = /^kommo:(\d+)$/.exec(session.contactJid || "");
  if (fromContact) return fromContact[1];

  const fromCanonical = /^kommo-kommo:(\d+)$/.exec(canonicalKommoSessionId(session));
  if (fromCanonical) return fromCanonical[1];

  const fromId = /^kommo-(\d+)$/.exec(session.id || "");
  if (fromId) return fromId[1];

  return null;
};

const mergeKommoSessionsForDashboard = (
  a: ChatSession,
  b: ChatSession,
): ChatSession => {
  const newer =
    (a.lastMessageTimestamp || 0) >= (b.lastMessageTimestamp || 0) ? a : b;
  const older = newer === a ? b : a;

  const heatmapById = new Map<string, NonNullable<ChatSession["heatmapHistory"]>[number]>();
  for (const entry of [...(a.heatmapHistory || []), ...(b.heatmapHistory || [])]) {
    if (!heatmapById.has(entry.id)) heatmapById.set(entry.id, entry);
  }
  const heatmapHistory = [...heatmapById.values()].sort((x, y) =>
    String(y.timestamp || "").localeCompare(String(x.timestamp || "")),
  );

  const analysisById = new Map<string, NonNullable<ChatSession["analysisHistory"]>[number]>();
  for (const entry of [...(a.analysisHistory || []), ...(b.analysisHistory || [])]) {
    if (!analysisById.has(entry.id)) analysisById.set(entry.id, entry);
  }
  const analysisHistory = [...analysisById.values()].sort((x, y) =>
    String(y.timestamp || "").localeCompare(String(x.timestamp || "")),
  );

  const contactJid =
    newer.contactJid ||
    older.contactJid ||
    (() => {
      const lead = extractKommoLeadKey(newer) || extractKommoLeadKey(older);
      return lead ? `kommo:${lead}` : undefined;
    })();

  return {
    ...newer,
    id: canonicalKommoSessionId({ ...newer, contactJid: contactJid || newer.contactJid }),
    contactJid,
    messages:
      (newer.messages?.length || 0) >= (older.messages?.length || 0)
        ? newer.messages
        : older.messages,
    heatmapHistory,
    analysisHistory,
    markedAsSale: Boolean(newer.markedAsSale || older.markedAsSale),
    saleCompletedAt: newer.saleCompletedAt ?? older.saleCompletedAt ?? null,
  };
};

const extractNormalizedKommoLeadId = (session: ChatSession): number | null => {
  const direct = extractKommoLeadKey(session);
  if (direct) {
    const n = Number(direct);
    if (Number.isFinite(n) && n > 0) return n;
  }

  const candidates = [
    String(session.contactJid || ""),
    String(session.id || ""),
    String(session.contactName || ""),
    String(session.lastMessage || ""),
  ];

  for (const candidate of candidates) {
    const match = candidate.match(/\d{5,}/);
    if (!match) continue;
    const n = Number(match[0]);
    if (Number.isFinite(n) && n > 0) return n;
  }

  return null;
};

const trimSessionMessages = (
  messages: Message[],
  max: number = MAX_MESSAGES_IN_MEMORY_PER_SESSION,
): Message[] => {
  if (!Array.isArray(messages) || messages.length <= max) return messages;
  return messages.slice(-max);
};

const mergeDbSessionsIntoState = (
  prev: ChatSession[],
  dbSessions: ChatSession[],
  allowedInstanceIds: Set<string>,
): ChatSession[] => {
  const map = new Map<string, ChatSession>();

  const upsert = (s: ChatSession) => {
    if (!isSessionInAllowedInstances(s, allowedInstanceIds)) return;
    const key = canonicalKommoSessionId(s);
    const normalized = { ...s, id: key };
    const existing = map.get(key);
    if (!existing) {
      map.set(key, normalized);
      return;
    }

    const aHist = [...(existing.analysisHistory || [])];
    const seenA = new Set(aHist.map((a) => a.id));
    for (const a of normalized.analysisHistory || []) {
      if (!seenA.has(a.id)) {
        seenA.add(a.id);
        aHist.push(a);
      }
    }
    aHist.sort((x, y) =>
      String(y.timestamp || "").localeCompare(String(x.timestamp || "")),
    );

    const hHist = [...(existing.heatmapHistory || [])];
    const seenH = new Set(hHist.map((h) => h.id));
    for (const h of normalized.heatmapHistory || []) {
      if (!seenH.has(h.id)) {
        seenH.add(h.id);
        hHist.push(h);
      }
    }

    const ts = Math.max(
      existing.lastMessageTimestamp || 0,
      normalized.lastMessageTimestamp || 0,
    );
    const isKommo = key.startsWith("kommo-");
    const newerFirst =
      (normalized.lastMessageTimestamp || 0) >=
      (existing.lastMessageTimestamp || 0);

    map.set(key, {
      ...existing,
      ...normalized,
      id: key,
      messages: isKommo
        ? trimSessionMessages(
            (existing.messages?.length || 0) > 0
              ? existing.messages
              : normalized.messages?.length
                ? normalized.messages
                : existing.messages || [],
          )
        : trimSessionMessages(
            (existing.messages?.length || 0) >= (normalized.messages?.length || 0)
              ? existing.messages
              : normalized.messages,
          ),
      // Para Kommo, o Supabase é fonte de verdade (evita acumular cache local).
      analysisHistory: isKommo
        ? (normalized.analysisHistory || []).slice(0, 50)
        : aHist.slice(0, 50),
      heatmapHistory: isKommo
        ? (normalized.heatmapHistory || []).slice(0, 20)
        : hHist.slice(0, 20),
      lastMessageTimestamp: ts,
      contactName: normalized.contactName || existing.contactName,
      lastMessage: newerFirst ? normalized.lastMessage : existing.lastMessage,
      timestamp: newerFirst ? normalized.timestamp : existing.timestamp,
      markedAsSale: Boolean(normalized.markedAsSale ?? existing.markedAsSale),
      saleCompletedAt:
        normalized.saleCompletedAt ?? existing.saleCompletedAt ?? null,
    });
  };

  const filteredPrev = prev.filter((s) =>
    isSessionInAllowedInstances(s, allowedInstanceIds),
  );
  for (const s of filteredPrev) upsert(s);
  for (const s of dbSessions) upsert(s);

  return Array.from(map.values()).sort(
    (a, b) => (b.lastMessageTimestamp || 0) - (a.lastMessageTimestamp || 0),
  );
};

const App: React.FC = () => {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const path = window.location.pathname || "";
    const search = window.location.search || "";
    // Compat: instalações antigas do widget podem abrir /integrations/* (sem /api).
    if (path === "/integrations/kommo/oauth/start") {
      window.location.replace(`/api/integrations/kommo/oauth/start${search}`);
      return;
    }
    if (path === "/integrations/kommo/oauth/callback") {
      window.location.replace(`/api/integrations/kommo/oauth/callback${search}`);
    }
  }, []);

  const {
    user,
    loading: authLoading,
    error: authError,
    isRecoveryMode,
    signIn,
    signUp,
    signOut,
    resetPassword,
    updatePassword,
    clearError,
    clearRecoveryMode,
  } = useAuth();
  const {
    account,
    loading: accountLoading,
    workspaceUserId,
    can: canAccount,
    isMember,
  } = useAccountMembership(user?.id);
  const dataUserId = workspaceUserId;
  const { plan, loading: planLoading, refresh: refreshPlan, canAnalyze } = usePlan(dataUserId);
  const effectiveCanAnalyze = canAnalyze && canAccount("can_run_analysis");
  const [authPage, setAuthPage] = useState<AuthPage>(() => {
    const params = new URLSearchParams(typeof window !== "undefined" ? window.location.search : "");
    return params.get("subscription") === "success" ? "register" : "login";
  });
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [showQRScanner, setShowQRScanner] = useState(false);
  /** Limite de canais atingido a partir da Welcome: mostra Créditos (MainLayout não está montado). */
  const [showCreditsFromWelcome, setShowCreditsFromWelcome] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [hasKommoWebhook, setHasKommoWebhook] = useState(false);
  const [forceShowWelcome, setForceShowWelcome] = useState(false);
  const [kommoConnect, setKommoConnect] = useState<{
    open: boolean;
    webhookUrl: string;
  }>({ open: false, webhookUrl: "" });
  /** Força Ajustes a reler `webhooks_kommo` após preparar/ativar/desativar/remover. */
  const [kommoSettingsRefreshNonce, setKommoSettingsRefreshNonce] = useState(0);
  const [connections, setConnections] = useState<ConnectionInstance[]>([]);
  const [currentView, setCurrentView] = useState<
    "chats" | "dashboard" | "settings" | "kanban"
  >("chats");
  const [settingsSubView, setSettingsSubView] = useState<"main" | "credits">("main");
  const [instanceCriteria, setInstanceCriteria] = useState<
    Map<string, CriteriaConfig>
  >(new Map());
  const instanceCriteriaRef = useRef(instanceCriteria);
  instanceCriteriaRef.current = instanceCriteria;

  const [historyLoadingByInstance, setHistoryLoadingByInstance] = useState<Record<string, boolean>>({});
  const [instanceIdsWithSessions, setInstanceIdsWithSessions] = useState<Set<string>>(new Set());
  const [persistedKommoSessionIds, setPersistedKommoSessionIds] = useState<Set<string>>(new Set());
  /** ID da sessão cujas mensagens estão sendo carregadas (paginação sob demanda) */
  const [messagesLoadingSessionId, setMessagesLoadingSessionId] = useState<string | null>(null);
  const [kommoNotesReloadNonce, setKommoNotesReloadNonce] = useState(0);

  // Estado para controlar carregamento inicial das conexões
  const [loadingConnections, setLoadingConnections] = useState(true);
  // Flag para indicar se já carregou do localStorage
  const [hasLoadedFromStorage, setHasLoadedFromStorage] = useState(false);
  // Controla exibição do modal de critérios após primeira conexão
  const [showCriteriaSetup, setShowCriteriaSetup] = useState(false);
  // ID da instância que acabou de conectar (para associar critérios)
  const [newConnectedInstanceId, setNewConnectedInstanceId] = useState<string | null>(null);
  /** Fluxo de 1º login: critérios → instância (se necessário). */
  const [onboardingPhase, setOnboardingPhase] = useState<OnboardingPhase>("idle");
  const [onboardingReady, setOnboardingReady] = useState(false);
  const [instanceOnboardingDismissed, setInstanceOnboardingDismissed] = useState(false);
  /** Utilizador fechou/pulou onboarding — não forçar telas anteriores. */
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  /** Bloqueia o useEffect inicial de reabrir fases já concluídas. */
  const onboardingFlowLockRef = useRef(false);
  const connectionsSnapshotRef = useRef(connections);

  useEffect(() => {
    connectionsSnapshotRef.current = connections;
  }, [connections]);

  useEffect(() => {
    setInstanceOnboardingDismissed(false);
    setOnboardingDismissed(false);
    onboardingFlowLockRef.current = false;
    setSessions([]);
    setActiveSessionId(null);
    setConnections([]);
    setHasLoadedFromStorage(false);
    hydratedSessionMessagesRef.current.clear();
    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem(STORAGE_KEY_SESSIONS_LEGACY);
      } catch {
        /* ignore */
      }
    }
  }, [user?.id]);

  const enterAppFromOnboarding = () => {
    onboardingFlowLockRef.current = true;
    setOnboardingDismissed(true);
    setShowCriteriaSetup(false);
    setNewConnectedInstanceId(null);
    setOnboardingPhase("idle");
    setForceShowWelcome(false);
    setShowQRScanner(false);
    setIsConnected(true);
  };

  const advanceToInstanceOnboarding = () => {
    onboardingFlowLockRef.current = true;
    setShowCriteriaSetup(false);
    setNewConnectedInstanceId(null);
    setOnboardingPhase("instance");
    setForceShowWelcome(true);
    setIsConnected(false);
  };

  const advanceToCriteriaOnboarding = (instanceId?: string | null) => {
    onboardingFlowLockRef.current = true;
    setShowCriteriaSetup(true);
    setOnboardingPhase("criteria");
    setForceShowWelcome(false);
    setShowQRScanner(false);
    setIsConnected(true);
    if (instanceId) {
      setNewConnectedInstanceId(instanceId);
    }
  };

  const finishOnboardingFlow = () => {
    onboardingFlowLockRef.current = true;
    setShowCriteriaSetup(false);
    setNewConnectedInstanceId(null);
    setOnboardingPhase("idle");
    setForceShowWelcome(false);
    setShowQRScanner(false);
    setIsConnected(true);
  };

  /**
   * Incrementado ao alterar Kommo manualmente para ignorar resultados tardios do
   * GET assíncrono inicial (corrige race que voltava `hasKommoWebhook` para false).
   */
  const kommoWebhookSyncGenerationRef = useRef(0);
  /** Uma carga de histórico Kommo (API eventos) por sessão, por montagem. */
  const kommoChatFetchedRef = useRef<Set<string>>(new Set());
  /** Evita repetir hidratação inicial de mensagens ao trocar de sessão. */
  const hydratedSessionMessagesRef = useRef<Set<string>>(new Set());
  /** Evita tempestade de retries de avatar para contactos sem permissão/foto. */
  const profilePictureRetryMsRef = useRef<Map<string, number>>(new Map());
  /** Evita disparar importação Kommo mais de uma vez por sessão de browser. */
  const kommoLeadsSyncSessionRef = useRef(false);
  const [totalSessionCount, setTotalSessionCount] = useState<number | undefined>(
    undefined,
  );

  /** Busca fotos de perfil em lote para sessões visíveis e recentes sem avatar. */
  const fillMissingProfilePictures = (
    sessionsToFill: ChatSession[],
    maxToFetch: number = MAX_PROFILE_PICTURES_PER_SYNC,
  ) => {
    const needPhoto = sessionsToFill
      .filter(
      (s) =>
        s.contactJid &&
        !s.contactJid.includes("@g.us") &&
        !s.contactJid.includes("status@") &&
        !s.contactJid.includes("@broadcast") &&
        !s.profilePicture?.trim(),
      )
      .sort((a, b) => (b.lastMessageTimestamp || 0) - (a.lastMessageTimestamp || 0))
      .slice(0, maxToFetch);
    if (needPhoto.length === 0) return;
    const byInstance = new Map<string, string[]>();
    for (const s of needPhoto) {
      const dash = s.id.lastIndexOf("-");
      if (dash <= 0) continue;
      const instId = s.id.substring(0, dash);
      if (!byInstance.has(instId)) byInstance.set(instId, []);
      byInstance.get(instId)!.push(s.contactJid!);
    }
    (async () => {
      const updates = new Map<string, string>();
      for (const [instId, jids] of byInstance) {
        const uniqueJids = [...new Set(jids)];
        const batchSize = 25;
        for (let i = 0; i < uniqueJids.length; i += batchSize) {
          const chunk = uniqueJids.slice(i, i + batchSize);
          const result = await whatsappAPI.getProfilePictures(instId, chunk);
          for (const [jid, url] of Object.entries(result)) {
            if (url) updates.set(jid, url);
          }
        }
      }
      if (updates.size === 0) return;
      setSessions((prev) =>
        prev.map((s) => {
          if (!s.contactJid) return s;
          const url = updates.get(s.contactJid);
          if (url) return { ...s, profilePicture: url };
          return s;
        }),
      );
    })();
  };

  // Vincular assinatura pendente (quem pagou antes de cadastrar)
  useEffect(() => {
    if (!user?.email) return;
    const run = async () => {
      try {
        const claimed = await claimPendingSubscription();
        if (claimed) refreshPlan();
      } catch {
        // silencioso
      }
    };
    run();
  }, [user?.email]);

  // Integração Kommo: detectar se já existe webhook ativo para o usuário
  useEffect(() => {
    if (!user?.id) {
      kommoWebhookSyncGenerationRef.current = 0;
      setHasKommoWebhook(false);
      return;
    }
    let cancelled = false;
    void (async () => {
      const startedGeneration = kommoWebhookSyncGenerationRef.current;
      const row = await supabasePersistence.getKommoWebhook(dataUserId);
      if (cancelled) return;
      if (startedGeneration !== kommoWebhookSyncGenerationRef.current) return;
      setHasKommoWebhook(isKommoWebhookStatusActive(row?.status));
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, dataUserId, kommoSettingsRefreshNonce]);

  // Checkout Stripe: params na URL (ex.: vindo da landing coachpro.ia.br)
  useEffect(() => {
    if (!user || loadingConnections) return;
    const params = new URLSearchParams(window.location.search);
    const checkout = params.get("checkout");
    const channelsParam = params.get("channels");
    const analysesParam = params.get("analyses") || params.get("leads");
    if (checkout !== "1" || !channelsParam || !analysesParam) return;

    const channels = parseInt(channelsParam, 10);
    const analysesPerMonth = parseInt(analysesParam, 10);
    if (
      isNaN(channels) ||
      isNaN(analysesPerMonth) ||
      channels < 1 ||
      channels > 10 ||
      analysesPerMonth < 50 ||
      analysesPerMonth > 1000
    )
      return;

    const run = async () => {
      try {
        const result = await createCheckout(channels, analysesPerMonth);
        if (result?.initPoint) {
          window.history.replaceState({}, "", window.location.pathname);
          window.location.href = result.initPoint;
        }
      } catch (err) {
        console.error("Erro checkout:", err);
      }
    };
    run();
  }, [user, loadingConnections]);

  // Pós-login: perguntas → instância → heat map (linear; não reabrir fases concluídas)
  useEffect(() => {
    if (!user?.id) {
      setOnboardingReady(false);
      return;
    }
    if (accountLoading || loadingConnections || !hasLoadedFromStorage) {
      setOnboardingReady(false);
      return;
    }

    if (onboardingDismissed || onboardingFlowLockRef.current) {
      setOnboardingReady(true);
      return;
    }

    let cancelled = false;

    void (async () => {
      if (isMember) {
        if (cancelled) return;
        finishOnboardingFlow();
        setOnboardingReady(true);
        return;
      }

      const currentConnections = connectionsSnapshotRef.current;

      await supabasePersistence.syncKommoInstanceRecord(dataUserId);
      await supabasePersistence.syncWhatsappInstanceRecords(
        dataUserId,
        currentConnections,
      );
      await supabasePersistence.reconcileInstancesFromConversations(dataUserId);

      const [savedInstances, kommoRow] = await Promise.all([
        supabasePersistence.getInstances(dataUserId),
        supabasePersistence.getKommoWebhook(dataUserId),
      ]);
      if (cancelled) return;

      const hasKommo = isKommoWebhookRowActive(kommoRow);
      const hasAnyProgress = await supabasePersistence.hasAnyOnboardingProgress(
        dataUserId,
        {
          savedInstances: savedInstances ?? [],
          kommoRow,
          activeConnections: currentConnections,
        },
      );
      if (cancelled) return;

      if (hasKommo) {
        setHasKommoWebhook(true);
      }

      onboardingFlowLockRef.current = true;

      if (hasAnyProgress) {
        finishOnboardingFlow();
        setOnboardingReady(true);
        return;
      }

      setOnboardingPhase("questions");
      setShowCriteriaSetup(true);
      setForceShowWelcome(false);
      setIsConnected(false);

      setOnboardingReady(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [
    user?.id,
    dataUserId,
    accountLoading,
    isMember,
    loadingConnections,
    hasLoadedFromStorage,
    instanceOnboardingDismissed,
    onboardingDismissed,
  ]);

  useEffect(() => {
    if (!user?.id || accountLoading) return;
    const allowed: Array<"chats" | "dashboard" | "settings" | "kanban"> = [];
    if (canAccount("can_view_sessions")) {
      allowed.push("chats", "kanban");
    }
    if (canAccount("can_view_dashboard")) {
      allowed.push("dashboard");
    }
    allowed.push("settings");
    if (!allowed.includes(currentView)) {
      setCurrentView(allowed[0] ?? "settings");
    }
  }, [user?.id, accountLoading, currentView, canAccount]);

  // Ao logar: usar cache (localStorage), critérios do Supabase e conversas persistidas (widget Kommo / uso geral)
  useEffect(() => {
    if (user && dataUserId && !hasLoadedFromStorage) {
      const loadInitial = async () => {
        // 1) Cache: carregar sessões do localStorage para exibir imediatamente (evita tela vazia no reload)
        const cached = loadSessionsFromStorage(dataUserId);
        if (cached.length > 0) {
          setSessions(cached);
          console.log(`📦 ${cached.length} sessões do cache (localStorage)`);
          fillMissingProfilePictures(cached);
        }

        // 2) Critérios e prompt global do Supabase
        try {
          const [storedCriteria, promptRes] = await Promise.all([
            supabasePersistence.getCriteria(dataUserId),
            promptService.getCriteria(dataUserId),
          ]);

          if (storedCriteria.size > 0) {
            setInstanceCriteria(storedCriteria);
          }

          // Aplicar prompt global às sessões em cache
          const globalPrompt = promptRes.data?.generated_prompt?.trim();
          if (globalPrompt && cached.length > 0) {
            setSessions((prev) =>
              prev.map((s) => ({
                ...s,
                customPrompt: s.customPrompt?.trim() || globalPrompt,
              })),
            );
          }
        } catch (err) {
          console.error("Erro ao carregar critérios do Supabase:", err);
        }

        setHasLoadedFromStorage(true);
      };

      loadInitial();
    }
  }, [user, dataUserId, hasLoadedFromStorage]);

  // Supabase `conversations` + `conversation_analyses` (ex.: análise pelo widget Kommo com JWT)
  useEffect(() => {
    if (!user?.id || !hasLoadedFromStorage) return;
    let cancelled = false;

    const pullPersistedConversations = async () => {
      try {
        await supabasePersistence.pruneConversationsWithoutRegisteredInstance(
          dataUserId,
          { keepKommo: hasKommoWebhook },
        );
        const dbSessions = await supabasePersistence.getConversations(dataUserId, {
          includeAggregates: true,
          limit: 1000,
        });
        if (isKommoSyncDebug()) {
          if (dbSessions.length === 0) {
            kommoSyncLog(
              "pullPersistedConversations: 0 conversas (RLS, sem dados, ou sync ainda não). Trace: localStorage.setItem('coachpro_kommo_debug','1') + reload",
              { interval: `${Math.round(PERSISTED_CONVERSATIONS_POLL_MS / 1000)}s` },
            );
          } else {
            kommoSyncLog("pullPersistedConversations: merge na lista", {
              count: dbSessions.length,
            });
          }
        }
        if (cancelled) return;

        const applyDbSessions = (dbSessions: ChatSession[]) => {
          if (cancelled || dbSessions.length === 0) return;
          const allowedIds = buildAllowedInstanceIds(
            connectionsSnapshotRef.current,
            hasKommoWebhook,
          );
          setSessions((prev) =>
            mergeDbSessionsIntoState(prev, dbSessions, allowedIds),
          );
          setPersistedKommoSessionIds(() => {
            const next = new Set<string>();
            for (const s of dbSessions) {
              const canonical = canonicalKommoSessionId(s);
              if (canonical.startsWith("kommo-")) {
                next.add(canonical);
              }
            }
            return next;
          });
          setInstanceIdsWithSessions((prev) => {
            const next = new Set(prev);
            for (const s of dbSessions) {
              const dash = s.id.lastIndexOf("-");
              if (dash > 0) next.add(s.id.substring(0, dash));
            }
            return next;
          });
          setActiveSessionId((aid) => {
            if (!aid) return aid;
            const legacy = /^kommo-(\d+)$/.exec(aid);
            if (legacy && !aid.includes("kommo-kommo")) {
              return `kommo-kommo:${legacy[1]}`;
            }
            return aid;
          });
        };

        if (dbSessions.length === 0) {
          return;
        }

        applyDbSessions(dbSessions);
      } catch (e) {
        console.error("Erro ao carregar conversas persistidas (Supabase):", e);
      }
    };

    void pullPersistedConversations();
    const interval = window.setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      void pullPersistedConversations();
    }, PERSISTED_CONVERSATIONS_POLL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [user?.id, hasLoadedFromStorage]);

  useEffect(() => {
    if (!user?.id) {
      setTotalSessionCount(undefined);
      return;
    }
    let cancelled = false;
    void fetchConversationStats().then((stats) => {
      if (cancelled || !stats) return;
      setTotalSessionCount(stats.total);
    });
    return () => {
      cancelled = true;
    };
  }, [user?.id, hasKommoWebhook, sessions.length]);

  // Kommo: retoma importação inicial de leads se ainda não concluída (não repete após complete).
  useEffect(() => {
    if (!user?.id || !hasLoadedFromStorage || !hasKommoWebhook) return;
    if (kommoLeadsSyncSessionRef.current) return;
    kommoLeadsSyncSessionRef.current = true;

    let cancelled = false;
    void (async () => {
      const result = await resumeKommoLeadsSyncUntilDone();
      if (cancelled || !user?.id) return;
      if (!result.ok && !result.skipped) {
        if (import.meta.env.DEV) {
          console.warn("[coachpro-kommo] Importação de leads:", result.error);
        }
        return;
      }
      if (result.skipped && result.completed) return;

      const fresh = await supabasePersistence.getConversations(dataUserId, {
        includeAggregates: true,
        limit: 1000,
      });
      if (cancelled || fresh.length === 0) return;
      const allowedIds = buildAllowedInstanceIds(
        connectionsSnapshotRef.current,
        hasKommoWebhook,
      );
      setSessions((prev) => mergeDbSessionsIntoState(prev, fresh, allowedIds));
      setInstanceIdsWithSessions((prev) => new Set(prev).add("kommo"));
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id, hasLoadedFromStorage, hasKommoWebhook]);

  // Mensagens em tempo real vêm do WhatsApp (historyBatch/socket).
  // Kommo não projeta histórico de conversa no app.

  // Ao abrir Ajustes, recarregar critérios do Supabase para exibir o que está salvo (evita tela vazia após refresh)
  useEffect(() => {
    if (!user || currentView !== "settings") return;
    const loadCriteriaForSettings = async () => {
      const stored = await supabasePersistence.getCriteria(dataUserId);
      if (stored.size > 0) setInstanceCriteria(stored);
    };
    loadCriteriaForSettings();
  }, [user, currentView]);

  // Persistir sessões apenas no localStorage (cache); conversas/mensagens não vão para o Supabase
  useEffect(() => {
    if (!hasLoadedFromStorage || !user) return;

    const timeoutId = setTimeout(() => {
      saveSessionsToStorage(sessions, dataUserId);
    }, 2000);

    return () => clearTimeout(timeoutId);
  }, [sessions, hasLoadedFromStorage, user, dataUserId]);

  // Conectar WebSocket e carregar instâncias ao fazer login
  useEffect(() => {
    if (!user) return;

    console.log("🔄 useEffect de conexões iniciado - user:", user.email);

    const initializeConnections = async () => {
      setLoadingConnections(true);
      try {
        console.log("🔌 Conectando WebSocket...");
        whatsappAPI.connect();

        // Tentar restaurar sessão automaticamente
        const restoredInstance = await whatsappAPI.autoRestoreSession();

        if (restoredInstance) {
          console.log(
            "✅ Sessão restaurada automaticamente:",
            restoredInstance.id,
          );
        }

        // Carregar todas as instâncias (incluindo a restaurada)
        const instances = await loadInstances();
        console.log("📱 Instâncias carregadas:", instances.length);

        // Backend retornou 0 instâncias: pode ser reconexão (troca de aba). Não limpar se o usuário tem instâncias no Supabase.
        if (instances.length === 0) {
          await supabasePersistence.reconcileInstancesFromConversations(dataUserId);
          await supabasePersistence.syncKommoInstanceRecord(dataUserId);

          const userSavedInstances = await supabasePersistence.getInstances(dataUserId);
          if (userSavedInstances && userSavedInstances.length > 0) {
            const normalizedConnections = connectionsFromSavedInstances(
              userSavedInstances as Array<{
                instance_id: string;
                name?: string;
                status?: string | null;
                phone_number?: string | null;
              }>,
            );
            const hasAnyEnabled = normalizedConnections.some(
              (c) => c.status === "connecting",
            );
            setIsConnected(hasAnyEnabled || hasKommoWebhook);
            setConnections(normalizedConnections);
            setInstanceIdsWithSessions((prev) => {
              const next = new Set(prev);
              for (const conn of normalizedConnections) next.add(conn.id);
              return next;
            });
            // Recarregar critérios do Supabase para Ajustes exibir o que está salvo
            const storedCriteria = await supabasePersistence.getCriteria(dataUserId);
            if (storedCriteria.size > 0) setInstanceCriteria(storedCriteria);
            if (hasAnyEnabled) {
              const retry = () => loadInstances();
              setTimeout(retry, 1000);
              setTimeout(retry, 3000);
              console.log(
                "📱 Backend sem instâncias no momento; mantendo reconexão das instâncias habilitadas",
              );
            } else {
              console.log(
                "📱 Instâncias persistidas no Supabase; conversas mantidas (sem wipe)",
              );
            }
          } else {
            const kommoRow = await supabasePersistence.getKommoWebhook(dataUserId);
            const hasActiveKommo = isKommoWebhookRowActive(kommoRow);
            if (hasActiveKommo || hasKommoWebhook) {
              setIsConnected(true);
              await supabasePersistence.syncKommoInstanceRecord(dataUserId);
              setInstanceIdsWithSessions((prev) => {
                const next = new Set(prev);
                next.add("kommo");
                return next;
              });
              console.log("🔗 Startup: sem instância WhatsApp, mantendo app ativo via Kommo CRM");
            } else {
              console.log(
                "📱 Startup: backend vazio; instâncias/conversas preservadas no Supabase (sem limpeza automática)",
              );
            }
          }
        } else {
          // Usuário já tinha WhatsApp conectado (Supabase): ir direto pro chat mesmo se status ainda for "connecting"
          const userSavedInstances = await supabasePersistence.getInstances(dataUserId);
          const savedInstanceIds = new Set((userSavedInstances || []).map((r: { instance_id: string }) => r.instance_id));
          const backendIds = new Set(instances.map((i) => i.id));
          const hasMatchingInstance = [...savedInstanceIds].some((id) => backendIds.has(id));
          const hasActiveAlready = instances.some((c) => c.status === "active");
          if (hasMatchingInstance && !hasActiveAlready) {
            setIsConnected(true);
            console.log("📱 Usuário já tinha instância salva; indo para o chat (conexão pode estar reconectando)");
          }

          // Sempre puxar conversas e mensagens do WhatsApp ao iniciar sessão (só quando instância já está "active")
          // Se estiver "connecting", o histórico será pedido ao receber instance_connected
          const HISTORY_COUNT = 200;
          for (const inst of instances) {
            if (inst.status !== "active") continue;
            const requestHistory = () => {
              console.log("📥 Solicitando histórico do WhatsApp para instância:", inst.id);
              whatsappAPI.fetchHistory(inst.id, HISTORY_COUNT).catch((err) => {
                if (import.meta.env.DEV) console.error("Erro ao buscar histórico:", inst.id, err);
              });
            };
            requestHistory();
            setTimeout(requestHistory, 8000);
          }

          // Se ainda há instâncias "connecting", reconsultar em 2s e 5s para atualizar quando ficar "connected"
          const anyConnecting = instances.some((c) => c.status === "connecting");
          if (anyConnecting) {
            const retry = () => loadInstances();
            setTimeout(retry, 2000);
            setTimeout(retry, 5000);
          }
        }
      } catch (error) {
        console.error("Erro ao inicializar conexões:", error);
      } finally {
        setLoadingConnections(false);
      }
    };

    initializeConnections();

    const handleMessage = (data: { instanceId: string; message: any }) => {
      console.log("📨 App.tsx recebeu mensagem:", data);
      const { instanceId, message } = data;

      // Extrair JIDs antes de qualquer processamento
      const fromJid = message.from || "";
      const toJid = message.to || "";

      // #region agent log
      fetch(
        "http://127.0.0.1:7244/ingest/4c588078-cb72-4b05-91b7-3d96536f9ac0",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            location: "App.tsx:519",
            message: "Mensagem recebida no frontend",
            data: {
              fromJid,
              toJid,
              contactName: message.contactName,
              body: message.body?.substring(0, 50),
              isFromMe: message.isFromMe,
            },
            timestamp: Date.now(),
            sessionId: "debug-session",
            runId: "run1",
            hypothesisId: "F",
          }),
        },
      ).catch(() => {});
      // #endregion

      // FILTRO CRÍTICO: Ignorar mensagens de status ANTES de processar
      // Status pode aparecer em from, to, ou ambos
      if (
        fromJid.includes("status@") ||
        toJid.includes("status@") ||
        fromJid.includes("@broadcast") ||
        toJid.includes("@broadcast")
      ) {
        console.log("🚫 Ignorando mensagem de status:", { fromJid, toJid });
        // #region agent log
        fetch(
          "http://127.0.0.1:7244/ingest/4c588078-cb72-4b05-91b7-3d96536f9ac0",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              location: "App.tsx:540",
              message: "STATUS FILTRADO no frontend",
              data: { fromJid, toJid },
              timestamp: Date.now(),
              sessionId: "debug-session",
              runId: "run1",
              hypothesisId: "F",
            }),
          },
        ).catch(() => {});
        // #endregion
        return;
      }

      // FILTRO: Ignorar mensagens de grupo (não exibir conversas de grupo)
      if (fromJid.includes("@g.us") || toJid.includes("@g.us")) {
        console.log("🚫 Ignorando mensagem de grupo:", { fromJid, toJid });
        return;
      }

      const contactName = message.contactName || message.from.split("@")[0];
      const isFromMe = message.isFromMe || false;
      const sender: "client" | "agent" = isFromMe ? "agent" : "client";
      const clientJid = isFromMe ? message.to : message.from;

      // Verificação adicional de segurança
      if (
        !clientJid ||
        clientJid.includes("status@") ||
        clientJid.includes("@broadcast") ||
        clientJid.includes("@g.us")
      ) {
        console.log("🚫 Ignorando mensagem inválida:", {
          clientJid,
          fromJid,
          toJid,
        });
        return;
      }

      // Normalizar clientJid para evitar duplicatas por variações (LID vs PN, :18, etc)
      const normalizedClientJid = normalizeJid(clientJid);
      const sessionId = `${instanceId}-${normalizedClientJid}`;
      const messageTimestamp = message.timestamp; // timestamp em milissegundos
      const isHistorical = message.isHistorical || false;

      console.log(
        `📨 Processando mensagem para sessão ${sessionId}:`,
        message.body?.substring(0, 50),
      );

      setSessions((prev) => {
        // Verificar duplicatas antes de processar
        const duplicateIds = prev
          .filter((s, idx) => prev.findIndex((p) => p.id === s.id) !== idx)
          .map((s) => s.id);

        let session = prev.find((s) => s.id === sessionId);

        // VERIFICAÇÃO ADICIONAL: Procurar sessão existente pelo contactJid normalizado E instanceId
        // Isso evita duplicatas quando o mesmo contato tem JIDs diferentes (LID vs PN)
        // IMPORTANTE: Só consolidar se for a mesma instância
        // Também verificar sessões com formato simplificado (instanceId perdido)
        if (!session) {
          const existingSessionByContact = prev.find((s) => {
            if (!s.contactJid) return false;
            const normalizedExisting = normalizeJid(s.contactJid);
            if (normalizedExisting !== normalizedClientJid) return false;

            // Verificar se é a mesma instância
            const existingInstanceId = s.id.split("-")[0];
            const existingSessionIdParts = s.id.split("-");

            // Caso 1: Mesma instância (exato)
            if (existingInstanceId === instanceId) return true;

            // Caso 2: Sessão antiga com formato simplificado ("instance") e nova com formato completo
            // Se a sessão existente tem apenas "instance" e a nova tem o instanceId completo,
            // verificar se o contactJid é o mesmo (mesmo contato, mesma instância, formato diferente)
            if (
              existingInstanceId === "instance" &&
              instanceId.startsWith("instance-")
            ) {
              // Verificar se o contactJid normalizado é o mesmo
              return true; // Mesmo contato, provavelmente mesma instância (formato antigo)
            }

            return false;
          });

          if (existingSessionByContact) {
            console.log(
              `⚠️ Duplicata detectada: sessão existente ${existingSessionByContact.id} para o mesmo contato ${normalizedClientJid} na instância ${instanceId}`,
            );
            // Usar a sessão existente e atualizar o contactJid para o normalizado
            session = existingSessionByContact;
            session.contactJid = normalizedClientJid;
            // Atualizar o ID da sessão para o normalizado
            session.id = sessionId;

            // IMPORTANTE: Atualizar prev para refletir a mudança de ID
            // Isso garante que quando a mensagem for adicionada, a sessão será encontrada pelo novo ID
            prev = prev.map((s) => {
              if (s.id === existingSessionByContact.id) {
                return {
                  ...s,
                  id: sessionId,
                  contactJid: normalizedClientJid,
                };
              }
              return s;
            });
          }
        }

        // Criar nova mensagem
        const newMessage: Message = {
          id: message.id,
          sender: sender,
          text: message.body,
          timestamp: new Date(messageTimestamp).toLocaleTimeString("pt-BR", {
            hour: "2-digit",
            minute: "2-digit",
          }),
          contactName: contactName,
          rawTimestamp: messageTimestamp, // Guardar timestamp original para ordenação
          ...(message.mediaType && { mediaType: message.mediaType }),
        };

        if (!session) {
          // VERIFICAÇÃO FINAL: Garantir que não estamos criando sessão para grupo
          // Mesmo que tenha passado pelos filtros anteriores, verificar novamente aqui
          if (clientJid?.includes("@g.us") || sessionId.includes("@g.us")) {
            console.log("⚠️ Tentativa de criar sessão para grupo bloqueada:", {
              clientJid,
              sessionId,
            });
            return prev; // Não criar sessão para grupo
          }

          let instanceCriteriaConfig: CriteriaConfig | undefined;
          for (const [instId, criteria] of instanceCriteriaRef.current.entries()) {
            if (sessionId.startsWith(instId + "-")) {
              instanceCriteriaConfig = criteria;
              break;
            }
          }

          // Criar sessão com a primeira mensagem
          session = {
            id: sessionId,
            contactName: contactName,
            lastMessage: message.body,
            timestamp: new Date(messageTimestamp).toLocaleTimeString("pt-BR", {
              hour: "2-digit",
              minute: "2-digit",
            }),
            lastMessageTimestamp: messageTimestamp,
            messages: trimSessionMessages([newMessage]),
            analysisHistory: [],
            criteriaConfig: instanceCriteriaConfig,
            contactJid: normalizedClientJid,
            profilePicture: undefined,
          };

          // Buscar foto de perfil assincronamente
          whatsappAPI
            .getProfilePicture(instanceId, normalizedClientJid)
            .then((profilePic) => {
              if (profilePic) {
                setSessions((prevSessions) =>
                  prevSessions.map((s) =>
                    s.id === sessionId
                      ? { ...s, profilePicture: profilePic }
                      : s,
                  ),
                );
              }
            })
            .catch((err) =>
              console.error("Erro ao buscar foto de perfil:", err),
            );

          // Verificar se já existe sessão com mesmo ID antes de adicionar
          const existingSession = prev.find((s) => s.id === sessionId);

          if (existingSession) {
            return prev; // Não adicionar duplicata
          }

          // Adicionar nova sessão e ordenar por última mensagem (mais recente primeiro)
          const updatedSessions = [...prev, session].sort((a, b) => {
            const dt =
              (b.lastMessageTimestamp || 0) - (a.lastMessageTimestamp || 0);
            if (dt !== 0) return dt;
            return a.id.localeCompare(b.id);
          });

          return updatedSessions;
        }

        // Verificar se mensagem já existe
        const messageExists = session.messages.some((m) => m.id === message.id);
        if (messageExists) return prev;

        // VERIFICAÇÃO FINAL DE SEGURANÇA: Garantir que não estamos adicionando mensagem de status
        // Mesmo que tenha passado pelos filtros anteriores, verificar novamente aqui
        if (
          clientJid?.includes("status@") ||
          clientJid?.includes("@broadcast") ||
          fromJid.includes("status@") ||
          toJid.includes("status@") ||
          fromJid.includes("@broadcast") ||
          toJid.includes("@broadcast") ||
          sessionId.includes("status@") ||
          sessionId.includes("@broadcast")
        ) {
          console.log(
            "🚫 Tentativa de adicionar mensagem de status bloqueada:",
            {
              clientJid,
              fromJid,
              toJid,
              sessionId,
            },
          );
          return prev; // Não adicionar mensagem de status
        }

        // Atualizar sessão existente
        const updatedSessions = prev.map((s) => {
          if (s.id === sessionId) {
            // Adicionar mensagem e ordenar por timestamp
            const updatedMessages = [...s.messages, newMessage].sort((a, b) => {
              const aTime = a.rawTimestamp || 0;
              const bTime = b.rawTimestamp || 0;
              return aTime - bTime;
            });
            const trimmedMessages = trimSessionMessages(updatedMessages);

            // Encontrar a mensagem mais recente para atualizar lastMessage
            const latestMessage = trimmedMessages[trimmedMessages.length - 1];
            const latestTimestamp =
              latestMessage.rawTimestamp || messageTimestamp;

            // Atualizar nome do contato se recebemos um nome melhor (não numérico)
            const currentNameIsNumeric = /^\+?\d[\d\s\-()]+$/.test(
              s.contactName,
            );
            const newNameIsNumeric = /^\+?\d[\d\s\-()]+$/.test(contactName);
            const shouldUpdateName = currentNameIsNumeric && !newNameIsNumeric;

            return {
              ...s,
              messages: trimmedMessages,
              lastMessage: latestMessage.text,
              timestamp: new Date(latestTimestamp).toLocaleTimeString("pt-BR", {
                hour: "2-digit",
                minute: "2-digit",
              }),
              lastMessageTimestamp: latestTimestamp,
              ...(shouldUpdateName && { contactName: contactName }),
            };
          }
          return s;
        });

        // Remover duplicatas antes de ordenar
        const uniqueSessions = updatedSessions.filter(
          (s, idx, arr) => arr.findIndex((sess) => sess.id === s.id) === idx,
        );

        // Ordenar sessões por última mensagem (mais recente primeiro)
        const sortedSessions = uniqueSessions.sort((a, b) => {
          const dt =
            (b.lastMessageTimestamp || 0) - (a.lastMessageTimestamp || 0);
          if (dt !== 0) return dt;
          return a.id.localeCompare(b.id);
        });

        return sortedSessions;
      });
    };

    const handleInstanceConnected = (data: {
      instanceId?: string;
      phoneNumber?: string;
    }) => {
      if (data?.instanceId && user?.id) {
        const instId = data.instanceId;
        const conn = connectionsSnapshotRef.current.find((c) => c.id === instId);
        void supabasePersistence.saveInstance(
          dataUserId,
          instId,
          conn?.name?.trim() || instId,
          data.phoneNumber || conn?.phoneNumber,
          "connected",
        );
      }
      void loadInstances();
      if (data?.instanceId) {
        whatsappAPI.fetchHistory(data.instanceId, 200).catch((err) => {
          if (import.meta.env.DEV) {
            console.error("Erro ao buscar histórico:", data.instanceId, err);
          }
        });
      }
    };
    const handleInstanceDisconnected = (data: { instanceId?: string }) => {
      const disconnectedId = data?.instanceId?.trim();
      void loadInstances();
      if (disconnectedId && user?.id) {
        void supabasePersistence.setInstanceStatus(
          dataUserId,
          disconnectedId,
          "disconnected",
        );
      }
    };

    const handleHistoryBatch = (data: {
      instanceId: string;
      batches: Array<{
        sessionId: string;
        contactName: string;
        contactJid: string;
        messages: Array<{
          id: string;
          body: string;
          timestamp: number;
          contactName?: string;
          isFromMe?: boolean;
        }>;
      }>;
    }) => {
      const { instanceId, batches } = data;
      if (!batches?.length) return;

      setInstanceIdsWithSessions((prev) => new Set(prev).add(instanceId));

      setSessions((prev) => {
        const byId = new Map<string, ChatSession>(prev.map((s) => [s.id, { ...s }]));
        for (const batch of batches) {
          const sessionId = batch.sessionId;
          const contactName = batch.contactName || "Contato";
          const messages: Message[] = batch.messages.map((m) => {
            const msg = m as { mediaType?: Message["mediaType"] };
            return {
              id: m.id,
              sender: (m.isFromMe ? "agent" : "client") as "agent" | "client",
              text: m.body,
              timestamp: new Date(m.timestamp).toLocaleTimeString("pt-BR", {
                hour: "2-digit",
                minute: "2-digit",
              }),
              contactName: m.contactName || contactName,
              rawTimestamp: m.timestamp,
              ...(msg.mediaType && { mediaType: msg.mediaType }),
            };
          }).sort((a, b) => (a.rawTimestamp || 0) - (b.rawTimestamp || 0));

          const existing = byId.get(sessionId);
          if (existing) {
            const mergedIds = new Set(existing.messages.map((x) => x.id));
            for (const msg of messages) {
              if (!mergedIds.has(msg.id)) {
                existing.messages.push(msg);
                mergedIds.add(msg.id);
              }
            }
            existing.messages.sort((a, b) => (a.rawTimestamp || 0) - (b.rawTimestamp || 0));
            existing.messages = trimSessionMessages(existing.messages);
            const last = existing.messages[existing.messages.length - 1];
            existing.lastMessage = last?.text ?? existing.lastMessage;
            existing.lastMessageTimestamp = last?.rawTimestamp ?? existing.lastMessageTimestamp;
            existing.timestamp = last
              ? new Date(last.rawTimestamp || 0).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
              : existing.timestamp;
          } else {
            let criteriaConfig: CriteriaConfig | undefined;
            for (const [instId, criteria] of instanceCriteriaRef.current.entries()) {
              if (sessionId.startsWith(instId + "-")) {
                criteriaConfig = criteria;
                break;
              }
            }
            const last = messages[messages.length - 1];
            byId.set(sessionId, {
              id: sessionId,
              contactName,
              lastMessage: last?.text ?? "",
              timestamp: last
                ? new Date(last.rawTimestamp || 0).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })
                : "",
              lastMessageTimestamp: last?.rawTimestamp ?? 0,
              messages: trimSessionMessages(messages),
              analysisHistory: [],
              criteriaConfig,
              contactJid: batch.contactJid,
              profilePicture: undefined,
            });
          }
        }
        const next = Array.from(byId.values()).sort((a, b) => {
          const t = (b.lastMessageTimestamp || 0) - (a.lastMessageTimestamp || 0);
          if (t !== 0) return t;
          return a.id.localeCompare(b.id);
        });
        fillMissingProfilePictures(next);
        return next;
      });
      console.log(`📚 Histórico aplicado: ${batches.length} conversas`);
    };

    whatsappAPI.on("message", handleMessage);
    whatsappAPI.on("historyBatch", handleHistoryBatch);
    whatsappAPI.on("instance_connected", handleInstanceConnected);
    whatsappAPI.on("instance_disconnected", handleInstanceDisconnected);

    const handleHistorySyncStarted = (data: { instanceId: string }) => {
      setHistoryLoadingByInstance((prev) => ({ ...prev, [data.instanceId]: true }));
    };
    const handleHistorySyncComplete = (data: { instanceId: string }) => {
      setHistoryLoadingByInstance((prev) => ({ ...prev, [data.instanceId]: false }));
    };
    whatsappAPI.on("historySyncStarted", handleHistorySyncStarted);
    whatsappAPI.on("historySyncComplete", handleHistorySyncComplete);

    return () => {
      whatsappAPI.off("message", handleMessage);
      whatsappAPI.off("historyBatch", handleHistoryBatch);
      whatsappAPI.off("instance_connected", handleInstanceConnected);
      whatsappAPI.off("instance_disconnected", handleInstanceDisconnected);
      whatsappAPI.off("historySyncStarted", handleHistorySyncStarted);
      whatsappAPI.off("historySyncComplete", handleHistorySyncComplete);
    };
    // Dependência por user?.id evita re-inicializar ao trocar de aba (auth pode emitir novo objeto user com mesmo id)
  }, [user?.id]);

  // Ao voltar para a aba: apenas atualizar lista de instâncias (sem reconectar nem loading)
  useEffect(() => {
    if (!user?.id) return;
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        loadInstances();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, [user?.id]);

  // Aplicar critérios da instância quando atualizados
  useEffect(() => {
    if (instanceCriteria.size === 0) return;

    setSessions((prev) => {
      let hasChanges = false;
      const updated = prev.map((session) => {
        if (!session.criteriaConfig) {
          for (const [instanceId, criteria] of instanceCriteria.entries()) {
            if (session.id.startsWith(instanceId + "-")) {
              hasChanges = true;
              return { ...session, criteriaConfig: criteria };
            }
          }
        }
        return session;
      });
      return hasChanges ? updated : prev;
    });
  }, [instanceCriteria]);

  const loadInstances = async (): Promise<ConnectionInstance[]> => {
    try {
      const instances = await whatsappAPI.getInstances();
      const savedById = new Map<
        string,
        { name?: string; phone_number?: string | null; status?: string | null }
      >();
      if (user?.id) {
        const userSavedInstances = await supabasePersistence.getInstances(dataUserId);
        for (const r of userSavedInstances || []) {
          const row = r as {
            instance_id: string;
            name?: string;
            phone_number?: string | null;
            status?: string | null;
          };
          savedById.set(row.instance_id, {
            name: row.name,
            phone_number: row.phone_number,
            status: row.status,
          });
        }
      }

      const allowedBackendIds = new Set([
        ...savedById.keys(),
        ...connectionsSnapshotRef.current.map((c) => c.id),
      ]);
      const backendConnections: ConnectionInstance[] = instances
        .filter((inst) => allowedBackendIds.has(inst.id))
        .map((inst) => ({
          // Quando o utilizador desativa um canal, o estado salvo em `instances.status`
          // deve prevalecer para evitar reativação visual indevida via backend.
          id: inst.id,
          name: savedById.get(inst.id)?.name || inst.name,
          status:
            savedById.get(inst.id)?.status === "disconnected"
              ? "inactive"
              : inst.status === "connected"
                ? "active"
                : inst.status === "connecting" || inst.status === "qr_ready"
                  ? "connecting"
                  : "inactive",
          connectedAt: inst.connectedAt
            ? new Date(inst.connectedAt).toLocaleString("pt-BR")
            : undefined,
          phoneNumber:
            inst.phoneNumber || savedById.get(inst.id)?.phone_number || undefined,
        }));
      const backendIds = new Set(backendConnections.map((c) => c.id));
      let merged: ConnectionInstance[] = [...backendConnections];

      // Incluir instâncias salvas no Supabase que o backend não tem (ex.: servidor reiniciou)
      if (user?.id) {
        for (const [id, row] of savedById.entries()) {
          if (!backendIds.has(id)) {
            const savedStatus = String(row.status || "").toLowerCase();
            const fallbackStatus =
              savedStatus === "connected"
                ? ("active" as const)
                : savedStatus === "connecting"
                  ? ("connecting" as const)
                  : ("inactive" as const);
            merged.push({
              id,
              name: row.name || id,
              status: fallbackStatus,
              connectedAt: undefined,
              phoneNumber: row.phone_number || undefined,
            });
          }
        }
      }

      setConnections(merged);
      setIsConnected(
        merged.some((c) => c.status === "active" || c.status === "connecting") ||
          hasKommoWebhook,
      );
      if (user?.id) {
        await supabasePersistence.reconcileInstancesFromConversations(dataUserId);
        await supabasePersistence.syncKommoInstanceRecord(dataUserId);
        await supabasePersistence.syncWhatsappInstanceRecords(dataUserId, merged);
      }
      return merged;
    } catch (error) {
      if (import.meta.env.DEV) {
        console.error("Erro ao carregar instâncias:", error);
      }
      // Em caso de erro na API, tentar exibir ao menos o que está no Supabase
      if (user?.id) {
        try {
          const userSavedInstances = await supabasePersistence.getInstances(dataUserId);
          if (userSavedInstances?.length > 0) {
            const fallback: ConnectionInstance[] = userSavedInstances.map(
              (r: {
                instance_id: string;
                name?: string;
                phone_number?: string | null;
                status?: string | null;
              }) => {
                const savedStatus = String(r.status || "").toLowerCase();
                return {
                  id: r.instance_id,
                  name: r.name || r.instance_id,
                  status:
                    savedStatus === "connected"
                      ? ("active" as const)
                      : savedStatus === "connecting"
                        ? ("connecting" as const)
                        : ("inactive" as const),
                  connectedAt: undefined,
                  phoneNumber: r.phone_number || undefined,
                };
              },
            );
            setConnections(fallback);
            setIsConnected(
              fallback.some((c) => c.status === "active" || c.status === "connecting") ||
                hasKommoWebhook,
            );
            return fallback;
          }
        } catch {
          // ignora
        }
      }
      return [];
    }
  };

  const handleRenameConnection = async (instanceId: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;

    const phoneNumber = connections.find((c) => c.id === instanceId)?.phoneNumber;
    setConnections((prev) =>
      prev.map((conn) => {
        if (conn.id === instanceId) {
          return { ...conn, name: trimmed };
        }
        return conn;
      }),
    );

    if (user?.id) {
      await supabasePersistence.saveInstance(
        dataUserId,
        instanceId,
        trimmed,
        phoneNumber,
      );
    }
  };

  const handleLogout = async () => {
    kommoChatFetchedRef.current.clear();
    setSessions([]);
    setInstanceCriteria(new Map());
    setConnections([]);
    setIsConnected(false);
    setHasLoadedFromStorage(false);
    if (typeof window !== "undefined" && dataUserId) {
      try {
        localStorage.removeItem(sessionsStorageKey(dataUserId));
        localStorage.removeItem(STORAGE_KEY_SESSIONS_LEGACY);
        localStorage.removeItem(KOMMO_SYNC_STORAGE_KEY);
      } catch {
        /* ignore */
      }
    }
    await signOut();
  };

  const handleConnectWhatsApp = async (instanceId?: string) => {
    try {
      setShowQRScanner(false);

      const instances = await loadInstances();
      const activeInstanceIds = new Set(instances.map((i) => i.id));

      setSessions((prev) =>
        prev.filter((s) => {
          const sessInstId = s.id.substring(0, s.id.lastIndexOf("-"));
          return sessInstId === "kommo" || activeInstanceIds.has(sessInstId);
        }),
      );

      await deactivateKommoConnection();

      if (user && instanceId) {
        const inst = instances.find((i) => i.id === instanceId);
        await supabasePersistence.saveInstance(
          dataUserId,
          instanceId,
          inst?.name || instanceId,
          inst?.phoneNumber,
          "connected",
        );
      }

      await loadInstances();

      if (onboardingDismissed) {
        finishOnboardingFlow();
        return;
      }

      if (onboardingPhase === "instance" || onboardingPhase === "questions") {
        finishOnboardingFlow();
        return;
      }

      finishOnboardingFlow();
    } catch (error) {
      console.error("Erro ao conectar:", error);
    }
  };

  const handleAddConnection = () => {
    const atChannelLimit =
      plan &&
      plan.channelsLimit > 0 &&
      connections.length >= plan.channelsLimit;
    if (atChannelLimit) {
      if (isConnected) {
        setCurrentView("settings");
        setSettingsSubView("credits");
      } else {
        setShowCreditsFromWelcome(true);
      }
      return;
    }
    setShowQRScanner(true);
  };

  /** Ao activar WhatsApp, desativa Kommo (mantém dados, apenas troca canal ativo). */
  const deactivateKommoConnection = async () => {
    if (!user?.id) return;
    kommoWebhookSyncGenerationRef.current += 1;
    const row = await supabasePersistence.getKommoWebhook(dataUserId);
    if (!row?.secret) {
      setHasKommoWebhook(false);
      setSessions((prev) => prev.filter((s) => !s.id.startsWith("kommo-")));
      setKommoSettingsRefreshNonce((n) => n + 1);
      return;
    }
    await supabasePersistence.upsertKommoWebhook(dataUserId, {
      webhook_url: row.webhook_url,
      secret: row.secret,
      status: "disabled",
    });
    setHasKommoWebhook(false);
    setSessions((prev) => prev.filter((s) => !s.id.startsWith("kommo-")));
    setKommoSettingsRefreshNonce((n) => n + 1);
  };

  /** Ao activar Kommo, desativa instâncias WhatsApp (mantém histórico já salvo). */
  const deactivateWhatsAppConnections = async () => {
    if (!user?.id) return;
    const ids = connections.map((c) => c.id);
    await Promise.all(
      ids.map(async (id) => {
        try {
          await supabasePersistence.setInstanceStatus(dataUserId, id, "disconnected");
        } catch {
          // Não bloqueia a comutação de canal.
        }
      }),
    );
    setConnections((prev) =>
      prev.map((conn) =>
        ids.includes(conn.id) ? { ...conn, status: "inactive" } : conn,
      ),
    );
    setSessions((prev) => prev.filter((s) => s.id.startsWith("kommo-")));
    setIsConnected(true);
  };

  /**
   * O `/restore` pode devolver a instância já em memória e conectada sem novo evento Socket `connected`,
   * pelo que não corre `fetchHistory` pela via do `instance_connected`. Após «Ativar» no Ajustes,
   * solicitamos histórico com retries para alinhar com o arranque (mensagens mais recentes primeiro no handler).
   */
  const scheduleWhatsAppHistoryAfterReconnect = (instanceIdParam: string) => {
    const count = 200;
    const requestHistory = () => {
      whatsappAPI.fetchHistory(instanceIdParam, count).catch((err) => {
        if (import.meta.env.DEV) {
          console.error(
            "Erro ao solicitar histórico após reativação WhatsApp:",
            instanceIdParam,
            err,
          );
        }
      });
    };
    requestHistory();
    setTimeout(requestHistory, 2000);
    setTimeout(requestHistory, 8000);
  };

  const handleReconnectInstance = async (instanceId: string) => {
    try {
      setForceShowWelcome(false);
      setShowQRScanner(false);
      setIsConnected(true);

      // Ao ativar WhatsApp, Kommo deve ficar desativado.
      await deactivateKommoConnection();

      setConnections((prev) =>
        prev.map((conn) =>
          conn.id === instanceId ? { ...conn, status: "connecting" } : conn,
        ),
      );

      await whatsappAPI.restoreSession(instanceId);
      scheduleWhatsAppHistoryAfterReconnect(instanceId);
      if (user?.id) {
        const conn = connections.find((c) => c.id === instanceId);
        await supabasePersistence.saveInstance(
          dataUserId,
          instanceId,
          conn?.name?.trim() || instanceId,
          conn?.phoneNumber,
          "connected",
        );
      }
      // Restaurar pode demorar alguns segundos até o backend ficar "connected".
      await loadInstances();
      await new Promise((resolve) => setTimeout(resolve, 2000));
      const afterFirstRetry = await loadInstances();
      const isActiveAfterRetry = afterFirstRetry.some(
        (c) => c.id === instanceId && c.status === "active",
      );
      if (!isActiveAfterRetry) {
        await new Promise((resolve) => setTimeout(resolve, 4000));
        const afterSecondRetry = await loadInstances();
        const isActive = afterSecondRetry.some(
          (c) => c.id === instanceId && c.status === "active",
        );
        if (!isActive && user?.id) {
          await supabasePersistence.setInstanceStatus(
            dataUserId,
            instanceId,
            "disconnected",
          );
          await loadInstances();
        }
      }
    } catch (e) {
      if (user?.id) {
        await supabasePersistence.setInstanceStatus(dataUserId, instanceId, "disconnected");
      }
      await loadInstances();
      if (import.meta.env.DEV) console.error("Erro ao reconectar:", e);
      publishNotice({
        title: "Não foi possível ativar WhatsApp",
        message:
          "A sessão não pôde ser restaurada agora. Tente novamente em alguns segundos.",
      });
    }
  };

  const handleDeactivateInstance = async (instanceId: string) => {
    if (user?.id) {
      await supabasePersistence.setInstanceStatus(dataUserId, instanceId, "disconnected");
    }

    setSessions((prev) => prev.filter((s) => !s.id.startsWith(instanceId + "-")));
    if (activeSessionId?.startsWith(instanceId + "-")) {
      setActiveSessionId(null);
    }

    setConnections((prev) => {
      const next = prev.map((conn) =>
        conn.id === instanceId ? { ...conn, status: "inactive" as const } : conn,
      );
      const hasEnabled = next.some(
        (c) => c.status === "active" || c.status === "connecting",
      );
      setIsConnected(hasEnabled || hasKommoWebhook);
      return next;
    });
  };

  const handleDeactivateKommo = async () => {
    if (!user?.id) return;
    kommoWebhookSyncGenerationRef.current += 1;
    const row = await supabasePersistence.getKommoWebhook(dataUserId);
    if (!row?.secret) return;

    await supabasePersistence.upsertKommoWebhook(dataUserId, {
      webhook_url: row.webhook_url,
      secret: row.secret,
      status: "disabled",
    });

    setHasKommoWebhook(false);
    setSessions((prev) => prev.filter((s) => !s.id.startsWith("kommo-")));
    if (activeSessionId?.startsWith("kommo-")) {
      setActiveSessionId(null);
    }
    setIsConnected(
      connections.some((c) => c.status === "active" || c.status === "connecting"),
    );
    setKommoSettingsRefreshNonce((n) => n + 1);
  };

  /** Tela inicial / escolha explícita: Kommo como canal principal (desactiva WhatsApp na app). */
  const handleConnectKommo = async () => {
    if (!user?.id) return;
    kommoWebhookSyncGenerationRef.current += 1;
    setForceShowWelcome(false);

    await deactivateWhatsAppConnections();

    const existing = await supabasePersistence.getKommoWebhook(dataUserId);
    const token =
      existing?.secret?.trim() ||
      (typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

    const base =
      (
        import.meta.env.VITE_PUBLIC_WEBHOOK_BASE_URL as
          | string
          | undefined
      )?.trim() ||
      (typeof window !== "undefined" ? window.location.origin : "");

    const webhookUrl =
      existing?.webhook_url?.trim() || `${base}/api/webhooks/kommo/${token}`;
    await supabasePersistence.upsertKommoWebhook(dataUserId, {
      webhook_url: webhookUrl,
      secret: token,
      status: "active",
    });

    const verified = await supabasePersistence.getKommoWebhook(dataUserId);
    setHasKommoWebhook(isKommoWebhookRowActive(verified));
    setKommoConnect({ open: true, webhookUrl });
  };

  /**
   * Ajustes → «Adicionar Kommo CRM»: só gera/guarda URL e secret com status inativo.
   * Não desactiva WhatsApp nem activa o canal CRM até o utilizador clicar em «Ativar».
   * Se o webhook já estiver activo, apenas reabre o modal para copiar a URL.
   */
  const handlePrepareKommoWebhook = async () => {
    if (!user?.id) return;
    kommoWebhookSyncGenerationRef.current += 1;
    setForceShowWelcome(false);

    const existing = await supabasePersistence.getKommoWebhook(dataUserId);
    const existingSt = (existing?.status || "").toLowerCase();
    if (existing?.webhook_url?.trim() && existingSt === "active") {
      setKommoConnect({
        open: true,
        webhookUrl: existing.webhook_url.trim(),
      });
      return;
    }

    const secret =
      existing?.secret?.trim() ||
      (typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

    const base =
      (
        import.meta.env.VITE_PUBLIC_WEBHOOK_BASE_URL as
          | string
          | undefined
      )?.trim() ||
      (typeof window !== "undefined" ? window.location.origin : "");

    const webhookUrl =
      existing?.webhook_url?.trim() || `${base}/api/webhooks/kommo/${secret}`;

    await supabasePersistence.upsertKommoWebhook(dataUserId, {
      webhook_url: webhookUrl,
      secret,
      status: "disabled",
    });

    const verified = await supabasePersistence.getKommoWebhook(dataUserId);
    setHasKommoWebhook(isKommoWebhookRowActive(verified));
    setKommoSettingsRefreshNonce((n) => n + 1);
    setKommoConnect({ open: true, webhookUrl });
  };

  /** Ajustes → «Ativar» no cartão Kommo: CRM passa a ser o canal principal; WhatsApp só desactivado aqui. */
  const handleActivateKommoChannel = async () => {
    if (!user?.id) return;
    kommoWebhookSyncGenerationRef.current += 1;
    try {
      const row = await supabasePersistence.getKommoWebhook(dataUserId);
      if (!row?.secret?.trim() || !row?.webhook_url?.trim()) {
        publishNotice({
          title: "Kommo CRM",
          message:
            "Gere primeiro o webhook com «+ Adicionar Kommo CRM» antes de activar o canal.",
        });
        return;
      }

      await deactivateWhatsAppConnections();

      await supabasePersistence.upsertKommoWebhook(dataUserId, {
        webhook_url: row.webhook_url,
        secret: row.secret,
        status: "active",
      });

      const verified = await supabasePersistence.getKommoWebhook(dataUserId);
      setHasKommoWebhook(isKommoWebhookRowActive(verified));
      setIsConnected(true);
      setKommoSettingsRefreshNonce((n) => n + 1);
      await loadInstances();

      kommoLeadsSyncSessionRef.current = false;
      const syncResult = await resumeKommoLeadsSyncUntilDone();
      if (syncResult.ok && dataUserId) {
        const dbSessions = await supabasePersistence.getConversations(dataUserId, {
          includeAggregates: true,
          limit: 1000,
        });
        if (dbSessions.length > 0) {
          const allowedIds = buildAllowedInstanceIds(
            connectionsSnapshotRef.current,
            true,
          );
          setSessions((prev) =>
            mergeDbSessionsIntoState(prev, dbSessions, allowedIds),
          );
          setInstanceIdsWithSessions((prev) => new Set(prev).add("kommo"));
        }
      }

      if (syncResult.completed || syncResult.skipped) {
        publishNotice({
          title: "Kommo CRM",
          message:
            syncResult.message ||
            `Canal activo. Importação de leads concluída (${syncResult.totalSynced ?? 0} leads).`,
        });
      } else if (syncResult.ok) {
        publishNotice({
          title: "Kommo CRM",
          message:
            syncResult.message ||
            `Canal activo. Importação em progresso (${syncResult.totalSynced ?? 0} leads até agora).`,
        });
      } else if (syncResult.error) {
        publishNotice({
          title: "Kommo CRM",
          message: `Canal activo. Importação de leads: ${syncResult.error}`,
        });
      }
    } catch (e) {
      if (import.meta.env.DEV) console.error(e);
      publishNotice({
        title: "Kommo CRM",
        message: "Não foi possível activar o Kommo CRM. Tente novamente.",
      });
    }
  };

  const handleInitialCriteriaSave = async (
    criteria: CriteriaConfig,
    generatedPrompt?: string,
  ) => {
    const targetId = newConnectedInstanceId || connections[0]?.id;
    if (targetId) {
      updateInstanceCriteria(targetId, criteria, generatedPrompt);
    }

    if (onboardingPhase === "questions") {
      advanceToInstanceOnboarding();
      return;
    }

    if (onboardingPhase === "criteria") {
      finishOnboardingFlow();
      void refreshCriteriaFromSupabase();
      return;
    }

    finishOnboardingFlow();
    void refreshCriteriaFromSupabase();
  };

  const handleSkipCriteriaSetup = () => {
    enterAppFromOnboarding();
    setCurrentView("dashboard");
  };

  const handleDismissQuestionsOnboarding = () => {
    enterAppFromOnboarding();
  };

  const handleBackToConnectionSelection = () => {
    enterAppFromOnboarding();
  };

  const handleCompleteInstanceOnboarding = () => {
    setInstanceOnboardingDismissed(true);
    setShowQRScanner(false);
    finishOnboardingFlow();
  };

  const handleDisconnectInstance = async (id: string) => {
    try {
      try {
        await whatsappAPI.deleteInstance(id);
      } catch (apiError) {
        // Instância pode não estar em memória no backend (ex.: servidor reiniciou) → 404 é esperado
        if (import.meta.env.DEV) {
          console.warn("Backend deleteInstance falhou (pode ser 404):", apiError);
        }
      }

      if (user) {
        await supabasePersistence.purgeWorkspaceInstanceData(dataUserId, id);
      }

      setSessions((prev) => prev.filter((s) => !s.id.startsWith(id + "-")));
      setConnections((prev) => prev.filter((c) => c.id !== id));
      if (activeSessionId?.startsWith(id + "-")) {
        setActiveSessionId(null);
      }

      setInstanceCriteria((prev) => {
        const next = new Map(prev);
        next.delete(id);
        return next;
      });

      const updatedConnections = await loadInstances();
      if (
        updatedConnections.length === 0 ||
        !updatedConnections.some((c) => c.status === "active")
      ) {
        setIsConnected(Boolean(hasKommoWebhook));
      }
    } catch (error) {
      if (import.meta.env.DEV) {
        console.error("Erro ao remover instância:", error);
      }
      await loadInstances();
      const msg =
        error instanceof Error
          ? error.message
          : "Erro ao remover conexão. Tente novamente.";
      throw new Error(msg);
    }
  };

  const updateSessionPrompt = (sessionId: string, newPrompt: string) => {
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId ? { ...s, customPrompt: newPrompt } : s,
      ),
    );
  };

  const updateSessionCriteria = (
    sessionId: string,
    criteria: CriteriaConfig,
    generatedPrompt?: string,
  ) => {
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              criteriaConfig: criteria,
              // Se tiver prompt gerado, atualizar o customPrompt da sessão
              customPrompt: generatedPrompt || s.customPrompt,
            }
          : s,
      ),
    );
  };

  const updateInstanceCriteria = (
    instanceId: string,
    criteria: CriteriaConfig,
    generatedPrompt?: string,
  ) => {
    setInstanceCriteria((prev) => {
      const newMap = new Map(prev);
      newMap.set(instanceId, criteria);
      return newMap;
    });

    setSessions((prev) =>
      prev.map((s) => {
        if (s.id.startsWith(instanceId + "-")) {
          return {
            ...s,
            criteriaConfig: criteria,
            customPrompt: generatedPrompt ?? s.customPrompt,
          };
        }
        return s;
      }),
    );
  };

  const refreshCriteriaFromSupabase = useCallback(async () => {
    if (!user?.id) return;
    const map = await supabasePersistence.getCriteria(dataUserId);
    setInstanceCriteria(map);
    const cfgByInstance = Array.from(map.entries());
    setSessions((prev) =>
      prev.map((s) => {
        const dash = s.id.indexOf("-");
        if (dash <= 0) return s;
        const instId = s.id.slice(0, dash);
        const row = cfgByInstance.find(([id]) => id === instId);
        if (!row) return s;
        const [, criteria] = row;
        return {
          ...s,
          criteriaConfig: criteria,
        };
      }),
    );
  }, [user?.id]);

  const handleSaveHeatmapAnalysis = (
    sessionId: string,
    heatmap: HeatmapAnalysis,
    session?: ChatSession,
    options?: { skipKommoNote?: boolean },
  ) => {
    const targetSession = session || sessions.find((s) => s.id === sessionId);
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id === sessionId) {
          const newHeatmapHistory = s.heatmapHistory || [];
          return {
            ...s,
            heatmapHistory: [
              {
                id: Date.now().toString(),
                timestamp: new Date().toLocaleString("pt-BR"),
                analysis: heatmap,
              },
              ...newHeatmapHistory,
            ],
          };
        }
        return s;
      }),
    );
    if (user?.id) {
      const persist = () =>
        supabasePersistence.saveHeatmap(dataUserId, sessionId, heatmap, session ?? targetSession).catch((err) =>
          console.error("Erro ao salvar heatmap no Supabase:", err),
        );
      if (session) {
        supabasePersistence.upsertConversation(dataUserId, session).then(() => persist());
      } else {
        persist();
      }
    }

    if (targetSession && !options?.skipKommoNote) {
      void publishAnalysisToKommoNote({
        userId: dataUserId,
        userEmail: user?.email,
        session: targetSession,
        heatmap,
      }).catch((err) => {
        if (import.meta.env.DEV) {
          console.warn("Falha ao enviar heatmap para nota do Kommo:", err);
        }
      });
    }
  };

  const handleSaveAnalysis = (
    sessionId: string,
    analysis: AnalysisEntry,
    session?: ChatSession,
    options?: { skipKommoNote?: boolean },
  ) => {
    const targetSession = session || sessions.find((s) => s.id === sessionId);
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              analysisHistory: s.analysisHistory.some((h) => h.id === analysis.id)
                ? s.analysisHistory
                : [analysis, ...s.analysisHistory],
            }
          : s,
      ),
    );
    if (user?.id) {
      const payload = { id: analysis.id, timestamp: analysis.timestamp, promptUsed: analysis.promptUsed, result: analysis.result };
      const persist = () =>
        supabasePersistence.saveAnalysis(dataUserId, sessionId, payload, session ?? targetSession).catch((err) =>
          console.error("Erro ao salvar análise no Supabase:", err),
        );
      if (session) {
        supabasePersistence.upsertConversation(dataUserId, session).then(() => persist());
      } else {
        persist();
      }
    }

    // O fluxo de Heatmap já publica webhook próprio (com payload completo),
    // evitando envio duplicado aqui.
    if (
      analysis.promptUsed === "Análise Heatmap Score" ||
      analysis.promptUsed === "Análise Kommo Widget (nota CRM)"
    ) {
      return;
    }
    if (targetSession && !options?.skipKommoNote) {
      void publishAnalysisToKommoNote({
        userId: dataUserId,
        userEmail: user?.email,
        session: targetSession,
        analysis,
      }).catch((err) => {
        if (import.meta.env.DEV) {
          console.warn("Falha ao enviar analise para nota do Kommo:", err);
        }
      });
    }
  };

  const handleInjectMessage = (sessionId: string, message: Message) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id === sessionId) {
          const nextMessages = trimSessionMessages([...s.messages, message]);
          return {
            ...s,
            messages: nextMessages,
            lastMessage: message.text,
            timestamp: message.timestamp,
          };
        }
        return s;
      }),
    );
  };

  const handleMarkAsSale = async (sessionId: string, markedAsSale: boolean) => {
    const session = sessions.find((s) => s.id === sessionId);
    if (!session) return;

    if (!markedAsSale) {
      const updatedSession: ChatSession = {
        ...session,
        markedAsSale: false,
        saleCompletedAt: null,
      };

      setSessions((prev) =>
        prev.map((s) => (s.id === sessionId ? updatedSession : s)),
      );

      if (!user?.id) return;

      try {
        await supabasePersistence.unmarkConversationAsSale(dataUserId, session);
      } catch (error) {
        console.error("Erro ao desmarcar venda no Supabase:", error);
        publishNotice({
          title: "Venda",
          message: "Não foi possível desmarcar a venda no banco. Tente novamente.",
        });
      }
      return;
    }

    const saleCompletedAt = supabasePersistence.formatSaleCompletedAtPtBr();
    const updatedSession: ChatSession = {
      ...session,
      markedAsSale: true,
      saleCompletedAt,
    };

    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? updatedSession : s)),
    );

    if (!user?.id) return;

    try {
      await supabasePersistence.markConversationAsSale(dataUserId, updatedSession);

      if (isKommoSession(updatedSession)) {
        const noteResult = await publishSaleCompletedToKommoNote({
          userId: dataUserId,
          userEmail: user.email,
          session: updatedSession,
          saleCompletedAt,
        }).catch((error) => {
          console.error("Erro ao publicar nota de venda no Kommo:", error);
          return {
            ok: false,
            errorMessage: "Falha de rede ao criar nota no Kommo.",
          };
        });

        if (noteResult.ok) {
          setKommoNotesReloadNonce((prev) => prev + 1);
        } else {
          publishNotice({
            title: "Venda concluída",
            message:
              noteResult.errorMessage ||
              "A venda foi salva, mas não foi possível criar a nota no Kommo. Verifique a conexão OAuth do CRM.",
          });
        }
      }
    } catch (error) {
      console.error("Erro ao persistir venda concluída no Supabase:", error);
      publishNotice({
        title: "Venda concluída",
        message:
          "A venda foi marcada na tela, mas não foi possível salvar no banco. Tente novamente.",
      });
    }
  };

  /** Refaz a busca da foto de perfil quando a imagem falha (ex.: URL expirada). */
  const handleProfilePictureError = (sessionId: string) => {
    const session = sessions.find((s) => s.id === sessionId);
    if (!session?.contactJid) return;
    const retryKey = `${sessionId}|${session.contactJid}`;
    const now = Date.now();
    const lastRetryAt = profilePictureRetryMsRef.current.get(retryKey) || 0;
    if (now - lastRetryAt < 10 * 60 * 1000) return;
    profilePictureRetryMsRef.current.set(retryKey, now);
    const dash = sessionId.lastIndexOf("-");
    if (dash <= 0) return;
    const instanceId = sessionId.substring(0, dash);
    whatsappAPI
      .getProfilePicture(instanceId, session.contactJid, false)
      .then((url) => {
        if (url) {
          setSessions((prev) =>
            prev.map((s) =>
              s.id === sessionId ? { ...s, profilePicture: url } : s,
            ),
          );
        }
      })
      .catch(() => {});
  };

  /** Carrega mais 500 mensagens (mais antigas) para a conversa; usado por "Ver mais" / "Carregar mais 500". */
  const loadMoreMessages = async (sessionId: string, beforeTimestamp: number) => {
    if (!user?.id) return;
    setMessagesLoadingSessionId(sessionId);
    try {
      const { messages: newMessages, hasMore } = await supabasePersistence.getMessagesForConversation(
        dataUserId,
        sessionId,
        { before: beforeTimestamp, limit: supabasePersistence.MESSAGES_PAGE_SIZE },
      );
      setSessions((prev) =>
        prev.map((s) =>
          s.id === sessionId
            ? { ...s, messages: [...newMessages, ...s.messages], messagesHasMore: hasMore }
            : s,
        ),
      );
    } catch (err) {
      console.error("Erro ao carregar mais mensagens:", err);
    } finally {
      setMessagesLoadingSessionId(null);
    }
  };

  /** Carrega TODO o histórico da sessão para análises de IA que exigem contexto completo. */
  const loadCompleteSessionMessages = useCallback(
    async (sessionId: string): Promise<Message[]> => {
      if (!user?.id) {
        const current = sessions.find((s) => s.id === sessionId);
        return current?.messages || [];
      }

      const pageSize = supabasePersistence.MESSAGES_PAGE_SIZE;
      let before: number | undefined;
      let hasMore = true;
      let guard = 0;
      let fullHistory: Message[] = [];

      while (hasMore && guard < 200) {
        const { messages, hasMore: nextHasMore } =
          await supabasePersistence.getMessagesForConversation(dataUserId, sessionId, {
            before,
            limit: pageSize,
          });
        if (!messages.length) break;

        if (!before) {
          fullHistory = messages;
        } else {
          fullHistory = [...messages, ...fullHistory];
        }

        const oldest = messages[0]?.rawTimestamp;
        if (!oldest || !Number.isFinite(oldest)) break;

        before = oldest;
        hasMore = nextHasMore;
        guard += 1;
      }

      const current = sessions.find((s) => s.id === sessionId);
      const merged = [...(current?.messages || []), ...fullHistory];
      const dedup = new Map<string, Message>();
      for (const m of merged) {
        const key = `${m.sender}|${m.rawTimestamp || 0}|${m.text}`;
        dedup.set(key, m);
      }

      return Array.from(dedup.values()).sort(
        (a, b) => (a.rawTimestamp || 0) - (b.rawTimestamp || 0),
      );
    },
    [user?.id, sessions],
  );

  const handleSaveSalesScript = (sessionId: string, script: SalesScript) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id === sessionId) {
          const newScriptHistory = s.salesScriptHistory || [];
          return {
            ...s,
            salesScriptHistory: [
              {
                id: Date.now().toString(),
                timestamp: new Date().toLocaleString("pt-BR"),
                script,
              },
              ...newScriptHistory,
            ],
          };
        }
        return s;
      }),
    );
  };

  const handleSelectSession = (nextSessionId: string) => {
    const selectedSession = sessions.find((s) => s.id === nextSessionId) || null;
    const canonicalId = selectedSession
      ? canonicalKommoSessionId(selectedSession)
      : nextSessionId;
    setActiveSessionId(canonicalId);
    if (selectedSession && isKommoSession(selectedSession)) {
      setKommoNotesReloadNonce((prev) => prev + 1);
    }
    const keptHydrated = new Set<string>([canonicalId]);
    hydratedSessionMessagesRef.current = keptHydrated;
    setSessions((prev) =>
      prev.map((s) => {
        if (canonicalKommoSessionId(s) === canonicalId || s.id === canonicalId) return s;
        if (!s.messages || s.messages.length === 0) return s;
        return { ...s, messages: [], messagesHasMore: true };
      }),
    );
  };

  const activeSession =
    sessions.find(
      (s) =>
        s.id === activeSessionId ||
        canonicalKommoSessionId(s) === activeSessionId,
    ) || null;

  // Kommo: mostrar no histórico central apenas notas do CRM (sem mensagens de conversa).
  useEffect(() => {
    if (!user?.id) return;
    if (!activeSession || !isKommoSession(activeSession)) return;
    const leadId = extractNormalizedKommoLeadId(activeSession);
    if (!leadId) return;

    const sessionId = canonicalKommoSessionId(activeSession);
    let cancelled = false;
    setMessagesLoadingSessionId(sessionId);

    void (async () => {
      const noteMessages = await fetchKommoLeadNotesAsMessages(
        leadId,
        activeSession.contactName,
      );
      if (cancelled) return;
      setSessions((prev) =>
        prev.map((s) => {
          if (canonicalKommoSessionId(s) !== sessionId) return s;
          const last = noteMessages[noteMessages.length - 1];
          return {
            ...s,
            id: sessionId,
            messages: noteMessages,
            messagesHasMore: false,
            lastMessage: last?.text ?? s.lastMessage,
            lastMessageTimestamp: last?.rawTimestamp ?? s.lastMessageTimestamp,
            timestamp: last
              ? new Date(last.rawTimestamp || Date.now()).toLocaleTimeString("pt-BR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })
              : s.timestamp,
          };
        }),
      );
    })()
      .catch((error) => {
        if (import.meta.env.DEV) {
          console.warn("[coachpro-kommo] Falha ao carregar notas no clique:", {
            sessionId,
            leadId,
            error,
          });
        }
      })
      .finally(() => {
        if (!cancelled) setMessagesLoadingSessionId((current) => (current === sessionId ? null : current));
      });

    return () => {
      cancelled = true;
    };
  }, [activeSessionId, user?.id, kommoNotesReloadNonce]);

  // Exibir conversas persistidas (Supabase/cache); não ocultar por backend temporariamente offline
  const displayedSessions = React.useMemo(() => {
    const allowedIds = buildAllowedInstanceIds(connections, hasKommoWebhook);
    const uniqueById = new Map<string, ChatSession>();
    for (const session of sessions) {
      if (!isValidLeadSessionForDisplay(session)) continue;
      if (!isSessionInAllowedInstances(session, allowedIds)) continue;
      uniqueById.set(session.id, session);
    }
    return [...uniqueById.values()]
      .sort((a, b) => (b.lastMessageTimestamp || 0) - (a.lastMessageTimestamp || 0))
      .slice(0, MAX_DISPLAYED_CONVERSATIONS);
  }, [sessions, connections, hasKommoWebhook]);

  const activeDisplayedSession =
    activeSessionId
      ? displayedSessions.find(
          (s) =>
            s.id === activeSessionId ||
            canonicalKommoSessionId(s) === activeSessionId,
        ) || null
      : null;
  const activeDisplayedSessionId = activeDisplayedSession?.id || null;
  const activeDisplayedMessagesLength = activeDisplayedSession?.messages.length || 0;

  useEffect(() => {
    if (!user?.id || !activeDisplayedSession) return;
    if (isKommoSession(activeDisplayedSession)) return;
    if (activeDisplayedMessagesLength > 0) return;
    const sessionId = activeDisplayedSessionId;
    if (!sessionId) return;
    if (hydratedSessionMessagesRef.current.has(sessionId)) return;
    hydratedSessionMessagesRef.current.add(sessionId);

    let cancelled = false;
    setMessagesLoadingSessionId(sessionId);
    void supabasePersistence
      .getMessagesForConversation(dataUserId, sessionId, {
        limit: supabasePersistence.MESSAGES_PAGE_SIZE,
      })
      .then(({ messages, hasMore }) => {
        if (cancelled) return;
        setSessions((prev) =>
          prev.map((s) =>
            s.id === sessionId
              ? { ...s, messages: trimSessionMessages(messages), messagesHasMore: hasMore }
              : s,
          ),
        );
      })
      .catch((err) => {
        hydratedSessionMessagesRef.current.delete(sessionId);
        if (import.meta.env.DEV) {
          console.warn("Falha ao hidratar mensagens da sessão ativa:", err);
        }
      })
      .finally(() => {
        if (!cancelled) setMessagesLoadingSessionId(null);
      });

    return () => {
      cancelled = true;
    };
  }, [user?.id, activeDisplayedSessionId, activeDisplayedMessagesLength]);

  // Dashboard: deduplica leads Kommo; usa sessões visíveis (memória + Supabase).
  const dashboardSessions = React.useMemo(
    () => {
      const deduped = new Map<string, ChatSession>();
      for (const session of displayedSessions) {
        if (!isKommoSession(session)) {
          deduped.set(session.id, session);
          continue;
        }
        const leadKey = extractKommoLeadKey(session);
        const key = leadKey
          ? `kommo-lead:${leadKey}`
          : canonicalKommoSessionId(session);
        const existing = deduped.get(key);
        if (!existing) {
          deduped.set(key, {
            ...session,
            id: canonicalKommoSessionId(session),
          });
          continue;
        }
        deduped.set(key, mergeKommoSessionsForDashboard(existing, session));
      }
      return Array.from(deduped.values());
    },
    [displayedSessions],
  );

  // Kommo: GET /api/kommo/leads/:id/messages desativado.
  // O histórico permanece vindo pelos eventos já salvos no sistema.

  const isHistoryLoading = Object.values(historyLoadingByInstance).some(Boolean);

  /** Popup de autenticação para o widget Kommo (envia JWT ao opener; antes do loading/login). */
  const kommoBridgePath =
    window.location.pathname.replace(/\/$/, "") === "/kommo-widget-bridge";
  if (kommoBridgePath) {
    return <KommoWidgetBridgePage />;
  }

  // Tela de carregamento inicial
  if (authLoading && !user && !isRecoveryMode) {
    return <LoadingScreen />;
  }

  // Verificar se é rota de embed do dashboard (pública, sem autenticação)
  const embedMatch = window.location.pathname.match(/\/embed\/dashboard\/([a-f0-9]{32})/);
  if (embedMatch && embedMatch[1]) {
    return <EmbedDashboardPage token={embedMatch[1]} />;
  }

  // Tela de nova senha (após clicar no link do email)
  if (isRecoveryMode) {
    return (
      <NewPassword
        loading={authLoading}
        error={authError}
        onUpdatePassword={updatePassword}
        onClearError={clearError}
        onNavigateToLogin={() => {
          clearRecoveryMode();
          setAuthPage("login");
        }}
      />
    );
  }

  // Telas de autenticação
  if (!user) {
    if (authPage === "register") {
      const subscriptionSuccess = new URLSearchParams(window.location.search).get("subscription") === "success";
      return (
        <Register
          loading={authLoading}
          error={authError}
          onSignUp={signUp}
          onClearError={clearError}
          onNavigateToLogin={() => setAuthPage("login")}
          subscriptionSuccess={subscriptionSuccess}
        />
      );
    }

    if (authPage === "reset") {
      return (
        <ResetPassword
          loading={authLoading}
          error={authError}
          onResetPassword={resetPassword}
          onClearError={clearError}
          onNavigateToLogin={() => setAuthPage("login")}
        />
      );
    }

    const loginRedirect =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("redirect")?.trim()
        : undefined;

    return (
      <Login
        loading={authLoading}
        error={authError}
        onSignIn={signIn}
        onClearError={clearError}
        onNavigateToRegister={() => setAuthPage("register")}
        onNavigateToReset={() => setAuthPage("reset")}
        redirectAfterLogin={loginRedirect || undefined}
      />
    );
  }

  // Paywall: usuário logado sem plano ativo não acessa o app (membros usam plano do owner)
  if (user && account?.status === "disabled") {
    return (
      <PaywallScreen
        userName={user.name || user.email || "Usuário"}
        onLogout={handleLogout}
        title="Conta desativada"
        message="O administrador desativou o seu acesso. Contacte o responsável pela conta."
        showCheckout={false}
      />
    );
  }

  if (user && (accountLoading || !account)) {
    return <LoadingScreen />;
  }

  // Paywall: usuário logado sem plano ativo não acessa o app
  if (user && !planLoading && plan && !plan.hasPlan) {
    return (
      <PaywallScreen
        userName={user.name || user.email || "Usuário"}
        onLogout={handleLogout}
      />
    );
  }

  // Limite de canais (fluxo Welcome sem MainLayout): upgrade visível
  if (showCreditsFromWelcome && user && plan) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-900 p-4 md:p-8">
        <div className="max-w-3xl mx-auto">
          <button
            type="button"
            onClick={() => setShowCreditsFromWelcome(false)}
            className="mb-6 text-emerald-600 dark:text-emerald-400 font-semibold hover:underline focus:outline-none focus:ring-2 focus:ring-emerald-500 rounded"
            aria-label="Voltar à tela inicial"
          >
            ← Voltar
          </button>
          <CreditsPage
            plan={plan}
            connectionsCount={connections.length}
            onRefresh={refreshPlan}
            planLoading={planLoading}
          />
        </div>
      </div>
    );
  }

  // Tela de Conexão QR Code
  if (showQRScanner) {
    return (
      <QRCodeScanner
        onConnect={handleConnectWhatsApp}
        onCancel={() => setShowQRScanner(false)}
      />
    );
  }

  // Tela de carregamento enquanto verifica instâncias e onboarding
  if (loadingConnections || !onboardingReady || accountLoading) {
    return <LoadingScreen />;
  }

  // Modal de configuração de critérios após conectar CRM/WhatsApp
  if (showCriteriaSetup) {
    if (!user?.id) return <LoadingScreen />;
    const targetInstanceId =
      newConnectedInstanceId ||
      connections[0]?.id ||
      (hasKommoWebhook ? "kommo" : null) ||
      WORKSPACE_CRITERIA_FLOW_ID;

    const isQuestionsOnboarding = onboardingPhase === "questions";
    const isCriteriaOnboarding = onboardingPhase === "criteria";

    return (
      <DashboardCriteriaEditFlow
        userId={dataUserId}
        instanceId={targetInstanceId}
        open
        requireAllAnswers={isQuestionsOnboarding}
        skipCriteriaStage={isQuestionsOnboarding}
        saveProgressOnClose
        overallProgress={
          isCriteriaOnboarding
            ? { step: 3, total: 3 }
            : isQuestionsOnboarding
              ? { step: 1, total: 3 }
              : undefined
        }
        onClose={handleDismissQuestionsOnboarding}
        onSaved={({ criteria, generatedPrompt }) => {
          void handleInitialCriteriaSave(criteria, generatedPrompt);
        }}
      />
    );
  }

  const kommoWebhookOverlay =
    user != null ? (
      <KommoWebhookModal
        open={kommoConnect.open}
        webhookUrl={kommoConnect.webhookUrl}
        onClose={() => setKommoConnect({ open: false, webhookUrl: "" })}
        onProceed={async () => {
          setKommoConnect({ open: false, webhookUrl: "" });
          try {
            if (user?.id) {
              const row = await supabasePersistence.getKommoWebhook(dataUserId);
              setHasKommoWebhook(isKommoWebhookRowActive(row));
              await supabasePersistence.syncKommoInstanceRecord(dataUserId);
            }

            await loadInstances();

            if (onboardingDismissed) {
              finishOnboardingFlow();
              return;
            }

            if (onboardingPhase === "instance") {
              finishOnboardingFlow();
              return;
            }

            finishOnboardingFlow();
          } catch {
            publishNotice({
              title: "Erro ao continuar",
              message:
                "Não foi possível verificar os critérios salvos. A sessão será aberta mesmo assim.",
            });
            finishOnboardingFlow();
          }
        }}
      />
    ) : null;

  // Tela de conexão de instância (após critérios no 1º login)
  if (onboardingPhase === "instance") {
    return (
      <>
        <WelcomeScreen
          userName={user.name}
          onLogout={handleLogout}
          onConnect={handleAddConnection}
          onConnectKommo={handleConnectKommo}
          advanceLabel="Avançar"
          stepLabel="Etapa 2 de 3"
          onSkip={handleCompleteInstanceOnboarding}
        />
        {kommoWebhookOverlay}
      </>
    );
  }

  // Dashboard Principal
  return (
    <>
      {kommoWebhookOverlay}
      <MainLayout
      userId={dataUserId}
      sessions={displayedSessions}
      activeSessionId={activeSessionId}
      onSelectSession={handleSelectSession}
      userName={user.name}
      onLogout={handleLogout}
      onUpdateSessionPrompt={updateSessionPrompt}
      onAddConnection={handleAddConnection}
      connections={connections}
      onDisconnectInstance={handleDisconnectInstance}
      currentView={currentView}
      onViewChange={(view) => {
        if (view === "settings") setSettingsSubView("main");
        setCurrentView(view);
      }}
      instanceCriteria={instanceCriteria}
      onUpdateInstanceCriteria={updateInstanceCriteria}
      settingsSubView={settingsSubView}
      onOpenCredits={() => {
        setCurrentView("settings");
        setSettingsSubView("credits");
      }}
      onBackFromCredits={() => setSettingsSubView("main")}
      onProfilePictureError={handleProfilePictureError}
      historyLoading={isHistoryLoading}
      totalSessionCount={totalSessionCount}
      showChats={canAccount("can_view_sessions")}
      showDashboard={canAccount("can_view_dashboard")}
      showKanban={canAccount("can_view_sessions")}
      showSettings
    >
      {currentView === "kanban" ? (
        <KanbanBoard userId={dataUserId ?? ""} />
      ) : currentView === "dashboard" ? (
        <Dashboard
          userId={dataUserId}
          userName={user?.name}
          sessions={dashboardSessions}
          connections={connections}
          hasKommoWebhook={hasKommoWebhook}
          onRenameConnection={handleRenameConnection}
          onDisconnectInstance={handleDisconnectInstance}
          onReconnect={handleReconnectInstance}
          onCriteriaAnswersSaved={refreshCriteriaFromSupabase}
          onLogout={handleLogout}
        />
      ) : currentView === "settings" ? (
        settingsSubView === "credits" ? (
          <CreditsPage
            plan={plan}
            connectionsCount={connections.length}
            onRefresh={refreshPlan}
            planLoading={planLoading}
          />
        ) : (
          <SettingsPanel
            userId={dataUserId}
            connections={connections}
            onAddWhatsAppConnection={handleAddConnection}
            onPrepareKommoWebhook={handlePrepareKommoWebhook}
            onActivateKommoChannel={handleActivateKommoChannel}
            kommoSettingsRefreshNonce={kommoSettingsRefreshNonce}
            onDisconnectInstance={handleDisconnectInstance}
            onReconnect={handleReconnectInstance}
            onDeactivateInstance={handleDeactivateInstance}
            onDeactivateKommo={handleDeactivateKommo}
            instanceCriteria={instanceCriteria}
            onUpdateInstanceCriteria={updateInstanceCriteria}
            onCriteriaAnswersSaved={refreshCriteriaFromSupabase}
            plan={plan}
            planLoading={planLoading}
            onRefreshPlan={refreshPlan}
            onOpenCredits={() => {
              setCurrentView("settings");
              setSettingsSubView("credits");
            }}
            onLogout={handleLogout}
            onKommoWebhookRemoved={() => {
              setHasKommoWebhook(false);
              setKommoSettingsRefreshNonce((n) => n + 1);
              const hasActiveWhatsapp = connections.some((c) => c.status === "active");
              if (!hasActiveWhatsapp) {
                setIsConnected(false);
              }
            }}
            canAccess={canAccount}
          />
        )
      ) : (
        <ChatWindow
          session={activeSession}
          connections={connections}
          userId={dataUserId}
          userEmail={user?.email}
          rightPanel={
            currentView === "settings" && settingsSubView === "credits" ? (
              <CreditsPage
                plan={plan}
                connectionsCount={connections.length}
                onRefresh={refreshPlan}
                planLoading={planLoading}
              />
            ) :             currentView === "settings" ? (
              <SettingsPanel
                userId={dataUserId}
                connections={connections}
                onAddWhatsAppConnection={handleAddConnection}
                onPrepareKommoWebhook={handlePrepareKommoWebhook}
                onActivateKommoChannel={handleActivateKommoChannel}
                kommoSettingsRefreshNonce={kommoSettingsRefreshNonce}
                onDisconnectInstance={handleDisconnectInstance}
                onReconnect={handleReconnectInstance}
                onDeactivateInstance={handleDeactivateInstance}
                onDeactivateKommo={handleDeactivateKommo}
                instanceCriteria={instanceCriteria}
                onUpdateInstanceCriteria={updateInstanceCriteria}
                onCriteriaAnswersSaved={refreshCriteriaFromSupabase}
                onOpenCredits={() => {
                  setCurrentView("settings");
                  setSettingsSubView("credits");
                }}
                onLogout={handleLogout}
                onKommoWebhookRemoved={() => {
                  setHasKommoWebhook(false);
                  setKommoSettingsRefreshNonce((n) => n + 1);
                  const hasActiveWhatsapp = connections.some((c) => c.status === "active");
                  if (!hasActiveWhatsapp) {
                    setIsConnected(false);
                  }
                }}
                canAccess={canAccount}
              />
            ) : undefined
          }
          onUpdateSessionPrompt={updateSessionPrompt}
          onUpdateSessionCriteria={updateSessionCriteria}
          onSaveAnalysis={handleSaveAnalysis}
          onSaveHeatmap={handleSaveHeatmapAnalysis}
          onInjectMessage={handleInjectMessage}
          onMarkAsSale={handleMarkAsSale}
          onSaveSalesScript={handleSaveSalesScript}
          instanceCriteria={instanceCriteria}
          plan={plan}
          canAnalyze={effectiveCanAnalyze}
          onIncrementUsage={async (params) => {
            await incrementAnalysisUsage(params);
            refreshPlan();
          }}
          onFetchHistory={async (instanceId) => {
            await whatsappAPI.fetchHistory(instanceId);
          }}
          onProfilePictureError={handleProfilePictureError}
          messagesLoading={
            !!activeSession &&
            !!messagesLoadingSessionId &&
            (messagesLoadingSessionId === activeSession.id ||
              messagesLoadingSessionId === canonicalKommoSessionId(activeSession))
          }
          onLoadMoreMessages={loadMoreMessages}
          onGetCompleteSessionMessages={loadCompleteSessionMessages}
        />
      )}
    </MainLayout>
    </>
  );
};

export default App;
