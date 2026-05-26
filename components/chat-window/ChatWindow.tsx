import React, { useState, useEffect, useRef } from "react";
import {
  AnalysisEntry,
  CriteriaConfig,
  HeatmapAnalysis,
  SalesScript,
} from "@/types";
import { ChatWindowProps } from "./types";
import {
  analyzeConversation,
  analyzeConversationWithHeatmap,
  coachChatAboutConversation,
  extractObjectionsFromConversation,
  generateSalesScript,
} from "@/geminiService";
import { supabasePersistence } from "@/src/services/supabase-persistence";
import { buildCriteriaFromAnswers } from "@/src/services/criteria-builder";
import { fetchFrameworksByIds } from "@/src/services/framework-service";
import {
  getHeatmapAnalysisScope,
  type HeatmapAnalysisScope,
} from "@/src/utils/framework-dashboard-scope";
import { EvolutionHistory } from "@/components/evolution-history/EvolutionHistory";
import { CriteriaConfigComponent } from "../criteria-config/CriteriaConfig";
import { HeatmapScore } from "../heatmap/HeatmapScore";
import { SalesScriptModal } from "../sales-script/SalesScriptModal";
import { showErrorToUser } from "@/src/utils/error-handler";
import { publishNotice } from "@/src/utils/notice-bus";
import { getDisplayContactName } from "@/src/utils/contact-display";
import { getMediaUrl } from "@/src/services/whatsapp-api";
import {
  isKommoNoteMessageId,
  normalizeKommoNoteText,
  parseKommoNoteDisplayParts,
} from "@/src/utils/kommo-note-display";
import { syncKommoWidgetNoteByLead } from "@/src/services/kommo-widget-note-api";
import { publishAnalysisToKommoNote } from "@/src/services/coachpro-analysis-webhook";
import {
  buildCoachChatContextPayload,
  hasCoachChatDataSources,
} from "@/src/utils/build-coach-chat-context";
import { CoachChatPanel } from "./CoachChatPanel";
import type { Message } from "@/types";

