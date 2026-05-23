import { createClient } from "@supabase/supabase-js";
import crypto from "crypto";

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

const supabaseAdmin = supabaseUrl && supabaseServiceKey 
  ? createClient(supabaseUrl, supabaseServiceKey) 
  : null;

export async function ensureDashboardSharesTable() {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");

  // Check if table exists, if not create it
  const { data: tables } = await supabaseAdmin
    .from("information_schema.tables")
    .select("table_name")
    .eq("table_schema", "public")
    .eq("table_name", "dashboard_shares");

  if (!tables || tables.length === 0) {
    // Create the table using raw SQL
    const { error } = await supabaseAdmin.rpc("exec_sql", {
      sql: `
        CREATE TABLE IF NOT EXISTS public.dashboard_shares (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
          embed_token VARCHAR(32) NOT NULL UNIQUE,
          is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
          expires_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT (NOW() + INTERVAL '90 days'),
          created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_dashboard_shares_user_id ON public.dashboard_shares(user_id);
        CREATE INDEX IF NOT EXISTS idx_dashboard_shares_token ON public.dashboard_shares(embed_token);
        ALTER TABLE public.dashboard_shares ENABLE ROW LEVEL SECURITY;
      `
    });

    if (error) console.error("Erro ao criar tabela:", error);
  }
}

export async function generateEmbedLink(userId: string) {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");

  const embedToken = crypto.randomBytes(16).toString("hex");
  
  const { data, error } = await supabaseAdmin
    .from("dashboard_shares")
    .insert([
      {
        user_id: userId,
        embed_token: embedToken,
        is_enabled: true,
        expires_at: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(),
      },
    ])
    .select()
    .single();

  if (error) throw error;
  return data;
}

export async function getEmbedLink(userId: string) {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");

  const { data, error } = await supabaseAdmin
    .from("dashboard_shares")
    .select("*")
    .eq("user_id", userId)
    .eq("is_enabled", true)
    .gt("expires_at", new Date().toISOString())
    .single();

  if (error && error.code !== "PGRST116") throw error;
  return data || null;
}

export async function revokeEmbedLink(userId: string) {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");

  const { error } = await supabaseAdmin
    .from("dashboard_shares")
    .update({ is_enabled: false, updated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("is_enabled", true);

  if (error) throw error;
}

export async function validateEmbedToken(token: string) {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");

  const { data, error } = await supabaseAdmin
    .from("dashboard_shares")
    .select("user_id")
    .eq("embed_token", token)
    .eq("is_enabled", true)
    .gt("expires_at", new Date().toISOString())
    .single();

  if (error && error.code !== "PGRST116") throw error;
  return data?.user_id || null;
}

const normalizeEmail = (value: string | null | undefined): string =>
  String(value || "").trim().toLowerCase();

const findUserIdByEmail = async (email: string): Promise<string | null> => {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");
  const target = normalizeEmail(email);
  if (!target) return null;

  let page = 1;
  const perPage = 500;
  while (page <= 50) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage,
    });
    if (error) throw error;
    const users = data?.users || [];
    const hit = users.find((u) => normalizeEmail(u.email) === target);
    if (hit?.id) return hit.id;
    if (users.length < perPage) break;
    page += 1;
  }
  return null;
};

const resolvePreferredUserId = async (options?: {
  preferredEmail?: string | null;
  preferredUserId?: string | null;
  preferredKommoSubdomain?: string | null;
}): Promise<string | null> => {
  const preferredEmail = normalizeEmail(options?.preferredEmail);
  const preferredUserId = String(options?.preferredUserId || "").trim();
  const preferredKommoSubdomain = String(
    options?.preferredKommoSubdomain || "",
  )
    .trim()
    .toLowerCase();

  const findUserIdByKommoSubdomain = async (
    subdomain: string,
  ): Promise<string | null> => {
    if (!supabaseAdmin || !subdomain) return null;
    const { data, error } = await supabaseAdmin
      .from("kommo_oauth_installations")
      .select("coachpro_user_id")
      .eq("kommo_subdomain", subdomain)
      .eq("status", "active")
      .not("coachpro_user_id", "is", null)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    return String(data?.coachpro_user_id || "").trim() || null;
  };

  if (preferredEmail) {
    const byEmail = await findUserIdByEmail(preferredEmail);
    if (byEmail) return byEmail;
  }

  if (preferredUserId) {
    return preferredUserId;
  }

  if (preferredKommoSubdomain) {
    const bySubdomain = await findUserIdByKommoSubdomain(preferredKommoSubdomain);
    if (bySubdomain) return bySubdomain;
  }

  return null;
};

type EmbedConversationRow = {
  id: string;
  instance_id: string;
  contact_jid: string;
  contact_name: string | null;
  last_message: string | null;
  last_message_timestamp: number | null;
  profile_picture: string | null;
  marked_as_sale: boolean | null;
  custom_prompt: string | null;
};

type EmbedHeatmapRow = {
  id: string;
  conversation_id: string;
  payload: Record<string, unknown>;
  created_at: string | null;
};

type EmbedAnalysisRow = {
  id: string;
  conversation_id: string;
  payload: Record<string, unknown>;
  created_at: string | null;
};

type EmbedInstanceRow = {
  instance_id: string;
  name: string | null;
  status: string | null;
  connected_at: string | null;
  phone_number: string | null;
};

type EmbedSessionPayload = {
  id: string;
  contactName: string;
  lastMessage: string;
  timestamp: string;
  lastMessageTimestamp: number;
  messages: Array<Record<string, unknown>>;
  analysisHistory: Array<Record<string, unknown>>;
  heatmapHistory: Array<Record<string, unknown>>;
  contactJid: string;
  profilePicture?: string;
  markedAsSale: boolean;
  customPrompt?: string;
};

const PAGE_SIZE = 1000;

const fetchAllRows = async <T>(
  fetchPage: (
    from: number,
    to: number,
  ) => Promise<{ data: T[] | null; error: unknown }>,
): Promise<T[]> => {
  const rows: T[] = [];
  let from = 0;
  while (true) {
    const to = from + PAGE_SIZE - 1;
    const { data, error } = await fetchPage(from, to);
    if (error) throw error;
    const page = Array.isArray(data) ? data : [];
    if (page.length === 0) break;
    rows.push(...page);
    if (page.length < PAGE_SIZE) break;
    from += PAGE_SIZE;
  }
  return rows;
};