export const ChatWindow: React.FC<ChatWindowProps> = ({
  session,
  rightPanel,
  userId,
  userEmail,
  onUpdateSessionPrompt,
  onUpdateSessionCriteria,
  onSaveAnalysis,
  onSaveHeatmap,
  onInjectMessage,
  onMarkAsSale,
  onSaveSalesScript,
  instanceCriteria,
  plan,
  canAnalyze = true,
  onIncrementUsage,
  onFetchHistory,
  onProfilePictureError,
  messagesLoading = false,
  onLoadMoreMessages,
  onGetCompleteSessionMessages,
}) => {
  const MESSAGES_PAGE_SIZE = 500;

  const [currentPrompt, setCurrentPrompt] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isAnalyzingHeatmap, setIsAnalyzingHeatmap] = useState(false);
  const [isFetchingHistory, setIsFetchingHistory] = useState(false);
  const [isEditingConfig, setIsEditingConfig] = useState(false);
  const [showCriteriaConfig, setShowCriteriaConfig] = useState(false);
  const [selectedHistoryId, setSelectedHistoryId] = useState<string | null>(
    null,
  );
  const [selectedHeatmapId, setSelectedHeatmapId] = useState<string | null>(
    null,
  );
  const [showEvolutionHistory, setShowEvolutionHistory] = useState(false);
  const [analysisMode, setAnalysisMode] = useState<"classic" | "heatmap">(
    "heatmap",
  );
  const [showSalesScriptModal, setShowSalesScriptModal] = useState(false);
  const [isGeneratingScript, setIsGeneratingScript] = useState(false);
  const [currentSalesScript, setCurrentSalesScript] =
    useState<SalesScript | null>(null);

  const [showHistoryPanel, setShowHistoryPanel] = useState(true);
  const [coachChatInput, setCoachChatInput] = useState("");
  const [coachChatMessages, setCoachChatMessages] = useState<
    { id: string; role: "user" | "assistant"; text: string }[]
  >([]);
  const [isCoachChatSending, setIsCoachChatSending] = useState(false);
  const coachChatEndRef = useRef<HTMLDivElement>(null);
  const [isLoadingCoachChatHistory, setIsLoadingCoachChatHistory] = useState(false);
  const [heatmapAnalysisScope, setHeatmapAnalysisScope] =
    useState<HeatmapAnalysisScope | null>(null);

  /** Quantas mensagens exibir a partir das mais recentes (500 iniciais; expande ao "Ver mais"). */
  const [showFromTop, setShowFromTop] = useState(MESSAGES_PAGE_SIZE);
  const prevMessagesLengthRef = useRef(0);
  const fullAnalysisLockRef = useRef(false);

  // Ao trocar de sessão, resetar janela para no máximo 500 (ou todas se menos)
  useEffect(() => {
    if (!session) return;
    const n = session.messages.length;
    const initial = n <= MESSAGES_PAGE_SIZE ? n : MESSAGES_PAGE_SIZE;
    setShowFromTop(initial);
    prevMessagesLengthRef.current = n;
  }, [session?.id]);

  const resolveLeadIdForInteraction = (currentSession: typeof session): number | null => {
    if (!currentSession) return null;
    const fromJid = /^kommo:(\d+)$/i.exec(String(currentSession.contactJid || "").trim());
    if (fromJid) {
      const n = Number(fromJid[1]);
      return Number.isFinite(n) && n > 0 ? n : null;
    }
    const fromId = /^kommo-(\d+)$/i.exec(String(currentSession.id || "").trim());
    if (fromId) {
      const n = Number(fromId[1]);
      return Number.isFinite(n) && n > 0 ? n : null;
    }
    const fromCanonical = /^kommo-kommo:(\d+)$/i.exec(
      String(currentSession.id || "").trim(),
    );
    if (fromCanonical) {
      const n = Number(fromCanonical[1]);
      return Number.isFinite(n) && n > 0 ? n : null;
    }
    const fromName = /lead\s+(\d+)/i.exec(String(currentSession.contactName || ""));
    if (fromName) {
      const n = Number(fromName[1]);
      return Number.isFinite(n) && n > 0 ? n : null;
    }
    return null;
  };

  const resolveInstanceIdForInteraction = (currentSession: typeof session): string => {
    if (!currentSession) return "";
    const dash = currentSession.id.lastIndexOf("-");
    return dash > 0 ? currentSession.id.substring(0, dash) : currentSession.id;
  };

  const resolveProviderForInteraction = (currentSession: typeof session): "kommo" | "whatsapp" | "other" => {
    if (!currentSession) return "other";
    if (
      currentSession.contactJid?.startsWith("kommo:") ||
      currentSession.id.startsWith("kommo-") ||
      currentSession.id.startsWith("kommo-kommo:")
    ) {
      return "kommo";
    }
    if (
      currentSession.contactJid?.includes("@s.whatsapp.net") ||
      currentSession.contactJid?.includes("@c.us")
    ) {
      return "whatsapp";
    }
    return "other";
  };

  const normalizeCoachChatText = (text: string): string => {
    return String(text || "")
      .replace(/\r\n/g, "\n")
      .replace(/^#{1,6}\s*/gm, "")
      .replace(/\*\*(.*?)\*\*/g, "$1")
      .replace(/\*(.*?)\*/g, "$1")
      .replace(/^>\s*/gm, "")
      .replace(/^---+$/gm, "")
      .replace(/`{1,3}/g, "")
      .trim();
  };

  useEffect(() => {
    setCoachChatInput("");
    setCoachChatMessages([]);
    if (!userId || !session?.id) return;
    let cancelled = false;
    setIsLoadingCoachChatHistory(true);
    void (async () => {
      const rows = await supabasePersistence.getCoachChatInteractionsBySession(
        userId,
        session.id,
        {
          limit: 30,
          provider: resolveProviderForInteraction(session),
          leadId: resolveLeadIdForInteraction(session),
          instanceId: resolveInstanceIdForInteraction(session),
          contactJid: session.contactJid || null,
          leadJid: session.contactJid || null,
        },
      );
      if (cancelled || rows.length === 0) {
        setIsLoadingCoachChatHistory(false);
        return;
      }
      const thread = rows.flatMap((row) => {
        const list: { id: string; role: "user" | "assistant"; text: string }[] = [];
        if (row.question_text?.trim()) {
          list.push({
            id: `u-${row.id}`,
            role: "user",
            text: normalizeCoachChatText(row.question_text),
          });
        }
        if (row.answer_text?.trim()) {
          list.push({
            id: `a-${row.id}`,
            role: "assistant",
            text: normalizeCoachChatText(row.answer_text),
          });
        }
        return list;
      });
      setCoachChatMessages(thread);
      setIsLoadingCoachChatHistory(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [session?.id, userId]);

  useEffect(() => {
    if (!session?.id || !onSaveAnalysis) return;
    if (resolveProviderForInteraction(session) !== "kommo") return;
    const leadId = resolveLeadIdForInteraction(session);
    if (!leadId) return;

    let cancelled = false;
    void (async () => {
      const result = await syncKommoWidgetNoteByLead(leadId);
      if (cancelled || !result.ok || !result.found || !result.analysisEntry) return;
      const alreadyInSession = (session.analysisHistory || []).some(
        (entry) => entry.id === result.analysisEntry?.id,
      );
      if (alreadyInSession) return;
      onSaveAnalysis(session.id, result.analysisEntry, session);
      if (analysisMode === "heatmap" && (session.heatmapHistory || []).length === 0) {
        setAnalysisMode("classic");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [session?.id, onSaveAnalysis, analysisMode]);

  useEffect(() => {
    if (!userId || !session?.id) {
      setHeatmapAnalysisScope(null);
      return;
    }
    const dash = session.id.lastIndexOf("-");
    if (dash <= 0) {
      setHeatmapAnalysisScope(null);
      return;
    }
    const instanceId = session.id.slice(0, dash);
    let cancelled = false;
    void (async () => {
      const saved = await supabasePersistence.getCriteriaAnswers(
        userId,
        instanceId,
      );
      if (cancelled) return;
      const idsFromAnswers = saved?.answers?.selectedFrameworkIds;
      const fid = saved?.framework_id;
      const idList =
        Array.isArray(idsFromAnswers) && idsFromAnswers.length > 0
          ? idsFromAnswers
          : fid
            ? [fid]
            : [];
      const fws = idList.length > 0 ? await fetchFrameworksByIds(idList) : [];
      if (cancelled) return;
      setHeatmapAnalysisScope(getHeatmapAnalysisScope(fws));
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, session?.id]);

  // Ao carregar mais mensagens (length aumentou), expandir a janela para exibir as novas
  useEffect(() => {
    if (!session) return;
    const n = session.messages.length;
    if (n > prevMessagesLengthRef.current) {
      setShowFromTop(n);
      prevMessagesLengthRef.current = n;
    }
  }, [session?.messages.length, session?.id]);

  const visibleMessages = session
    ? session.messages.slice(-showFromTop)
    : [];

  // Critérios válidos para esta sessão: da sessão ou do mapa da instância (para não pedir config quando já existe)
  const criteriaForSession =
    session?.criteriaConfig ||
    (instanceCriteria &&
      session &&
      (() => {
        for (const [instanceId, criteria] of instanceCriteria.entries()) {
          if (session.id.startsWith(instanceId + "-")) return criteria;
        }
        if (instanceCriteria.size === 1) return instanceCriteria.values().next().value;
        return undefined;
      })());
  const hasCriteriaForSession = Boolean(
    criteriaForSession &&
      (Object.values(criteriaForSession) as string[]).some(
        (v) => typeof v === "string" && v.trim() !== "",
      ),
  );

  // Ref para o container de mensagens (auto-scroll)
  const messagesContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (session) {
      setCurrentPrompt(
        session.customPrompt ||
          "Analise o tom de voz e a eficiência em resolver o problema do cliente.",
      );
      setSelectedHistoryId(
        session.analysisHistory.length > 0
          ? session.analysisHistory[0].id
          : null,
      );
      setSelectedHeatmapId(
        session.heatmapHistory && session.heatmapHistory.length > 0
          ? session.heatmapHistory[0].id
          : null,
      );
    }
  }, [session]);

  // Manter selectedHistoryId válido quando analysisHistory muda (ex.: carregamento do Supabase com IDs diferentes)
  useEffect(() => {
    if (!session?.analysisHistory?.length) return;
    const ids = new Set(session.analysisHistory.map((h) => h.id));
    setSelectedHistoryId((current) => {
      if (current && ids.has(current)) return current;
      return session.analysisHistory[0].id;
    });
  }, [session?.id, session?.analysisHistory]);

  // Auto-scroll para o final das mensagens quando a sessão muda ou novas mensagens chegam
  useEffect(() => {
    if (messagesContainerRef.current && session?.messages?.length) {
      // Usar setTimeout para garantir que o DOM foi atualizado
      setTimeout(() => {
        if (messagesContainerRef.current) {
          messagesContainerRef.current.scrollTop =
            messagesContainerRef.current.scrollHeight;
        }
      }, 100);
    }
  }, [session?.id, session?.messages?.length]);

  const createFallbackAnalysisEntry = (
    promptUsed: string,
    error?: unknown,
  ): AnalysisEntry => {
    const errorMessage =
      error instanceof Error && error.message?.trim()
        ? ` Motivo técnico: ${error.message.trim()}.`
        : "";
    return {
      id: Date.now().toString(),
      timestamp: new Date().toLocaleString("pt-BR"),
      promptUsed,
      result: {
        score: 0,
        strengths: [],
        improvements: [
          "Análise automática indisponível no momento (alta demanda ou instabilidade).",
        ],
        coachingTips:
          "Análise do Coach Pro não pôde ser concluída agora por alta demanda. " +
          "Tentaremos novamente na próxima execução. Esta nota foi enviada para confirmar o fluxo de integração com o Kommo." +
          errorMessage,
      },
    };
  };

  useEffect(() => {
    if (!session?.id) return;
    if (resolveProviderForInteraction(session) === "kommo") {
      setShowHistoryPanel(true);
    }
  }, [session?.id]);

  const getMessagesForAnalysis = async (): Promise<Message[]> => {
    if (!session) return [];
    if (onGetCompleteSessionMessages) {
      return await onGetCompleteSessionMessages(session.id);
    }
    return session.messages || [];
  };

  const handleAnalyze = async (
    messagesOverride?: Message[],
    options?: { recordUsage?: boolean; skipKommoNote?: boolean },
  ): Promise<AnalysisEntry | null> => {
    if (!session) return null;
    if (!canAnalyze) {
      publishNotice({
        title: "Limite de análises",
        message:
          "Você atingiu o limite de análises deste mês. Acesse Ajustes > Meu Plano e Créditos para comprar mais.",
      });
      return null;
    }
    setIsAnalyzing(true);
    try {
      const messagesForAnalysis =
        messagesOverride ?? (await getMessagesForAnalysis());
      if (!messagesForAnalysis.length) {
        publishNotice({
          title: "Análise clássica",
          message:
            resolveProviderForInteraction(session) === "kommo"
              ? "Não há notas do CRM carregadas para analisar. Aguarde ou selecione o lead novamente."
              : "Não há mensagens suficientes para analisar esta conversa.",
        });
        return null;
      }
      const result = await analyzeConversation(messagesForAnalysis, currentPrompt);
      const newEntry: AnalysisEntry = {
        id: Date.now().toString(),
        timestamp: new Date().toLocaleString("pt-BR"),
        promptUsed: currentPrompt,
        result: result,
      };
      onSaveAnalysis(session.id, newEntry, session, {
        skipKommoNote: options?.skipKommoNote,
      });
      setSelectedHistoryId(newEntry.id);
      if (options?.recordUsage !== false) {
        await onIncrementUsage?.({
          source: "app_classic",
          instanceId: session.id.substring(0, session.id.lastIndexOf("-")),
          idempotencyKey: `classic:${session.id}:${newEntry.id}`,
          metadata: { session_id: session.id },
        });
      }
      return newEntry;
    } catch (error) {
      const fallbackEntry = createFallbackAnalysisEntry(
        `${currentPrompt} (fallback por indisponibilidade)`,
        error,
      );
      onSaveAnalysis(session.id, fallbackEntry, session, {
        skipKommoNote: options?.skipKommoNote,
      });
      setSelectedHistoryId(fallbackEntry.id);
      showErrorToUser(error, "Erro ao analisar conversa");
      return fallbackEntry;
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleAnalyzeHeatmap = async (
    messagesOverride?: Message[],
    options?: {
      recordUsage?: boolean;
      saveToAnalysisHistory?: boolean;
      skipKommoNote?: boolean;
    },
  ): Promise<HeatmapAnalysis | null> => {
    const shouldSaveToAnalysisHistory = options?.saveToAnalysisHistory === true;
    if (!session) return null;
    if (!canAnalyze) {
      publishNotice({
        title: "Limite de análises",
        message:
          "Você atingiu o limite de análises deste mês. Acesse Ajustes > Meu Plano e Créditos para comprar mais.",
      });
      return null;
    }

    // Usar critérios já resolvidos para esta sessão (session ou instanceCriteria)
    const criteriaToUse = criteriaForSession;

    const instanceId = session.id.substring(0, session.id.lastIndexOf("-"));
    const saved =
      userId
        ? await supabasePersistence.getCriteriaAnswers(userId, instanceId)
        : null;
    const hasSavedCriteriaAnswers = Boolean(saved && Object.keys(saved.answers).length > 0);

    if (!hasCriteriaForSession && !hasSavedCriteriaAnswers) {
      publishNotice({
        title: "Critérios de avaliação",
        message:
          "Configure os frameworks e perguntas em Ajustes > Critérios de Avaliação (cartão Kommo CRM ou WhatsApp), ou use Refinar critérios.",
      });
      return null;
    }

    setIsAnalyzingHeatmap(true);
    try {
      const messagesForAnalysis =
        messagesOverride ?? (await getMessagesForAnalysis());
      if (!messagesForAnalysis || messagesForAnalysis.length === 0) {
        publishNotice({
          title: "Heatmap Score",
          message:
            resolveProviderForInteraction(session) === "kommo"
              ? "Não há notas do CRM carregadas para analisar. Aguarde ou selecione o lead novamente."
              : "Não há mensagens suficientes para analisar esta conversa.",
        });
        return null;
      }

      const criteriaTextOverride = saved
        ? buildCriteriaFromAnswers(saved.answers)
        : null;

      const idsFromSaved = saved?.answers?.selectedFrameworkIds;
      const fwId = saved?.framework_id;
      const idListForScope =
        Array.isArray(idsFromSaved) && idsFromSaved.length > 0
          ? idsFromSaved
          : fwId
            ? [fwId]
            : [];
      const frameworksForScope =
        idListForScope.length > 0
          ? await fetchFrameworksByIds(idListForScope)
          : [];
      const analysisScope = getHeatmapAnalysisScope(frameworksForScope);
      setHeatmapAnalysisScope(analysisScope);

      const result = await analyzeConversationWithHeatmap(
        messagesForAnalysis,
        criteriaToUse ?? {
          estrutura: "",
          spiced: "",
          solucao: "",
          objeções: "",
          rapport: "",
        },
        criteriaTextOverride && criteriaTextOverride.trim() ? criteriaTextOverride : undefined,
        analysisScope,
      );

      // Extrair objeções para o Radar de Objeções (não bloqueia se falhar)
      try {
        const extraction =
          await extractObjectionsFromConversation(messagesForAnalysis);
        const customerOnly = Array.isArray(extraction.objeções)
          ? extraction.objeções.filter(
              (o) =>
                String(o?.saidBy || "").toLowerCase() === "cliente" &&
                String(o?.texto || "").trim().length > 0,
            )
          : [];
        const deduped = Array.from(
          new Map(
            customerOnly.map((o) => [
              `${String(o.texto || "").trim().toLowerCase()}|${String(o.tipo || "").trim().toLowerCase()}`,
              {
                ...o,
                texto: String(o.texto || "").trim(),
                tipo: String(o.tipo || "").trim() || "Outra",
                saidBy: "cliente" as const,
              },
            ]),
          ).values(),
        );
        (result as HeatmapAnalysis).objeções_identificadas = deduped;
      } catch (_e) {
        (result as HeatmapAnalysis).objeções_identificadas = [];
      }

      // Salvar heatmap
      if (onSaveHeatmap) {
        onSaveHeatmap(session.id, result, session, {
          skipKommoNote: options?.skipKommoNote,
        });
      }

      if (shouldSaveToAnalysisHistory && onSaveAnalysis) {
        const analysisEntry: AnalysisEntry = {
          id: Date.now().toString(),
          timestamp: new Date().toLocaleString("pt-BR"),
          promptUsed: "Análise Heatmap Score",
          result: {
            score: result.nota_final * 10,
            strengths: Object.values(result.analise).map(
              (p) => p.justificativa,
            ),
            improvements: [],
            coachingTips: `Status: ${result.performance_status}`,
          },
        };
        onSaveAnalysis(session.id, analysisEntry, session);
      }

      // Selecionar o heatmap recém-criado
      const newHeatmapId = Date.now().toString();
      setSelectedHeatmapId(newHeatmapId);
      if (options?.recordUsage !== false) {
        await onIncrementUsage?.({
          source: "app_heatmap",
          instanceId: session.id.substring(0, session.id.lastIndexOf("-")),
          idempotencyKey: `heatmap:${session.id}:${newHeatmapId}`,
          metadata: {
            session_id: session.id,
            heatmap_summary: {
              nota_final: result.nota_final,
              performance_status: result.performance_status,
              analise: {
                estrutura: { nota: result.analise.estrutura?.nota ?? 0 },
                spiced: { nota: result.analise.spiced?.nota ?? 0 },
                solucao: { nota: result.analise.solucao?.nota ?? 0 },
                objeções: {
                  nota:
                    result.analise.objeções?.nota ??
                    (result.analise as { objecoes?: { nota?: number } }).objecoes
                      ?.nota ??
                    0,
                },
                rapport: { nota: result.analise.rapport?.nota ?? 0 },
              },
            },
          },
        });
      }
      return result;
    } catch (error) {
      if (shouldSaveToAnalysisHistory && onSaveAnalysis) {
        const fallbackEntry = createFallbackAnalysisEntry(
          "Análise Heatmap Score (fallback por indisponibilidade)",
          error,
        );
        onSaveAnalysis(session.id, fallbackEntry, session);
        setSelectedHistoryId(fallbackEntry.id);
      }
      showErrorToUser(error, "Erro ao gerar Heatmap Score");
      return null;
    } finally {
      setIsAnalyzingHeatmap(false);
    }
  };

  const buildHeatmapUsageMetadata = (result: HeatmapAnalysis, sessionId: string) => ({
    session_id: sessionId,
    heatmap_summary: {
      nota_final: result.nota_final,
      performance_status: result.performance_status,
      analise: {
        estrutura: { nota: result.analise.estrutura?.nota ?? 0 },
        spiced: { nota: result.analise.spiced?.nota ?? 0 },
        solucao: { nota: result.analise.solucao?.nota ?? 0 },
        objeções: {
          nota:
            result.analise.objeções?.nota ??
            (result.analise as { objecoes?: { nota?: number } }).objecoes?.nota ??
            0,
        },
        rapport: { nota: result.analise.rapport?.nota ?? 0 },
      },
    },
  });

  const handleFullAnalysis = async () => {
    if (!session || isAnalyzing || isAnalyzingHeatmap || fullAnalysisLockRef.current) {
      return;
    }
    fullAnalysisLockRef.current = true;
    if (!canAnalyze) {
      fullAnalysisLockRef.current = false;
      publishNotice({
        title: "Limite de análises",
        message:
          "Você atingiu o limite de análises deste mês. Acesse Ajustes > Meu Plano e Créditos para comprar mais.",
      });
      return;
    }
    const messagesForAnalysis = await getMessagesForAnalysis();
    if (!messagesForAnalysis.length) {
      fullAnalysisLockRef.current = false;
      publishNotice({
        title: "Análise",
        message:
          resolveProviderForInteraction(session) === "kommo"
            ? "Não há notas do CRM carregadas. Aguarde o carregamento ou selecione o lead novamente."
            : "Não há mensagens suficientes para analisar esta conversa.",
      });
      return;
    }
    const runId = Date.now().toString();
    try {
      const analysisEntry = await handleAnalyze(messagesForAnalysis, {
        recordUsage: false,
        skipKommoNote: true,
      });
      const heatmapResult = await handleAnalyzeHeatmap(messagesForAnalysis, {
        recordUsage: false,
        saveToAnalysisHistory: false,
        skipKommoNote: true,
      });
      await onIncrementUsage?.({
        source: "app_full_analysis",
        instanceId: session.id.substring(0, session.id.lastIndexOf("-")),
        idempotencyKey: `full:${session.id}:${runId}`,
        metadata: heatmapResult
          ? buildHeatmapUsageMetadata(heatmapResult, session.id)
          : { session_id: session.id },
      });
      if (
        resolveProviderForInteraction(session) === "kommo" &&
        (analysisEntry || heatmapResult)
      ) {
        void publishAnalysisToKommoNote({
          userId,
          userEmail,
          session,
          analysis: analysisEntry ?? undefined,
          heatmap: heatmapResult ?? undefined,
        }).catch((err) => {
          if (import.meta.env.DEV) {
            console.warn("Falha ao publicar nota unificada no Kommo:", err);
          }
        });
      }
    } finally {
      fullAnalysisLockRef.current = false;
    }
  };

  const isKommoCrmSession = session
    ? resolveProviderForInteraction(session) === "kommo"
    : false;
  const showConversationHistory = isKommoCrmSession || showHistoryPanel;

  const handleCoachChatSend = async () => {
    if (!session) return;
    const q = coachChatInput.trim();
    if (!q) return;

    const provider = resolveProviderForInteraction(session);
    const coachContextInput = {
      provider,
      contactName: session.contactName,
      leadId: resolveLeadIdForInteraction(session),
      messages: session.messages,
      analysisHistory: session.analysisHistory || [],
      heatmapHistory: session.heatmapHistory || [],
    };

    if (!hasCoachChatDataSources(coachContextInput)) {
      publishNotice({
        title: "Chat com o Coach",
        message:
          provider === "kommo"
            ? "Não há notas do CRM nem análises deste lead para a IA usar como base."
            : "Não há mensagens nem análises nesta conversa para a IA analisar.",
      });
      return;
    }

    setCoachChatInput("");
    const priorThread = coachChatMessages.map((m) => ({
      role: m.role,
      text: m.text,
    }));
    const userMsg = {
      id: `u-${Date.now()}`,
      role: "user" as const,
      text: q,
    };
    setCoachChatMessages((prev) => [...prev, userMsg]);
    setIsCoachChatSending(true);
    try {
      const instanceId = session.id.substring(0, session.id.lastIndexOf("-"));
      const saved = userId
        ? await supabasePersistence.getCriteriaAnswers(userId, instanceId)
        : null;
      const criteriaTextOverride = saved
        ? buildCriteriaFromAnswers(saved.answers)
        : null;
      const contextPayload = buildCoachChatContextPayload(coachContextInput);
      const replyRaw = await coachChatAboutConversation(q, {
        contextPayload,
        provider,
        criteriaContext:
          criteriaTextOverride && criteriaTextOverride.trim()
            ? criteriaTextOverride
            : null,
        coachThread: priorThread.length > 0 ? priorThread : undefined,
      });
      const reply = normalizeCoachChatText(replyRaw);
      setCoachChatMessages((prev) => [
        ...prev,
        { id: `a-${Date.now()}`, role: "assistant", text: reply },
      ]);
      if (userId && session.id) {
        const leadId = resolveLeadIdForInteraction(session);
        const instanceId = resolveInstanceIdForInteraction(session);
        let provider = resolveProviderForInteraction(session);
        const contactJid = session.contactJid || null;
        if (provider === "kommo" && !leadId) provider = "other";
        if (provider === "whatsapp" && !contactJid) provider = "other";
        await supabasePersistence.saveCoachChatInteraction({
          userId,
          userEmail: String(userEmail || ""),
          sessionId: session.id,
          leadId,
          leadJid: session.contactJid || null,
          contactJid,
          instanceId,
          provider,
          questionText: q,
          answerText: reply,
          idempotencyKey: `coach_chat:${session.id}:${Date.now()}`,
          payload: {
            source: "chat_with_coach",
          },
        });
      }
    } catch (error) {
      showErrorToUser(error, "Erro no Chat com o Coach");
    } finally {
      setIsCoachChatSending(false);
    }
  };

  useEffect(() => {
    coachChatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [coachChatMessages]);

  const handleSaveCriteria = (
    criteria: CriteriaConfig,
    generatedPrompt?: string,
  ) => {
    if (!session) return;
    onUpdateSessionCriteria(session.id, criteria, generatedPrompt);
    setShowCriteriaConfig(false);
  };

  const handleToggleMarkAsSale = async () => {
    if (!session) return;

    if (session.markedAsSale) {
      onMarkAsSale?.(session.id, false);
      return;
    }

    onMarkAsSale?.(session.id, true);

    setShowSalesScriptModal(true);
    setIsGeneratingScript(true);
    setCurrentSalesScript(null);

    try {
      const script = await generateSalesScript(session.messages);
      setCurrentSalesScript(script);

      if (onSaveSalesScript) {
        onSaveSalesScript(session.id, script);
      }
    } catch (error) {
      showErrorToUser(error, "Erro ao gerar script de vendas");
      setShowSalesScriptModal(false);
    } finally {
      setIsGeneratingScript(false);
    }
  };

  const handleViewSalesScript = () => {
    if (session?.salesScriptHistory && session.salesScriptHistory.length > 0) {
      setCurrentSalesScript(session.salesScriptHistory[0].script);
      setShowSalesScriptModal(true);
    }
  };

  const activeAnalysis = session?.analysisHistory.find(
    (h) => h.id === selectedHistoryId,
  )?.result;
  const activeHeatmap = session?.heatmapHistory?.find(
    (h) => h.id === selectedHeatmapId,
  )?.analysis;

  if (!session) {
    if (rightPanel) {
      return (
        <div className="flex-1 flex flex-col lg:flex-row h-full overflow-hidden">
          <div className="flex-1 flex flex-col items-center justify-center bg-slate-100 text-slate-400 min-w-0">
            <svg
              className="w-20 h-20 mb-4 opacity-20"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="1"
                d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
              />
            </svg>
            <p className="text-lg font-medium">
              Selecione uma conversa para começar o coaching
            </p>
          </div>
          <div className="w-full lg:w-96 flex-shrink-0 border-t lg:border-t-0 lg:border-l bg-white flex flex-col h-full min-h-0 min-w-0 overflow-hidden">
            {rightPanel}
          </div>
        </div>
      );
    }
    return (
      <div className="flex-1 flex flex-col items-center justify-center bg-[#0f1419] text-slate-500">
        <svg
          className="w-20 h-20 mb-4 opacity-20 text-emerald-500"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1"
            d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
          />
        </svg>
        <p className="text-lg font-medium text-slate-400">
          Selecione um lead para começar o coaching
        </p>
      </div>
    );
  }

  const lastAnalysisLabel =
    session.analysisHistory[0]?.timestamp ||
    session.heatmapHistory?.[0]?.timestamp ||
    null;

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-[#0f1419] min-w-0">
      {/* Evolution History Modal */}
      {showEvolutionHistory && (
        <EvolutionHistory
          analysisHistory={session.analysisHistory}
          onClose={() => setShowEvolutionHistory(false)}
        />
      )}

      {/* Criteria Config Modal */}
      {showCriteriaConfig && session && (
        <CriteriaConfigComponent
          criteria={
            criteriaForSession || {
              estrutura: "",
              spiced: "",
              solucao: "",
              objeções: "",
              rapport: "",
            }
          }
          userId={userId}
          instanceId={session.id.includes('-') ? session.id.substring(0, session.id.lastIndexOf('-')) : session.id}
          onSave={handleSaveCriteria}
          onCancel={() => setShowCriteriaConfig(false)}
        />
      )}

      {/* Sales Script Modal */}
      {showSalesScriptModal && (
        <SalesScriptModal
          script={currentSalesScript}
          isLoading={isGeneratingScript}
          onClose={() => setShowSalesScriptModal(false)}
        />
      )}

      <div className="flex-1 flex flex-col overflow-hidden relative min-w-0 min-h-0">
        <div className="px-4 py-3 border-b border-slate-800/80 bg-[#11161d] flex items-center justify-between gap-3 z-10 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative w-10 h-10 rounded-full bg-emerald-500/20 border border-emerald-500/30 overflow-hidden shrink-0">
              {session.profilePicture ? (
                <img
                  src={session.profilePicture}
                  alt={getDisplayContactName(session.contactName)}
                  className="absolute inset-0 w-full h-full object-cover"
                  onError={(e) => {
                    const target = e.target as HTMLImageElement;
                    target.style.display = "none";
                    const fallback =
                      target.parentElement?.querySelector(".avatar-fallback");
                    if (fallback) fallback.classList.remove("hidden");
                    onProfilePictureError?.(session.id);
                  }}
                />
              ) : null}
              <span
                className={`avatar-fallback absolute inset-0 flex items-center justify-center text-emerald-600 font-bold ${session.profilePicture ? "hidden" : ""}`}
              >
                {getDisplayContactName(session.contactName).charAt(0)}
              </span>
            </div>
            <div className="min-w-0">
              <h3 className="font-bold text-lg text-slate-100 truncate">
                {getDisplayContactName(session.contactName)}
              </h3>
              <p className="text-xs text-slate-500 truncate">
                {(() => {
                  const kommoNotes = session.messages.filter((x) =>
                    isKommoNoteMessageId(x.id),
                  );
                  const onlyKommoNotes =
                    session.messages.length > 0 &&
                    kommoNotes.length === session.messages.length;
                  if (onlyKommoNotes) {
                    const n = kommoNotes.length;
                    return `Conexão Ativa • ${n} nota${n === 1 ? "" : "s"} do CRM`;
                  }
                  return `Conexão Ativa • ${session.messages.length} mensagens`;
                })()}
                {lastAnalysisLabel ? ` • Última auditoria: ${lastAnalysisLabel}` : ""}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap justify-end shrink-0">
            <button
              type="button"
              onClick={() => void handleFullAnalysis()}
              disabled={isAnalyzingHeatmap || isAnalyzing}
              className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#0a0d12] text-xs font-bold uppercase tracking-wide disabled:opacity-50 transition-colors flex items-center gap-2"
              title="Executar análise clássica e Heatmap"
            >
              {isAnalyzingHeatmap || isAnalyzing ? (
                <span className="w-4 h-4 border-2 border-[#0a0d12] border-t-transparent rounded-full animate-spin" />
              ) : (
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
                </svg>
              )}
              Analisar
            </button>
            {!isKommoCrmSession && (
            <button
              type="button"
              onClick={() => setShowHistoryPanel((v) => !v)}
              className="p-2 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800/80 transition-colors"
              title={showHistoryPanel ? "Ocultar histórico" : "Mostrar histórico"}
              aria-expanded={showHistoryPanel}
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l-1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
              </svg>
            </button>
            )}
            {/* Marcar / desmarcar venda concluída (mesmo botão) */}
            <button
              type="button"
              onClick={() => void handleToggleMarkAsSale()}
              className={`p-2 rounded-full transition-colors group relative ${
                session?.markedAsSale
                  ? "bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30"
                  : "text-slate-400 hover:bg-slate-800 hover:text-emerald-400"
              }`}
              title={
                session?.markedAsSale
                  ? session.saleCompletedAt
                    ? `Venda concluída em ${session.saleCompletedAt} — clique para desmarcar`
                    : "Venda concluída — clique para desmarcar"
                  : "Marcar como Venda Concluída"
              }
              aria-label={
                session?.markedAsSale
                  ? "Desmarcar venda concluída"
                  : "Marcar como venda concluída"
              }
            >
              {session?.markedAsSale ? (
                <svg
                  className="w-6 h-6"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              ) : (
                <svg
                  className="w-6 h-6"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  aria-hidden
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              )}
            </button>
            {session?.markedAsSale &&
              session.salesScriptHistory &&
              session.salesScriptHistory.length > 0 && (
                <button
                  type="button"
                  onClick={handleViewSalesScript}
                  className="p-2 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"
                  title="Ver Script de Vendas"
                  aria-label="Ver script de vendas"
                >
                  <svg
                    className="w-5 h-5"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    aria-hidden
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                    />
                  </svg>
                </button>
              )}
            {/* Botão de Configuração de Critérios */}
            <button
              onClick={() => setShowCriteriaConfig(true)}
              className={`p-2 rounded-full transition-colors ${hasCriteriaForSession ? "bg-emerald-100 text-emerald-600" : "text-slate-400 hover:bg-slate-100"}`}
              title="Configurar Critérios do Heatmap"
            >
              <svg
                className="w-6 h-6"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                />
              </svg>
            </button>
            {/* Botão Carregar mais histórico (on-demand history sync) */}
            {onFetchHistory && (
              <button
                onClick={async () => {
                  const instanceId = session.id.substring(0, session.id.lastIndexOf("-"));
                  setIsFetchingHistory(true);
                  try {
                    await onFetchHistory(instanceId);
                  } catch (e) {
                    showErrorToUser(e, "Erro ao carregar histórico");
                  } finally {
                    setIsFetchingHistory(false);
                  }
                }}
                disabled={isFetchingHistory}
                className="p-2 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50 transition-colors"
                title="Carregar mais histórico do WhatsApp"
                aria-label="Carregar mais histórico"
              >
                {isFetchingHistory ? (
                  <svg className="w-6 h-6 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden>
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                ) : (
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4 4m0 0l-4-4m4 4V4" />
                  </svg>
                )}
              </button>
            )}
            {/* Botão de Configuração de Prompt */}
            <button
              className={`p-2 rounded-full transition-colors ${isEditingConfig ? "bg-emerald-100 text-emerald-600" : "text-slate-400 hover:bg-slate-100"}`}
              title="Configurar Prompt"
            >
              <svg
                className="w-6 h-6"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                />
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
            </button>
          </div>
        </div>

        {isEditingConfig && (
          <div className="absolute top-20 right-4 left-4 bg-white shadow-2xl rounded-2xl p-6 z-20 border border-emerald-100 animate-fade-in">
            <h4 className="font-bold text-slate-800 mb-2">
              Configurar Prompt desta Conexão
            </h4>
            <textarea
              value={currentPrompt}
              onChange={(e) => setCurrentPrompt(e.target.value)}
              className="w-full p-4 border rounded-xl text-sm h-32 mb-4 bg-slate-50"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setIsEditingConfig(false)}
                className="px-4 py-2 text-slate-500"
              >
                Fechar
              </button>
              <button
                onClick={() => {
                  onUpdateSessionPrompt(session.id, currentPrompt);
                  setIsEditingConfig(false);
                }}
                className="px-6 py-2 bg-emerald-500 text-white rounded-lg font-bold"
              >
                Salvar Configuração
              </button>
            </div>
          </div>
        )}

        {rightPanel ? (
          <div className="flex-1 overflow-y-auto min-h-0 p-4">{rightPanel}</div>
        ) : (
        <>
        <div className="flex-1 min-h-0 grid grid-cols-1 xl:grid-cols-3 gap-3 p-3 overflow-hidden min-w-0">
          {/* Coluna 1: Heatmap */}
          <div className="min-h-0 flex flex-col overflow-hidden rounded-xl border border-slate-800/80 bg-[#161b22]">
            <div className="px-3 py-2 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                1. Heatmap &amp; Pilares
              </p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setShowCriteriaConfig(true)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-400 hover:bg-slate-800/80"
                  title="Critérios"
                  aria-label="Configurar critérios"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                  </svg>
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 space-y-3 min-h-0">
          {activeHeatmap ? (
            <div className="animate-fade-in min-h-[280px]">
              <HeatmapScore
                analysis={activeHeatmap}
                analysisScope={heatmapAnalysisScope}
              />
            </div>
          ) : session.heatmapHistory && session.heatmapHistory.length > 0 ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                  Histórico de Heatmaps
                </label>
              </div>
              <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
                {session.heatmapHistory.map((h) => (
                  <button
                    key={h.id}
                    onClick={() => setSelectedHeatmapId(h.id)}
                    className={`flex-shrink-0 px-3 py-2 rounded-lg text-xs font-bold border transition-all ${selectedHeatmapId === h.id ? "bg-emerald-500 text-white border-emerald-600" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}
                  >
                    {h.timestamp.split(",")[1]?.trim() || h.timestamp} -{" "}
                    {h.analysis.nota_final.toFixed(1)}
                  </button>
                ))}
              </div>
              {activeHeatmap && (
                <div className="min-h-[280px]">
                  <HeatmapScore
                analysis={activeHeatmap}
                analysisScope={heatmapAnalysisScope}
              />
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-48 text-center p-6 opacity-60 text-slate-400">
              <svg
                className="w-12 h-12 mb-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                />
              </svg>
              <p className="text-sm font-medium">
                Nenhum Heatmap gerado ainda.
              </p>
              {!hasCriteriaForSession && (
                <p className="text-xs text-amber-600 mt-2">
                  Configure os critérios primeiro!
                </p>
              )}
              <button
                type="button"
                onClick={() => void handleFullAnalysis()}
                disabled={isAnalyzing || isAnalyzingHeatmap}
                className="mt-4 text-xs font-bold text-emerald-500 uppercase disabled:opacity-50"
              >
                {isAnalyzing || isAnalyzingHeatmap ? "Analisando…" : "Analisar"}
              </button>
            </div>
          )}
            </div>
          </div>

          {/* Coluna 2: Diagnóstico clássico */}
          <div className="min-h-0 flex flex-col overflow-hidden rounded-xl border border-slate-800/80 bg-[#161b22]">
            <div className="px-3 py-2 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
              <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                2. Diagnóstico clássico
              </p>
              <div className="flex items-center gap-1">
                {session.analysisHistory.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setShowEvolutionHistory(true)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-400"
                    title="Ver evolução"
                    aria-label="Ver evolução"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
                    </svg>
                  </button>
                )}
              </div>
            </div>
            <div className="flex-1 overflow-y-auto overflow-x-hidden p-3 space-y-3 min-h-0">
          {session.analysisHistory.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">
                  Histórico de Sessões
                </label>
                {session.analysisHistory.length > 1 && (
                  <button
                    onClick={() => setShowEvolutionHistory(true)}
                    className="text-[10px] font-bold text-emerald-500 hover:text-emerald-600"
                  >
                    Ver Evolução
                  </button>
                )}
              </div>
              <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
                {session.analysisHistory.map((h) => (
                  <button
                    key={h.id}
                    onClick={() => setSelectedHistoryId(h.id)}
                    className={`flex-shrink-0 px-3 py-2 rounded-lg text-xs font-bold border transition-all ${selectedHistoryId === h.id ? "bg-emerald-500 text-white border-emerald-600" : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"}`}
                  >
                    {h.timestamp.split(",")[1]?.trim() || h.timestamp} -{" "}
                    {h.result.score}%
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeAnalysis ? (
            <div className="space-y-6 animate-fade-in min-h-[280px]">
              <div className="text-center p-6 bg-slate-50 rounded-2xl border border-dashed border-slate-300">
                <div
                  className={`text-5xl font-black mb-2 ${activeAnalysis.score >= 70 ? "text-emerald-500" : activeAnalysis.score >= 50 ? "text-amber-500" : "text-red-500"}`}
                >
                  {activeAnalysis.score}%
                </div>
                <p className="text-xs font-bold text-slate-400 uppercase">
                  Score de Qualidade
                </p>

                {/* Mini trend indicator */}
                {session.analysisHistory.length > 1 &&
                  selectedHistoryId === session.analysisHistory[0].id && (
                    <div className="mt-3 pt-3 border-t border-slate-200">
                      {(() => {
                        const prevScore =
                          session.analysisHistory[1]?.result.score || 0;
                        const diff = activeAnalysis.score - prevScore;
                        if (diff > 0) {
                          return (
                            <span className="text-xs font-bold text-emerald-500 flex items-center justify-center gap-1">
                              <svg
                                className="w-3 h-3"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth="2"
                                  d="M5 10l7-7m0 0l7 7m-7-7v18"
                                />
                              </svg>
                              +{diff}% vs anterior
                            </span>
                          );
                        } else if (diff < 0) {
                          return (
                            <span className="text-xs font-bold text-red-500 flex items-center justify-center gap-1">
                              <svg
                                className="w-3 h-3"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth="2"
                                  d="M19 14l-7 7m0 0l-7-7m7 7V3"
                                />
                              </svg>
                              {diff}% vs anterior
                            </span>
                          );
                        }
                        return (
                          <span className="text-xs font-bold text-slate-400">
                            = Igual ao anterior
                          </span>
                        );
                      })()}
                    </div>
                  )}
              </div>

              <div className="space-y-3">
                <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                  <div className="w-1.5 h-4 bg-emerald-500 rounded-full"></div>{" "}
                  Pontos de Sucesso
                </h4>
                <ul className="space-y-2">
                  {(activeAnalysis.strengths ?? []).map((s, i) => (
                    <li
                      key={i}
                      className="text-sm text-slate-600 bg-emerald-50 p-3 rounded-xl border border-emerald-100 flex gap-2"
                    >
                      <span className="text-emerald-500">★</span> {s}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-3">
                <h4 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                  <div className="w-1.5 h-4 bg-amber-500 rounded-full"></div>{" "}
                  Oportunidades
                </h4>
                <ul className="space-y-2">
                  {(activeAnalysis.improvements ?? []).map((s, i) => (
                    <li
                      key={i}
                      className="text-sm text-slate-600 bg-amber-50 p-3 rounded-xl border border-amber-100 flex gap-2"
                    >
                      <span className="text-amber-500">!</span> {s}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="p-4 bg-slate-900 rounded-2xl">
                <h4 className="text-[10px] font-bold text-emerald-400 uppercase mb-2">
                  Feedback Estratégico
                </h4>
                <p className="text-sm text-slate-200 italic leading-relaxed">
                  "{activeAnalysis.coachingTips ?? ""}"
                </p>
                <div className="mt-4 pt-4 border-t border-slate-800">
                  <p className="text-[10px] text-slate-500 italic truncate">
                    Prompt:{" "}
                    {
                      session.analysisHistory.find(
                        (h) => h.id === selectedHistoryId,
                      )?.promptUsed
                    }
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-48 text-center p-6 opacity-60 text-slate-400">
              <svg
                className="w-12 h-12 mb-4"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M13 10V3L4 14h7v7l9-11h-7z"
                />
              </svg>
              <p className="text-sm font-medium">
                Nenhuma análise realizada para esta sessão.
              </p>
              <button
                type="button"
                onClick={() => void handleFullAnalysis()}
                disabled={isAnalyzing || isAnalyzingHeatmap}
                className="mt-4 text-xs font-bold text-emerald-500 uppercase disabled:opacity-50"
              >
                {isAnalyzing || isAnalyzingHeatmap ? "Analisando…" : "Analisar"}
              </button>
            </div>
          )}
            </div>
          </div>

          {/* Coluna 3: Chat com o Coach */}
          <div className="min-h-0 flex flex-col overflow-hidden min-h-[320px] xl:min-h-0">
            <CoachChatPanel
              messages={coachChatMessages}
              input={coachChatInput}
              onInputChange={setCoachChatInput}
              onSend={() => void handleCoachChatSend()}
              isSending={isCoachChatSending}
              isLoadingHistory={isLoadingCoachChatHistory}
              endRef={coachChatEndRef}
            />
          </div>
        </div>
        {showConversationHistory && (
        <section
          aria-label={isKommoCrmSession ? "Notas do CRM Kommo" : "Histórico da conversa"}
          className={`shrink-0 overflow-hidden flex flex-col border-t border-slate-800/80 bg-[#0a0d12] w-full min-w-0 ${
            isKommoCrmSession
              ? "min-h-[8rem] max-h-[min(42dvh,28rem)] sm:max-h-[min(38dvh,32rem)] lg:max-h-[min(36dvh,30rem)]"
              : "max-h-[min(28dvh,16rem)]"
          }`}
        >
          {isKommoCrmSession && (
            <div className="px-4 py-2 border-b border-slate-800/60 flex items-center justify-between shrink-0">
              <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">
                Notas do CRM (Kommo)
              </p>
              {messagesLoading && session.messages.length === 0 && (
                <span className="text-[10px] text-slate-500 flex items-center gap-1.5">
                  <span className="w-3 h-3 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                  Carregando notas…
                </span>
              )}
            </div>
          )}
        <div
          ref={messagesContainerRef}
          className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-4 space-y-3 flex flex-col min-h-0 min-w-0 w-full"
        >
          {/* Barra de paginação: Ver mais / Voltar / Carregar mais */}
          {session.messages.length > 0 && (
            <div className="flex-shrink-0 flex flex-wrap items-center gap-2 mb-4 pb-2 border-b border-slate-200">
              {messagesLoading ? (
                <span className="text-sm text-slate-500 flex items-center gap-2">
                  <svg className="animate-spin h-4 w-4 text-emerald-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" aria-hidden>
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                  </svg>
                  Carregando mensagens…
                </span>
              ) : (
                <>
                  {showFromTop > MESSAGES_PAGE_SIZE && (
                    <button
                      type="button"
                      onClick={() => setShowFromTop(MESSAGES_PAGE_SIZE)}
                      className="px-3 py-1.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                    >
                      Voltar às primeiras 500
                    </button>
                  )}
                  {showFromTop < session.messages.length && (
                    <button
                      type="button"
                      onClick={() => setShowFromTop(session.messages.length)}
                      className="px-3 py-1.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                    >
                      Exibir mais ({session.messages.length - showFromTop} carregadas)
                    </button>
                  )}
                  {session.messagesHasMore && (
                    <button
                      type="button"
                      onClick={() => {
                        const oldest = visibleMessages[0];
                        const before = oldest?.rawTimestamp ?? 0;
                        if (before && onLoadMoreMessages) onLoadMoreMessages(session.id, before);
                      }}
                      className="px-3 py-1.5 text-sm font-medium text-emerald-700 bg-emerald-100 hover:bg-emerald-200 rounded-lg transition-colors"
                    >
                      {showFromTop > MESSAGES_PAGE_SIZE ? "Carregar mais 500" : "Ver mais"}
                    </button>
                  )}
                </>
              )}
            </div>
          )}

          {messagesLoading && session.messages.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-slate-500">
              <span className="flex items-center gap-2">
                <svg className="animate-spin h-6 w-6 text-emerald-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z" />
                </svg>
                {isKommoCrmSession ? "Carregando notas do CRM…" : "Carregando mensagens…"}
              </span>
            </div>
          ) : session.messages.length === 0 && isKommoCrmSession ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center text-slate-500 px-6 py-8">
              <p className="text-sm font-medium text-slate-400">
                Nenhuma nota do Kommo encontrada para este lead.
              </p>
              <p className="text-xs text-slate-500 mt-2 max-w-md">
                As notas do CRM aparecem aqui quando existirem no Kommo. Use o botão Analisar no topo para gerar heatmap e diagnóstico clássico.
              </p>
            </div>
          ) : (
          visibleMessages.map((m) => {
            const instanceId = session.id.includes("-")
              ? session.id.substring(0, session.id.lastIndexOf("-"))
              : session.id;
            const rawContactJid =
              session.contactJid ||
              (session.id.includes("-")
                ? session.id.substring(session.id.lastIndexOf("-") + 1)
                : "");
            // Garantir JID completo para a API de mídia (backend espera ex: 5511999999999@s.whatsapp.net)
            const contactJid = (() => {
              if (!rawContactJid) return rawContactJid;
              if (rawContactJid.includes("@")) return rawContactJid;
              if (rawContactJid.includes(":")) return rawContactJid; // participante em grupo ou sufixo
              const digits = rawContactJid.replace(/\D/g, "");
              if (digits.length >= 10 && digits.length <= 15 && /^\d+$/.test(digits))
                return digits + "@s.whatsapp.net";
              return rawContactJid;
            })();
            const isKommoCrmNote = isKommoNoteMessageId(m.id);
            const noteDisplayText = isKommoCrmNote
              ? normalizeKommoNoteText(m.text)
              : m.text;
            const noteParts = isKommoCrmNote
              ? parseKommoNoteDisplayParts(noteDisplayText)
              : [];

            const isAudio =
              !isKommoCrmNote &&
              (m.mediaType === "audio" ||
              /[♫🎵]?\s*Áudio\s*\(\d+s\)/.test(m.text.trim()));
            const audioSrc =
              isAudio && contactJid
                ? getMediaUrl(instanceId, contactJid, m.id, m.sender === "agent")
                : null;
            const isImage = m.mediaType === "image" || m.mediaType === "sticker";
            const isVideo = m.mediaType === "video";
            const isDocument = m.mediaType === "document";
            const mediaSrc =
              contactJid && (isImage || isVideo || isDocument)
                ? getMediaUrl(instanceId, contactJid, m.id, m.sender === "agent")
                : null;

            const shouldAlignLeft = isKommoCrmNote || m.sender !== "agent";

            return (
              <div
                key={m.id}
                className={`flex w-full min-w-0 ${shouldAlignLeft ? "justify-start" : "justify-end"} animate-fade-in`}
              >
                <div
                  className={`${
                    isKommoCrmNote
                      ? "w-full max-w-full min-w-0"
                      : "max-w-[70%]"
                  } p-3 rounded-xl shadow-sm ${
                    shouldAlignLeft ? "bg-white" : "bg-[#dcf8c6]"
                  } ${isKommoCrmNote ? "border border-emerald-200/70" : ""}`}
                >
                  {isKommoCrmNote ? (
                    <div className="space-y-1.5 min-w-0">
                      <p className="text-[11px] font-bold uppercase tracking-wide text-emerald-800 mb-2">
                        Nota Kommo CRM
                      </p>
                      <div className="text-sm text-slate-800 leading-relaxed space-y-2 min-w-0">
                        {noteParts.map((part) => {
                          if (!part.label && !part.value) {
                            return (
                              <div
                                key={part.key}
                                className="h-1"
                                aria-hidden
                              />
                            );
                          }
                          if (part.label) {
                            return (
                              <div
                                key={part.key}
                                className="min-w-0 break-words [overflow-wrap:anywhere]"
                              >
                                <span className="font-semibold text-emerald-900">
                                  {part.label}:
                                </span>{" "}
                                <span className="font-normal text-slate-800 whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                  {part.value}
                                </span>
                              </div>
                            );
                          }
                          return (
                            <div
                              key={part.key}
                              className="min-w-0 font-normal text-slate-800 whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
                            >
                              {part.value}
                            </div>
                          );
                        })}
                      </div>
                      <p className="text-[10px] text-slate-500 mt-2 text-right">
                        {m.timestamp}
                      </p>
                    </div>
                  ) : audioSrc ? (
                    <div className="audio-message-wrap space-y-2">
                      <audio
                        controls
                        preload="metadata"
                        className="w-full max-w-[280px] h-10"
                        src={audioSrc}
                        aria-label={`Áudio ${m.timestamp}`}
                        onError={(e) => {
                          const el = e.currentTarget;
                          const wrap = el.closest(".audio-message-wrap");
                          if (wrap) {
                            const fallback = wrap.querySelector(".audio-fallback");
                            if (fallback) (fallback as HTMLElement).classList.remove("hidden");
                            el.classList.add("hidden");
                          }
                        }}
                      >
                        Seu navegador não suporta áudio.{" "}
                        <a href={audioSrc} target="_blank" rel="noopener noreferrer">
                          Baixar áudio
                        </a>
                      </audio>
                      <p className="audio-fallback hidden text-sm font-normal text-slate-800">
                        {m.text}
                      </p>
                      <p className="text-[10px] text-slate-400 text-right">
                        {m.timestamp}
                      </p>
                    </div>
                  ) : mediaSrc && isImage ? (
                    <div className="space-y-2">
                      <img
                        src={mediaSrc}
                        alt={m.text || "Imagem"}
                        className="max-w-full max-h-[280px] rounded-lg object-contain"
                        loading="lazy"
                        onError={(e) => {
                          const el = e.currentTarget;
                          const wrap = el.closest(".space-y-2");
                          if (wrap) {
                            const fallback = wrap.querySelector(".media-fallback");
                            if (fallback) (fallback as HTMLElement).classList.remove("hidden");
                            el.classList.add("hidden");
                          }
                        }}
                      />
                      <p className="media-fallback hidden text-sm font-normal text-slate-800">{m.text || "[Imagem]"}</p>
                      {m.text && <p className="text-sm font-normal text-slate-700">{m.text}</p>}
                      <p className="text-[10px] text-slate-400 text-right">{m.timestamp}</p>
                    </div>
                  ) : mediaSrc && isVideo ? (
                    <div className="space-y-2">
                      <video
                        controls
                        preload="metadata"
                        className="max-w-full max-h-[280px] rounded-lg"
                        src={mediaSrc}
                        onError={(e) => {
                          const el = e.currentTarget;
                          const wrap = el.closest(".space-y-2");
                          if (wrap) {
                            const fallback = wrap.querySelector(".media-fallback");
                            if (fallback) (fallback as HTMLElement).classList.remove("hidden");
                            el.classList.add("hidden");
                          }
                        }}
                      >
                        <a href={mediaSrc} target="_blank" rel="noopener noreferrer" className="text-sm text-emerald-600">
                          Abrir vídeo
                        </a>
                      </video>
                      <p className="media-fallback hidden text-sm font-normal text-slate-800">{m.text || "[Vídeo]"}</p>
                      {m.text && <p className="text-sm font-normal text-slate-700">{m.text}</p>}
                      <p className="text-[10px] text-slate-400 text-right">{m.timestamp}</p>
                    </div>
                  ) : mediaSrc && isDocument ? (
                    <div className="space-y-2">
                      <a
                        href={mediaSrc}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-medium text-emerald-600 hover:underline"
                      >
                        📄 {m.text || "Abrir documento"}
                      </a>
                      <p className="text-[10px] text-slate-400 text-right">{m.timestamp}</p>
                    </div>
                  ) : (
                    <>
                      <p className="text-sm font-normal text-slate-800">{m.text}</p>
                      <p className="text-[10px] text-slate-400 mt-1 text-right">
                        {m.timestamp}
                      </p>
                    </>
                  )}
                </div>
              </div>
            );
          })
          )}
        </div>
        </section>
        )}

        </>
        )}
      </div>
    </div>
  );
};