const toPtTime = (timestampMs: number): string => {
  try {
    return new Date(timestampMs).toLocaleTimeString("pt-BR", {
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
};

const normalizeConnectionStatus = (
  status: string | null | undefined,
): "active" | "inactive" | "connecting" => {
  const value = String(status || "").trim().toLowerCase();
  if (value === "connecting") return "connecting";
  if (value === "connected" || value === "active") return "active";
  return "inactive";
};

const canonicalSessionId = (session: {
  id?: string;
  contactJid?: string;
}): string => {
  const match = /^kommo:(\d+)$/.exec(String(session.contactJid || ""));
  if (match) return `kommo-kommo:${match[1]}`;
  return String(session.id || "");
};

const mergeSessionsLikeApp = (
  sessions: EmbedSessionPayload[],
): EmbedSessionPayload[] => {
  const map = new Map<string, EmbedSessionPayload>();

  const upsert = (row: EmbedSessionPayload) => {
    const key = canonicalSessionId({
      id: String(row.id || ""),
      contactJid: String(row.contactJid || ""),
    });
    if (!key) return;

    const normalized = { ...row, id: key };
    const existing = map.get(key);
    if (!existing) {
      map.set(key, normalized);
      return;
    }

    const existingAnalyses = Array.isArray(existing.analysisHistory) ? existing.analysisHistory : [];
    const incomingAnalyses = Array.isArray(normalized.analysisHistory) ? normalized.analysisHistory : [];
    const mergedAnalyses: Array<Record<string, unknown>> = [];
    const seenA = new Set<string>();
    for (const a of [...existingAnalyses, ...incomingAnalyses]) {
      const id = String(a.id || "");
      if (!id || seenA.has(id)) continue;
      seenA.add(id);
      mergedAnalyses.push(a);
    }

    const existingHeatmaps = Array.isArray(existing.heatmapHistory) ? existing.heatmapHistory : [];
    const incomingHeatmaps = Array.isArray(normalized.heatmapHistory) ? normalized.heatmapHistory : [];
    const mergedHeatmaps: Array<Record<string, unknown>> = [];
    const seenH = new Set<string>();
    for (const h of [...existingHeatmaps, ...incomingHeatmaps]) {
      const id = String(h.id || "");
      if (!id || seenH.has(id)) continue;
      seenH.add(id);
      mergedHeatmaps.push(h);
    }

    const existingTs = Number(existing.lastMessageTimestamp || 0) || 0;
    const incomingTs = Number(normalized.lastMessageTimestamp || 0) || 0;
    const newer = incomingTs >= existingTs;

    map.set(key, {
      ...existing,
      ...normalized,
      id: key,
      analysisHistory: mergedAnalyses.slice(0, 50),
      heatmapHistory: mergedHeatmaps.slice(0, 20),
      lastMessageTimestamp: Math.max(existingTs, incomingTs),
      contactName: String(normalized.contactName || existing.contactName || ""),
      lastMessage: newer
        ? String(normalized.lastMessage || "")
        : String(existing.lastMessage || ""),
      timestamp: newer
        ? String(normalized.timestamp || "")
        : String(existing.timestamp || ""),
    });
  };

  for (const s of sessions) upsert(s);

  return Array.from(map.values()).sort(
    (a, b) =>
      (Number(b.lastMessageTimestamp || 0) || 0) -
      (Number(a.lastMessageTimestamp || 0) || 0),
  );
};

const KOMMO_SYNC_COMPLETE_JID = "kommo:__sync_complete__";

export type DashboardDataPayload = {
  userId: string;
  sessions: Array<Record<string, unknown>>;
  connections: Array<Record<string, unknown>>;
  hasKommoWebhook: boolean;
};

/** Carrega todas as conversas + heatmaps/análises (mesma fonte do embed Kommo). */
export async function getDashboardDataForUser(
  userId: string,
): Promise<DashboardDataPayload> {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");

  const conversations = (
    await fetchAllRows<EmbedConversationRow>(
    async (from, to) =>
      await supabaseAdmin
        .from("conversations")
        .select(
          "id, instance_id, contact_jid, contact_name, last_message, last_message_timestamp, profile_picture, marked_as_sale, custom_prompt",
        )
        .eq("user_id", userId)
        .order("last_message_timestamp", { ascending: false })
        .range(from, to),
    )
  ).filter((c) => c.contact_jid !== KOMMO_SYNC_COMPLETE_JID);

  const convIds = conversations.map((c) => c.id);
  const convIdSet = new Set(convIds);

  let heatmaps: EmbedHeatmapRow[] = [];
  let analyses: EmbedAnalysisRow[] = [];
  try {
    const [allHeatmaps, allAnalyses] = await Promise.all([
      fetchAllRows<EmbedHeatmapRow>(
        async (from, to) =>
          await supabaseAdmin
            .from("conversation_heatmaps")
            .select("id, conversation_id, payload, created_at")
            .eq("user_id", userId)
            .order("created_at", { ascending: false })
            .range(from, to),
      ),
      fetchAllRows<EmbedAnalysisRow>(
        async (from, to) =>
          await supabaseAdmin
            .from("conversation_analyses")
            .select("id, conversation_id, payload, created_at")
            .eq("user_id", userId)
            .order("created_at", { ascending: false })
            .range(from, to),
      ),
    ]);
    heatmaps = allHeatmaps.filter((row) => convIdSet.has(row.conversation_id));
    analyses = allAnalyses.filter((row) => convIdSet.has(row.conversation_id));
  } catch (err) {
    console.warn(
      "[dashboard] Falha ao ler heatmaps/analyses; continuando com listas vazias.",
    );
  }

  const heatmapsByConversation: Record<string, Array<Record<string, unknown>>> = {};
  for (const h of heatmaps) {
    if (!heatmapsByConversation[h.conversation_id]) {
      heatmapsByConversation[h.conversation_id] = [];
    }
    heatmapsByConversation[h.conversation_id].push({
      id: h.id,
      timestamp: h.created_at
        ? new Date(h.created_at).toLocaleString("pt-BR")
        : "",
      analysis: h.payload || {},
      created_at: h.created_at || "",
    });
  }
  for (const conversationId of Object.keys(heatmapsByConversation)) {
    heatmapsByConversation[conversationId].sort((a, b) =>
      String((b.created_at as string) || "").localeCompare(
        String((a.created_at as string) || ""),
      ),
    );
    heatmapsByConversation[conversationId] = heatmapsByConversation[
      conversationId
    ]
      .slice(0, 20)
      .map(({ created_at, ...rest }) => rest);
  }

  const analysesByConversation: Record<string, Array<Record<string, unknown>>> = {};
  for (const a of analyses) {
    if (!analysesByConversation[a.conversation_id]) {
      analysesByConversation[a.conversation_id] = [];
    }
    const payload = (a.payload || {}) as Record<string, unknown>;
    const fallbackTimestamp = a.created_at
      ? new Date(a.created_at).toLocaleString("pt-BR")
      : "";
    analysesByConversation[a.conversation_id].push({
      id: String(payload.id || a.id),
      timestamp: String(payload.timestamp || fallbackTimestamp),
      promptUsed: String(payload.promptUsed || ""),
      result:
        (payload.result as Record<string, unknown> | undefined) || {
          score: 0,
          strengths: [],
          improvements: [],
          coachingTips: "",
        },
      created_at: a.created_at || "",
    });
  }
  for (const conversationId of Object.keys(analysesByConversation)) {
    analysesByConversation[conversationId].sort((a, b) =>
      String((b.created_at as string) || "").localeCompare(
        String((a.created_at as string) || ""),
      ),
    );
    analysesByConversation[conversationId] = analysesByConversation[
      conversationId
    ]
      .slice(0, 50)
      .map(({ created_at, ...rest }) => rest);
  }

  const rawSessions: EmbedSessionPayload[] = conversations.map((conv) => {
    const timestampMs = Number(conv.last_message_timestamp || 0) || 0;
    return {
      id: `${conv.instance_id}-${conv.contact_jid}`,
      contactName: conv.contact_name || "",
      lastMessage: conv.last_message || "",
      timestamp: timestampMs ? toPtTime(timestampMs) : "",
      lastMessageTimestamp: timestampMs,
      messages: [],
      analysisHistory: analysesByConversation[conv.id] || [],
      heatmapHistory: heatmapsByConversation[conv.id] || [],
      contactJid: conv.contact_jid || "",
      profilePicture: conv.profile_picture || undefined,
      markedAsSale: Boolean(conv.marked_as_sale),
      customPrompt: conv.custom_prompt || undefined,
    };
  });
  const sessions = mergeSessionsLikeApp(rawSessions);

  let instances: EmbedInstanceRow[] = [];
  try {
    const { data: instanceData } = await supabaseAdmin
      .from("instances")
      .select("instance_id, name, status, connected_at, phone_number")
      .eq("user_id", userId);
    instances = (instanceData || []) as EmbedInstanceRow[];
  } catch (err) {
    console.warn(
      "[dashboard-embed] Falha ao ler instances; continuando com lista vazia.",
    );
  }
  const connections = instances.map((instance) => ({
    id: String(instance.instance_id || ""),
    name: String(instance.name || instance.instance_id || "Instância"),
    status: normalizeConnectionStatus(instance.status),
    connectedAt: instance.connected_at || undefined,
    phoneNumber: instance.phone_number || undefined,
  }));

  let hasKommoWebhook = false;
  try {
    const { data: webhookRows } = await supabaseAdmin
      .from("webhooks_kommo")
      .select("status, webhook_url")
      .eq("user_id", userId)
      .limit(5);
    const list = Array.isArray(webhookRows) ? webhookRows : [];
    hasKommoWebhook = list.some(
      (row) =>
        String(row?.webhook_url || "").trim().length > 0 &&
        String(row?.status || "").trim().toLowerCase() === "active",
    );
  } catch (err) {
    console.warn(
      "[dashboard-embed] Falha ao ler webhooks_kommo; assumindo webhook inativo.",
    );
  }

  return {
    userId,
    sessions,
    connections,
    hasKommoWebhook,
  };
}

export async function getEmbedDashboardDataByToken(token: string): Promise<DashboardDataPayload> {
  return getEmbedDashboardDataByTokenWithUserMatch(token, {});
}

export async function getEmbedDashboardDataByTokenWithUserMatch(
  token: string,
  options?: {
    preferredEmail?: string | null;
    preferredUserId?: string | null;
    preferredKommoSubdomain?: string | null;
  },
): Promise<DashboardDataPayload> {
  if (!supabaseAdmin) throw new Error("Supabase não configurado");

  const tokenUserId = await validateEmbedToken(token);
  if (!tokenUserId) {
    throw new Error("Link expirado ou inválido");
  }
  const preferredUserId = await resolvePreferredUserId(options);
  const userId = preferredUserId || tokenUserId;

  return getDashboardDataForUser(userId);
}
