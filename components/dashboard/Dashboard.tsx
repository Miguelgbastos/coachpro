import { DashboardProps, SourceStats } from "./types";
import { fetchDashboardInsights } from "@/src/services/dashboard-api";
import type {
  DashboardInsightsResult,
  DashboardDataForInsights,
  SalesScript,
} from "@/types";
import { useEffect, useMemo, useState } from "react";
import { supabasePersistence } from "@/src/services/supabase-persistence";
import { generateIdealScriptFromClosedSales } from "@/geminiService";
import { SalesScriptModal } from "../sales-script/SalesScriptModal";
import { EmbedLinkModal } from "./EmbedLinkModal";
import { ConfirmRemoveInstanceModal } from "./ConfirmRemoveInstanceModal";
import { showErrorToUser } from "@/src/utils/error-handler";
import { formatDisplayName } from "@/src/utils/name-format";
import type { ConnectionInstance } from "../sidebar/types";
import {
  fetchFrameworksByIds,
  type FrameworkRow,
} from "@/src/services/framework-service";
import {
  getDashboardScopeForFrameworks,
  type AdherenceMetricKey,
  type PillarKey,
} from "@/src/utils/framework-dashboard-scope";
import { DashboardCriteriaEditFlow } from "./DashboardCriteriaEditFlow";

const PILARES = [
  { key: "estrutura", label: "ESTRUTURA", emoji: "📋" },
  { key: "spiced", label: "SPIN", emoji: "🔍" },
  { key: "solucao", label: "SOLUÇÃO", emoji: "💡" },
  { key: "objeções", label: "OBJEÇÕES", emoji: "🛡️" },
  { key: "rapport", label: "RAPPORT", emoji: "🤝" },
] as const;

const getScoreColor = (nota: number, max = 10): string => {
  const pct = (nota / max) * 100;
  if (pct < 30) return "text-red-600 bg-red-100 border-red-200";
  if (pct < 70) return "text-amber-600 bg-amber-100 border-amber-200";
  return "text-emerald-600 bg-emerald-100 border-emerald-200";
};

const getBarColor = (nota: number, max = 10): string => {
  const pct = (nota / max) * 100;
  if (pct < 30) return "bg-red-500";
  if (pct < 70) return "bg-amber-500";
  return "bg-emerald-500";
};

const getConnectionStatusLabel = (status: ConnectionInstance["status"] | undefined) => {
  if (status === "active") return "Conectado";
  if (status === "connecting") return "Reconectando…";
  if (status === "inactive") return "Desligado";
  return "Desconhecido";
};

const getConnectionStatusBadgeClass = (status: ConnectionInstance["status"] | undefined) => {
  if (status === "active")
    return "bg-emerald-100 text-emerald-800 border border-emerald-200";
  if (status === "connecting")
    return "bg-amber-100 text-amber-800 border border-amber-200";
  if (status === "inactive")
    return "bg-slate-100 text-slate-600 border border-slate-200";
  return "bg-amber-50 text-amber-800 border border-amber-200";
};

/** Cor para percentual 0-100 (bloco sólido com texto branco) */
const getScoreColor100 = (value: number): string => {
  if (value >= 70) return "bg-emerald-500";
  if (value >= 40) return "bg-amber-500";
  return "bg-red-500";
};

const adherenceMetricValue = (
  source: SourceStats,
  metric: AdherenceMetricKey,
): number => {
  switch (metric) {
    case "diagnostico":
      return source.avgDiagnostico ?? 0;
    case "qualificacao":
      return source.avgQualificacao ?? 0;
    case "autoridade":
      return source.avgAutoridade ?? 0;
    case "probabilidade_fechamento":
      return source.avgProbabilidadeFechamento ?? 0;
    default:
      return 0;
  }
};

export const Dashboard: React.FC<DashboardProps> = ({
  userId,
  userName,
  sessions,
  connections,
  onRenameConnection,
  onDisconnectInstance,
  onReconnect,
  onCriteriaAnswersSaved,
  onLogout,
  onKommoWebhookRemoved,
}) => {
  const [aiInsights, setAiInsights] = useState<DashboardInsightsResult | null>(
    null,
  );
  const [isGeneratingInsights, setIsGeneratingInsights] = useState(false);
  const [insightsError, setInsightsError] = useState("");
  const [idealScript, setIdealScript] = useState<SalesScript | null>(null);
  const [loadingIdealScript, setLoadingIdealScript] = useState(false);
  const [generatingIdealScript, setGeneratingIdealScript] = useState(false);
  const [showIdealScriptModal, setShowIdealScriptModal] = useState(false);
  const [showEmbedModal, setShowEmbedModal] = useState(false);
  const [editingNameSourceId, setEditingNameSourceId] = useState<string | null>(
    null,
  );
  const [nameDraft, setNameDraft] = useState("");
  const [savingNameSourceId, setSavingNameSourceId] = useState<string | null>(
    null,
  );
  const [confirmRemove, setConfirmRemove] = useState<{
    sourceId: string;
    label: string;
  } | null>(null);
  const [removeSubmitError, setRemoveSubmitError] = useState<string | null>(null);
  const [removeSubmitting, setRemoveSubmitting] = useState(false);
  const [kommoWebhookUrl, setKommoWebhookUrl] = useState<string | null>(null);
  const [kommoWebhookCopied, setKommoWebhookCopied] = useState(false);
  const [removingKommoWebhook, setRemovingKommoWebhook] = useState(false);
  const [frameworksByInstanceId, setFrameworksByInstanceId] = useState<
    Record<string, FrameworkRow[]>
  >({});
  const [frameworksMapVersion, setFrameworksMapVersion] = useState(0);
  const [criteriaEditInstanceId, setCriteriaEditInstanceId] = useState<
    string | null
  >(null);

  const formatPhoneNumber = (raw?: string): string => {
    if (!raw) return "Sem telefone";
    const digits = raw.replace(/\D/g, "");

    // +55 (11) 99999-9999
    if (digits.length === 13 && digits.startsWith("55")) {
      return `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 9)}-${digits.slice(9)}`;
    }
    // +55 (11) 9999-9999
    if (digits.length === 12 && digits.startsWith("55")) {
      return `+55 (${digits.slice(2, 4)}) ${digits.slice(4, 8)}-${digits.slice(8)}`;
    }
    // (11) 99999-9999
    if (digits.length === 11) {
      return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
    }
    // (11) 9999-9999
    if (digits.length === 10) {
      return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    }

    return raw.startsWith("+") ? raw : `+${digits}`;
  };

  const resolveDisplayName = (sourceName: string, connectionName?: string) => {
    const fallback = formatDisplayName(userName || "Usuário") || "Usuário";
    const candidate = (connectionName || sourceName || "").trim();
    const looksLikeInstanceTime = /^inst[aâ]ncia\s+\d{1,2}:\d{2}:\d{2}$/i.test(
      candidate,
    );
    if (!candidate || looksLikeInstanceTime) return fallback;
    return formatDisplayName(candidate) || fallback;
  };

  useEffect(() => {
    if (!userId) return;
    setLoadingIdealScript(true);
    supabasePersistence
      .getIdealScript(userId, null)
      .then((s) => {
        setIdealScript(s ?? null);
        setLoadingIdealScript(false);
      })
      .catch(() => setLoadingIdealScript(false));
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    setKommoWebhookCopied(false);
    supabasePersistence
      .getKommoWebhook(userId)
      .then((row) => {
        if (cancelled) return;
        const url = row?.status === "active" ? row.webhook_url : null;
        setKommoWebhookUrl(url?.trim() ? url : null);
      })
      .catch(() => {
        if (!cancelled) setKommoWebhookUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const closedSalesSessions = useMemo(
    () => sessions.filter((s) => s.markedAsSale === true),
    [sessions],
  );

  const handleGenerateIdealScript = async () => {
    if (!userId || closedSalesSessions.length === 0) return;
    setGeneratingIdealScript(true);
    setShowIdealScriptModal(true);
    try {
      const script =
        await generateIdealScriptFromClosedSales(closedSalesSessions);
      await supabasePersistence.saveIdealScript(userId, null, script);
      setIdealScript(script);
    } catch (error) {
      showErrorToUser(error, "Erro ao gerar script ideal");
      setShowIdealScriptModal(false);
    } finally {
      setGeneratingIdealScript(false);
    }
  };

  // Agrupar sessões por fonte (instância)
  const sourceStats = useMemo(() => {
    const statsMap = new Map<string, SourceStats>();

    // Garantir cartão da instância mesmo sem sessões ainda
    connections.forEach((conn) => {
      if (!statsMap.has(conn.id)) {
        statsMap.set(conn.id, {
          sourceId: conn.id,
          sourceName: conn.name || `Fonte ${conn.id.slice(-6)}`,
          totalSessions: 0,
          totalAnalyses: 0,
          averageScore: 0,
          heatmaps: [],
          averageHeatmap: {
            estrutura: 0,
            spiced: 0,
            solucao: 0,
            objeções: 0,
            rapport: 0,
            nota_final: 0,
          },
        });
      }
    });

    sessions.forEach((session) => {
      // Extrair sourceId do sessionId (formato: instanceId-contactJid)
      // O sessionId é criado como `${instanceId}-${clientJid}`, então precisamos pegar tudo antes do último '-'
      // Mas pode ter múltiplos '-' no clientJid, então vamos usar uma abordagem diferente
      // Vamos procurar o instanceId nas connections que corresponde ao início do sessionId
      let sourceId = "";
      let sourceName = "Fonte Desconhecida";

      // Tentar encontrar a conexão que corresponde ao início do sessionId
      for (const conn of connections) {
        if (session.id.startsWith(conn.id + "-")) {
          sourceId = conn.id;
          sourceName = conn.name;
          break;
        }
      }

      // Se não encontrou, tentar extrair do formato padrão
      if (!sourceId) {
        // Assumir que instanceId começa com "instance-"
        const match = session.id.match(/^(instance-[^-]+)/);
        if (match) {
          sourceId = match[1];
          const connection = connections.find((c) => c.id === sourceId);
          sourceName = connection?.name || `Fonte ${sourceId.slice(-6)}`;
        } else {
          // Fallback: usar primeira parte antes do primeiro '-'
          sourceId = session.id.split("-")[0];
          const connection = connections.find((c) => c.id === sourceId);
          sourceName = connection?.name || `Fonte ${sourceId.slice(-6)}`;
        }
      }

      if (!statsMap.has(sourceId)) {
        statsMap.set(sourceId, {
          sourceId,
          sourceName,
          totalSessions: 0,
          totalAnalyses: 0,
          averageScore: 0,
          heatmaps: [],
          averageHeatmap: {
            estrutura: 0,
            spiced: 0,
            solucao: 0,
            objeções: 0,
            rapport: 0,
            nota_final: 0,
          },
        });
      }

      const stats = statsMap.get(sourceId)!;
      stats.totalSessions++;

      // Coletar heatmaps
      if (session.heatmapHistory && session.heatmapHistory.length > 0) {
        session.heatmapHistory.forEach((entry) => {
          stats.heatmaps.push(entry.analysis);
        });
      }

      // Coletar análises clássicas
      if (session.analysisHistory.length > 0) {
        stats.totalAnalyses += session.analysisHistory.length;
      }
    });

    // Calcular médias
    const finalStats: SourceStats[] = [];
    statsMap.forEach((stats, sourceId) => {
      // Calcular média de score das análises clássicas
      let totalScore = 0;
      let scoreCount = 0;
      sessions
        .filter((s) => s.id.startsWith(`${sourceId}-`))
        .forEach((session) => {
          session.analysisHistory.forEach((analysis) => {
            totalScore += analysis.result.score;
            scoreCount++;
          });
        });
      stats.averageScore = scoreCount > 0 ? totalScore / scoreCount : 0;

      // Calcular média dos heatmaps
      if (stats.heatmaps.length > 0) {
        const getObjeçõesNota = (h: (typeof stats.heatmaps)[0]) => {
          const a = h.analise as Record<string, { nota: number } | undefined>;
          return (a.objeções ?? a.objecoes)?.nota ?? 0;
        };
        const totals = stats.heatmaps.reduce(
          (acc, h) => ({
            estrutura: acc.estrutura + (h.analise.estrutura?.nota ?? 0),
            spiced: acc.spiced + (h.analise.spiced?.nota ?? 0),
            solucao: acc.solucao + (h.analise.solucao?.nota ?? 0),
            objeções: acc.objeções + getObjeçõesNota(h),
            rapport: acc.rapport + (h.analise.rapport?.nota ?? 0),
            nota_final: acc.nota_final + h.nota_final,
          }),
          {
            estrutura: 0,
            spiced: 0,
            solucao: 0,
            objeções: 0,
            rapport: 0,
            nota_final: 0,
          },
        );

        stats.averageHeatmap = {
          estrutura: totals.estrutura / stats.heatmaps.length,
          spiced: totals.spiced / stats.heatmaps.length,
          solucao: totals.solucao / stats.heatmaps.length,
          objeções: totals.objeções / stats.heatmaps.length,
          rapport: totals.rapport / stats.heatmaps.length,
          nota_final: totals.nota_final / stats.heatmaps.length,
        };

        let sumD = 0,
          countD = 0,
          sumQ = 0,
          countQ = 0,
          sumA = 0,
          countA = 0,
          sumP = 0,
          countP = 0;
        stats.heatmaps.forEach((h) => {
          if (typeof h.nota_diagnostico === "number") {
            sumD += h.nota_diagnostico;
            countD++;
          }
          if (typeof h.nota_qualificacao === "number") {
            sumQ += h.nota_qualificacao;
            countQ++;
          }
          if (typeof h.nota_autoridade === "number") {
            sumA += h.nota_autoridade;
            countA++;
          }
          if (typeof h.probabilidade_fechamento === "number") {
            sumP += h.probabilidade_fechamento;
            countP++;
          }
        });
        if (countD > 0) stats.avgDiagnostico = sumD / countD;
        if (countQ > 0) stats.avgQualificacao = sumQ / countQ;
        if (countA > 0) stats.avgAutoridade = sumA / countA;
        if (countP > 0) stats.avgProbabilidadeFechamento = sumP / countP;
      }

      finalStats.push(stats);
    });

    return finalStats.sort(
      (a, b) => b.averageHeatmap.nota_final - a.averageHeatmap.nota_final,
    );
  }, [sessions, connections]);

  const instanceIdsForFrameworks = useMemo(() => {
    const ids = new Set<string>();
    connections.forEach((c) => ids.add(c.id));
    sourceStats.forEach((s) => ids.add(s.sourceId));
    return [...ids];
  }, [connections, sourceStats]);

  useEffect(() => {
    if (!userId || instanceIdsForFrameworks.length === 0) return;
    let cancelled = false;
    void (async () => {
      const next: Record<string, FrameworkRow[]> = {};
      await Promise.all(
        instanceIdsForFrameworks.map(async (instanceId) => {
          const saved = await supabasePersistence.getCriteriaAnswers(
            userId,
            instanceId,
          );
          const idsFromAnswers = saved?.answers?.selectedFrameworkIds;
          const fid = saved?.framework_id;
          const idList =
            Array.isArray(idsFromAnswers) && idsFromAnswers.length > 0
              ? idsFromAnswers
              : fid
                ? [fid]
                : [];
          const rows =
            idList.length > 0 ? await fetchFrameworksByIds(idList) : [];
          next[instanceId] = rows;
        }),
      );
      if (!cancelled) setFrameworksByInstanceId(next);
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, instanceIdsForFrameworks, frameworksMapVersion]);

  const overallAverage = useMemo(() => {
    if (sourceStats.length === 0) return null;
    const total = sourceStats.reduce(
      (sum, s) => sum + s.averageHeatmap.nota_final,
      0,
    );
    return total / sourceStats.length;
  }, [sourceStats]);

  /** Agregação de objeções de todos os heatmaps para o card Radar de Objeções */
  const objectionRadar = useMemo(() => {
    const byTipo = new Map<string, number>();
    let sessionsWithObjections = 0;
    sessions.forEach((session) => {
      let hasAny = false;
      session.heatmapHistory?.forEach((entry) => {
        const objs = entry.analysis?.objeções_identificadas;
        if (objs?.length) {
          hasAny = true;
          objs.forEach((o) => {
            const t = o.tipo?.trim() || "Outra";
            byTipo.set(t, (byTipo.get(t) || 0) + 1);
          });
        }
      });
      if (hasAny) sessionsWithObjections++;
    });
    const list = Array.from(byTipo.entries())
      .map(([tipo, count]) => ({ tipo, count }))
      .sort((a, b) => b.count - a.count);
    const maxCount = list.length ? Math.max(...list.map((x) => x.count)) : 0;
    return { list, sessionsCount: sessionsWithObjections, maxCount };
  }, [sessions]);

  /** Dados consolidados do dashboard para enviar à IA de insights */
  const dashboardDataForInsights =
    useMemo((): DashboardDataForInsights | null => {
      if (sourceStats.length === 0) return null;
      const mediaGeral = overallAverage ?? 0;
      const pilares: Record<string, number> = {
        estrutura: 0,
        spiced: 0,
        solucao: 0,
        objeções: 0,
        rapport: 0,
      };
      sourceStats.forEach((s) => {
        pilares.estrutura += s.averageHeatmap.estrutura;
        pilares.spiced += s.averageHeatmap.spiced;
        pilares.solucao += s.averageHeatmap.solucao;
        pilares.objeções += s.averageHeatmap.objeções;
        pilares.rapport += s.averageHeatmap.rapport;
      });
      const n = sourceStats.length;
      pilares.estrutura /= n;
      pilares.spiced /= n;
      pilares.solucao /= n;
      pilares.objeções /= n;
      pilares.rapport /= n;

      const metodologias: Record<string, number> = {};
      const withD = sourceStats.filter(
        (s) => typeof s.avgDiagnostico === "number",
      );
      const withQ = sourceStats.filter(
        (s) => typeof s.avgQualificacao === "number",
      );
      const withA = sourceStats.filter(
        (s) => typeof s.avgAutoridade === "number",
      );
      const withP = sourceStats.filter(
        (s) => typeof s.avgProbabilidadeFechamento === "number",
      );
      if (withD.length)
        metodologias.diagnostico =
          withD.reduce((a, s) => a + (s.avgDiagnostico ?? 0), 0) / withD.length;
      if (withQ.length)
        metodologias.qualificacao =
          withQ.reduce((a, s) => a + (s.avgQualificacao ?? 0), 0) /
          withQ.length;
      if (withA.length)
        metodologias.autoridade =
          withA.reduce((a, s) => a + (s.avgAutoridade ?? 0), 0) / withA.length;
      if (withP.length)
        metodologias.probabilidade_fechamento =
          withP.reduce((a, s) => a + (s.avgProbabilidadeFechamento ?? 0), 0) /
          withP.length;

      return { mediaGeral, pilares, metodologias };
    }, [sourceStats, overallAverage]);

  const delays = [1000, 2000, 4000];
  const connectionById = useMemo(
    () => new Map(connections.map((c) => [c.id, c])),
    [connections],
  );

  /** Quantas instâncias estão realmente ligadas ao backend WhatsApp agora */
  const connectedLiveCount = useMemo(
    () => connections.filter((c) => c.status === "active").length,
    [connections],
  );

  const startEditingName = (sourceId: string) => {
    const currentName = connectionById.get(sourceId)?.name || "";
    setEditingNameSourceId(sourceId);
    setNameDraft(currentName);
  };

  const cancelEditingName = () => {
    setEditingNameSourceId(null);
    setNameDraft("");
  };

  const saveEditedName = async (sourceId: string) => {
    const trimmed = nameDraft.trim();
    if (!trimmed || !onRenameConnection) {
      cancelEditingName();
      return;
    }
    try {
      setSavingNameSourceId(sourceId);
      await onRenameConnection(sourceId, trimmed);
      cancelEditingName();
    } catch (error) {
      showErrorToUser(error, "Erro ao atualizar nome da instância");
    } finally {
      setSavingNameSourceId(null);
    }
  };

  const openRemoveInstanceModal = (sourceId: string) => {
    if (!onDisconnectInstance) return;
    const conn = connectionById.get(sourceId);
    const sourceRow = sourceStats.find((s) => s.sourceId === sourceId);
    const phoneLabel = formatPhoneNumber(conn?.phoneNumber);
    const displayName = resolveDisplayName(
      sourceRow?.sourceName ?? "",
      conn?.name,
    );
    setRemoveSubmitError(null);
    setConfirmRemove({ sourceId, label: `${phoneLabel} - ${displayName}` });
  };

  const closeRemoveInstanceModal = () => {
    if (removeSubmitting) return;
    setConfirmRemove(null);
    setRemoveSubmitError(null);
  };

  const handleConfirmRemoveInstance = async () => {
    if (!confirmRemove || !onDisconnectInstance) return;
    setRemoveSubmitting(true);
    setRemoveSubmitError(null);
    try {
      await Promise.resolve(onDisconnectInstance(confirmRemove.sourceId));
      setConfirmRemove(null);
    } catch (err) {
      setRemoveSubmitError(
        err instanceof Error
          ? err.message
          : "Não foi possível remover a instância.",
      );
    } finally {
      setRemoveSubmitting(false);
    }
  };

  const handleGenerateInsights = async () => {
    if (!dashboardDataForInsights || isGeneratingInsights) return;
    setIsGeneratingInsights(true);
    setInsightsError("");
    for (let i = 0; i < delays.length; i++) {
      try {
        const result = await fetchDashboardInsights(dashboardDataForInsights);
        setAiInsights(result);
        break;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Erro ao gerar insights";
        if (i === delays.length - 1) {
          setInsightsError(
            "Não foi possível gerar os insights no momento. Tente novamente mais tarde.",
          );
        } else {
          await new Promise((r) => setTimeout(r, delays[i]));
        }
      }
    }
    setIsGeneratingInsights(false);
  };

  return (
    <div className="min-h-screen w-full overflow-y-auto bg-slate-50 p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header */}
        <div className="mb-8 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Dashboard</h1>
            <p className="text-sm text-slate-500 mt-1">
              Visão consolidada de performance por fonte
            </p>
          </div>
          <div className="flex items-center gap-3">
            {onLogout && (
              <button
                type="button"
                onClick={() => void onLogout()}
                className="px-4 py-2 rounded-lg bg-white text-slate-700 text-sm font-bold border border-slate-200 hover:bg-slate-50 transition-colors"
                aria-label="Sair da conta"
                title="Sair"
              >
                Sair
              </button>
            )}
            <button
              onClick={() => setShowEmbedModal(true)}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium hover:bg-blue-700 transition-colors"
              title="Gerar link para compartilhar ou incorporar seu dashboard"
            >
              Compartilhar Dashboard
            </button>
          </div>
        </div>

        {/* Top KPIs - cards com barra lateral e ícone */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
          <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm relative overflow-hidden">
            <div
              className="absolute top-0 left-0 w-1 h-full bg-emerald-500"
              aria-hidden
            />
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Média Geral
                </p>
                <h2 className="text-4xl font-bold text-slate-900">
                  {overallAverage != null ? overallAverage.toFixed(1) : "0.0"}
                  <span className="text-base font-normal text-slate-400 ml-1">
                    /10
                  </span>
                </h2>
              </div>
              <div
                className="p-2 bg-emerald-50 rounded-lg text-emerald-600"
                aria-hidden
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M13 10V3L4 14h7v7l9-11h-7z"
                  />
                </svg>
              </div>
            </div>
            <div className="mt-4 text-sm text-slate-500">
              Nota média de todas as fontes (heatmap)
            </div>
          </div>
          <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm relative overflow-hidden">
            <div
              className="absolute top-0 left-0 w-1 h-full bg-blue-500"
              aria-hidden
            />
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Total de Sessões
                </p>
                <h2 className="text-4xl font-bold text-slate-900">
                  {sessions.length}
                </h2>
              </div>
              <div
                className="p-2 bg-blue-50 rounded-lg text-blue-600"
                aria-hidden
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"
                  />
                </svg>
              </div>
            </div>
            <div className="mt-4 text-sm text-slate-500">
              Conversas monitoradas
            </div>
          </div>
          <div className="bg-white rounded-xl p-5 border border-slate-200 shadow-sm relative overflow-hidden">
            <div
              className="absolute top-0 left-0 w-1 h-full bg-purple-500"
              aria-hidden
            />
            <div className="flex justify-between items-start">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Instâncias ligadas
                </p>
                <h2 className="text-4xl font-bold text-slate-900">
                  {connectedLiveCount}
                </h2>
              </div>
              <div
                className="p-2 bg-purple-50 rounded-lg text-purple-600"
                aria-hidden
              >
                <svg
                  className="w-5 h-5"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
                  />
                </svg>
              </div>
            </div>
            <div className="mt-4 text-sm text-slate-500">
              WhatsApp conectado ao servidor neste momento
            </div>
          </div>
        </div>

        {/* Integração Kommo CRM (webhook por utilizador) */}
        {kommoWebhookUrl ? (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 mb-8">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-900 uppercase tracking-wider">
                  Kommo CRM
                </h3>
                <p className="text-sm text-slate-500 mt-1">
                  Webhook ativo para receber payloads do CRM.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-3 w-full md:w-auto min-w-0">
                <input
                  value={kommoWebhookUrl}
                  readOnly
                  className="w-full md:w-[520px] max-w-full px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-slate-800 text-xs sm:text-sm font-mono"
                  aria-label="Webhook Kommo CRM"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(kommoWebhookUrl);
                      setKommoWebhookCopied(true);
                      window.setTimeout(
                        () => setKommoWebhookCopied(false),
                        2000,
                      );
                    } catch {
                      setKommoWebhookCopied(true);
                      window.setTimeout(
                        () => setKommoWebhookCopied(false),
                        2000,
                      );
                    }
                  }}
                  className="px-4 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-black hover:bg-blue-700 transition-colors min-w-[140px]"
                  aria-label="Copiar webhook Kommo"
                >
                  {kommoWebhookCopied ? "Copiado" : "Copiar webhook"}
                </button>
                <button
                  type="button"
                  disabled={removingKommoWebhook}
                  onClick={async () => {
                    if (!userId || !kommoWebhookUrl) return;
                    try {
                      setRemovingKommoWebhook(true);
                      await supabasePersistence.removeKommoWebhook(userId);
                      setKommoWebhookUrl(null);
                      setKommoWebhookCopied(false);
                      void onKommoWebhookRemoved?.();
                    } catch (error) {
                      showErrorToUser(error, "Erro ao excluir webhook Kommo");
                    } finally {
                      setRemovingKommoWebhook(false);
                    }
                  }}
                  className="px-4 py-2.5 rounded-xl border border-red-200 bg-red-50 text-red-700 text-sm font-black hover:bg-red-100 transition-colors disabled:opacity-50 min-w-[140px]"
                  aria-label="Excluir webhook Kommo"
                >
                  {removingKommoWebhook ? "Excluindo..." : "Excluir webhook"}
                </button>
              </div>
            </div>
          </div>
        ) : null}

        {/* Instâncias Ativas */}
        {sourceStats.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 border border-slate-200 text-center">
            <svg
              className="w-16 h-16 mx-auto text-slate-300 mb-4"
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
            <p className="text-slate-400 font-medium">
              Nenhuma instância ativa
            </p>
            <p className="text-xs text-slate-300 mt-1">
              Conecte o WhatsApp ou use o Kommo CRM (webhook) para ver os indicadores por instância
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            <h2 className="text-lg font-bold text-slate-900">
              Desempenho por instância
            </h2>
            <p className="text-xs text-slate-500 mb-2">
              Inclui dados em cache mesmo se o WhatsApp estiver desligado; o estado de ligação é o badge ao lado do nome.
            </p>
            {sourceStats.map((source) => {
              const frameworksForSource =
                frameworksByInstanceId[source.sourceId];
              const dashboardScope = getDashboardScopeForFrameworks(
                frameworksForSource === undefined ? undefined : frameworksForSource,
              );
              const pillarCards = PILARES.filter((pilar) =>
                dashboardScope.pillarKeys.includes(pilar.key as PillarKey),
              );

              return (
              <div
                key={source.sourceId}
                className="bg-white rounded-2xl border border-slate-200 shadow-sm"
              >
                {/* Instance Header */}
                <div className="p-6 border-b border-slate-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                  {(() => {
                    const conn = connectionById.get(source.sourceId);
                    const phoneLabel = formatPhoneNumber(conn?.phoneNumber);
                    const displayName = resolveDisplayName(
                      source.sourceName,
                      conn?.name,
                    );
                    const isEditing = editingNameSourceId === source.sourceId;
                    const isSaving = savingNameSourceId === source.sourceId;
                    const status = conn?.status;
                    const statusLabel = conn
                      ? getConnectionStatusLabel(status)
                      : "Sem registo de ligação";
                    const statusClass = conn
                      ? getConnectionStatusBadgeClass(status)
                      : "bg-amber-50 text-amber-900 border border-amber-200";
                    const isRemoving =
                      confirmRemove?.sourceId === source.sourceId &&
                      removeSubmitting;
                    return (
                      <div>
                        <div className="flex items-center gap-3 flex-wrap">
                          {!isEditing ? (
                            <h3 className="text-xl font-bold text-slate-900">
                              {phoneLabel} - {displayName}
                            </h3>
                          ) : (
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-sm font-semibold text-slate-700">
                                {phoneLabel}
                              </span>
                              <span className="text-slate-300">-</span>
                              <input
                                type="text"
                                value={nameDraft}
                                onChange={(e) => setNameDraft(e.target.value)}
                                className="px-3 py-1.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                placeholder="Nome da instância"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={() => saveEditedName(source.sourceId)}
                                disabled={isSaving}
                                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60"
                              >
                                {isSaving ? "Salvando..." : "Salvar"}
                              </button>
                              <button
                                type="button"
                                onClick={cancelEditingName}
                                disabled={isSaving}
                                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-100 text-slate-700 hover:bg-slate-200"
                              >
                                Cancelar
                              </button>
                            </div>
                          )}
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${statusClass}`}
                            title={
                              conn
                                ? `Estado reportado pelo servidor: ${status}`
                                : "Esta fonte aparece por causa de conversas em cache; pode não haver WhatsApp ligado."
                            }
                          >
                            {statusLabel}
                          </span>
                          {!isEditing && conn?.status !== "active" && onReconnect && (
                            <button
                              type="button"
                              onClick={() => onReconnect(source.sourceId)}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-50 text-amber-800 hover:bg-amber-100 border border-amber-200"
                            >
                              Reconectar
                            </button>
                          )}
                          {!isEditing && onDisconnectInstance && (
                            <button
                              type="button"
                              disabled={isRemoving}
                              onClick={() => openRemoveInstanceModal(source.sourceId)}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-50 text-red-700 hover:bg-red-100 border border-red-200 disabled:opacity-60"
                            >
                              {isRemoving ? "A remover…" : "Remover instância"}
                            </button>
                          )}
                          {!isEditing && (
                            <button
                              type="button"
                              onClick={() => startEditingName(source.sourceId)}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            >
                              Editar nome
                            </button>
                          )}
                          {!isEditing && userId && (
                            <button
                              type="button"
                              onClick={() =>
                                setCriteriaEditInstanceId(source.sourceId)
                              }
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-blue-50 text-blue-800 hover:bg-blue-100 border border-blue-200"
                              aria-label="Editar respostas do questionário de onboarding desta instância"
                              title="Alterar frameworks, modo e respostas guardadas no Supabase"
                            >
                              Editar questionário
                            </button>
                          )}
                        </div>
                        <div className="flex items-center gap-4 mt-2 text-sm text-slate-500">
                          <span>{source.totalSessions} sessões</span>
                          <span
                            className="w-1 h-1 rounded-full bg-slate-300"
                            aria-hidden
                          />
                          <span>{source.heatmaps.length} heatmaps</span>
                          <span
                            className="w-1 h-1 rounded-full bg-slate-300"
                            aria-hidden
                          />
                          <span>{source.totalAnalyses} análises completas</span>
                        </div>
                      </div>
                    );
                  })()}
                  <div className="flex flex-col items-end">
                    <div className="flex items-baseline gap-1">
                      <span className="text-4xl font-black text-slate-900">
                        {source.averageHeatmap.nota_final.toFixed(1)}
                      </span>
                      <span className="text-sm font-medium text-slate-400">
                        / 10
                      </span>
                    </div>
                    <span className="text-xs uppercase tracking-wider font-semibold text-slate-400 mt-1">
                      Média Final
                    </span>
                  </div>
                </div>

                <div className="p-6">
                  {/* Análise de Pilares */}
                  <div className="mb-8">
                    <h4 className="text-sm font-semibold text-slate-800 mb-4 flex items-center">
                      Análise de Pilares
                      <div
                        className="h-px bg-slate-100 flex-grow ml-4"
                        aria-hidden
                      />
                    </h4>
                    {/* Heatmap Grid */}
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
                      {pillarCards.map((pilar) => {
                        const nota = source.averageHeatmap[
                          pilar.key as keyof typeof source.averageHeatmap
                        ] as number;
                        const intensidade = Math.min(100, (nota / 10) * 100);

                        return (
                          <div
                            key={pilar.key}
                            className="bg-slate-50 rounded-xl border border-slate-100 p-4 hover:border-slate-300 transition-colors"
                          >
                            <div className="flex justify-between items-start mb-3">
                              <div className="flex items-center gap-2 text-slate-600">
                                <span>{pilar.emoji}</span>
                                <span className="text-sm font-semibold">
                                  {pilar.label}
                                </span>
                              </div>
                              <div
                                className={`px-2 py-0.5 rounded text-xs font-bold border ${getScoreColor(nota)}`}
                              >
                                {nota.toFixed(1)}
                              </div>
                            </div>
                            <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                              <div
                                className={`h-full ${getBarColor(nota)} transition-all duration-500`}
                                style={{
                                  width: `${Math.max(intensidade, 2)}%`,
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Aderência a Metodologias */}
                  <div>
                    <h4 className="text-sm font-semibold text-slate-800 mb-4 flex items-center">
                      Aderência a Metodologias
                      <div
                        className="h-px bg-slate-100 flex-grow ml-4"
                        aria-hidden
                      />
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                      {dashboardScope.adherence.map((adMetric, idx) => {
                        const numValue = Math.round(
                          adherenceMetricValue(source, adMetric.metric),
                        );
                        const circleColor =
                          numValue === 0
                            ? "border-red-50 text-red-600"
                            : numValue >= 70
                              ? "border-emerald-50 text-emerald-600"
                              : numValue >= 40
                                ? "border-amber-50 text-amber-600"
                                : "border-red-50 text-red-600";
                        return (
                          <div
                            key={idx}
                            className="flex items-center justify-between p-4 rounded-xl border border-slate-100 bg-white shadow-[0_2px_10px_-4px_rgba(0,0,0,0.05)]"
                          >
                            <div>
                              <p className="text-xs text-slate-400 font-medium uppercase tracking-wider">
                                {adMetric.subtitle}
                              </p>
                              <p className="text-sm font-bold text-slate-800 mt-0.5">
                                {adMetric.title}
                              </p>
                            </div>
                            <div
                              className={`flex items-center justify-center w-12 h-12 rounded-full border-4 ${circleColor} bg-white`}
                            >
                              <span className="text-sm font-bold">
                                {numValue}%
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Card Footer */}
                <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 rounded-b-2xl flex flex-wrap justify-between items-center gap-3">
                  <span className="text-sm text-slate-500 font-medium">
                    Score Médio (Análises Clássicas)
                  </span>
                  <div className="flex items-center gap-4">
                    <span className="text-sm font-bold text-slate-900 bg-white px-3 py-1 rounded-md border border-slate-200 shadow-sm">
                      {source.averageScore > 0
                        ? `${source.averageScore.toFixed(1)}%`
                        : "—"}
                    </span>
                    <span className="text-slate-400 text-sm">
                      Ver detalhes no chat da conversa
                    </span>
                  </div>
                </div>
              </div>
            );
            })}
          </div>
        )}

        {/* Radar de Objeções */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex items-center gap-3 mb-2">
            <div
              className="p-2 bg-amber-50 rounded-lg text-amber-600"
              aria-hidden
            >
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7"
                />
              </svg>
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Radar de Objeções
              </h2>
              <p className="text-sm text-slate-500">
                Extraídas de {objectionRadar.sessionsCount} sessões avaliadas
              </p>
            </div>
          </div>
          {objectionRadar.list.length === 0 ? (
            <p className="text-slate-400 text-sm py-4">
              Nenhuma objeção extraída ainda. Analise conversas com heatmap para
              popular este radar.
            </p>
          ) : (
            <>
              <ul className="space-y-3 mt-4" role="list">
                {objectionRadar.list.map(({ tipo, count }) => (
                  <li key={tipo} className="flex flex-col gap-1">
                    <div className="flex justify-between items-baseline text-sm">
                      <span className="font-medium text-slate-700">{tipo}</span>
                      <span className="text-slate-500">
                        {count} {count === 1 ? "ocorrência" : "ocorrências"}
                      </span>
                    </div>
                    <div
                      className="h-2 bg-slate-100 rounded-full overflow-hidden"
                      role="progressbar"
                      aria-valuenow={count}
                      aria-valuemin={0}
                      aria-valuemax={objectionRadar.maxCount}
                    >
                      <div
                        className="h-full rounded-full bg-amber-500"
                        style={{
                          width: `${objectionRadar.maxCount ? (count / objectionRadar.maxCount) * 100 : 0}%`,
                        }}
                      />
                    </div>
                  </li>
                ))}
              </ul>
              <div className="mt-5 pt-4 border-t border-slate-100">
                <a
                  href="#"
                  className="text-sm font-medium text-amber-600 hover:text-amber-700 focus:outline-none focus:ring-2 focus:ring-amber-500 focus:ring-offset-2 rounded"
                  tabIndex={0}
                  aria-label="Ver Relatório de Perdas"
                >
                  Ver Relatório de Perdas
                </a>
              </div>
            </>
          )}
        </div>

        {/* Script ideal (a partir de vendas fechadas) */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex items-center gap-3 mb-2">
            <div
              className="p-2 bg-emerald-50 rounded-lg text-emerald-600"
              aria-hidden
            >
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M12 6v6l4 2m6-2a10 10 0 11-20 0 10 10 0 0120 0z"
                />
              </svg>
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">Script ideal</h2>
              <p className="text-sm text-slate-500">
                Baseado nas conversas marcadas como vendas fechadas
              </p>
            </div>
          </div>

          {loadingIdealScript ? (
            <p className="text-sm text-slate-400 py-4">Carregando...</p>
          ) : idealScript ? (
            <div className="py-2">
              <p className="text-sm font-bold text-slate-700 mb-2">
                {idealScript.titulo}
              </p>
              <p className="text-xs text-slate-500 line-clamp-2 mb-3">
                {idealScript.resumo_conversa}
              </p>
              <button
                type="button"
                onClick={() => setShowIdealScriptModal(true)}
                className="text-sm font-semibold text-emerald-600 hover:text-emerald-700"
              >
                Ver script completo
              </button>
            </div>
          ) : (
            <p className="text-sm text-slate-500 py-2">
              Gere um script único com base nas conversas marcadas como vendas
              fechadas.
            </p>
          )}

          <button
            type="button"
            onClick={handleGenerateIdealScript}
            disabled={closedSalesSessions.length < 1 || generatingIdealScript}
            className="mt-3 w-full py-2.5 px-4 text-sm font-semibold rounded-lg bg-emerald-50 text-emerald-600 hover:bg-emerald-100 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {generatingIdealScript
              ? "Gerando..."
              : closedSalesSessions.length < 1
                ? "Marque conversas como vendas fechadas para gerar"
                : "Gerar script ideal"}
          </button>
        </div>

        {/* Insights do Coach (IA) */}
        <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6">
          <div className="flex items-center gap-3 mb-4">
            <div
              className="p-2 bg-violet-50 rounded-lg text-violet-600"
              aria-hidden
            >
              <svg
                className="w-5 h-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
                />
              </svg>
            </div>
            <div>
              <h2 className="text-lg font-bold text-slate-900">
                Insights do Coach
              </h2>
              <p className="text-sm text-slate-500">
                Análise e plano de ação com base no desempenho do dashboard
              </p>
            </div>
          </div>
          {insightsError && (
            <p className="text-sm text-red-600 bg-red-50 p-3 rounded-lg border border-red-100 mb-4">
              {insightsError}
            </p>
          )}
          {!aiInsights ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <p className="text-slate-500 text-sm mb-4">
                {dashboardDataForInsights
                  ? "Clique no botão para a IA analisar o dashboard e sugerir diagnóstico, ações e recomendações."
                  : "Gere heatmaps e tenha dados no dashboard para poder gerar os insights."}
              </p>
              <button
                type="button"
                onClick={handleGenerateInsights}
                disabled={!dashboardDataForInsights || isGeneratingInsights}
                className="px-4 py-2 rounded-lg bg-violet-500 text-white font-medium text-sm hover:bg-violet-600 disabled:opacity-50 disabled:pointer-events-none focus:outline-none focus:ring-2 focus:ring-violet-500 focus:ring-offset-2"
                aria-label="Gerar insights com IA"
              >
                {isGeneratingInsights ? "Gerando..." : "Gerar insights com IA"}
              </button>
            </div>
          ) : (
            <div className="space-y-6 animate-fade-in">
              <div>
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
                  Diagnóstico
                </h4>
                <p className="text-sm text-slate-700 leading-relaxed">
                  {aiInsights.diagnostico}
                </p>
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">
                  Ações para esta semana
                </h4>
                <ol className="list-decimal list-inside space-y-2 text-sm text-slate-700">
                  {(aiInsights.acoes ?? []).map((acao, i) => (
                    <li key={i}>{acao}</li>
                  ))}
                </ol>
              </div>
              <div className="pt-4 border-t border-slate-100">
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3">
                  Recomendações
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {aiInsights.recomendacoes?.livro && (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                      <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">
                        Livro
                      </p>
                      <p className="text-sm font-medium text-slate-800">
                        {aiInsights.recomendacoes.livro.titulo}
                      </p>
                      <p className="text-xs text-slate-500">
                        {aiInsights.recomendacoes.livro.autor}
                      </p>
                    </div>
                  )}
                  {aiInsights.recomendacoes?.podcast && (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                      <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">
                        Podcast
                      </p>
                      <p className="text-sm font-medium text-slate-800">
                        {aiInsights.recomendacoes.podcast.programa}
                      </p>
                      <p className="text-xs text-slate-500">
                        {aiInsights.recomendacoes.podcast.episodio}
                      </p>
                    </div>
                  )}
                  {aiInsights.recomendacoes?.video && (
                    <div className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                      <p className="text-[10px] font-bold text-slate-400 uppercase mb-1">
                        Vídeo
                      </p>
                      <p className="text-sm font-medium text-slate-800">
                        {aiInsights.recomendacoes.video.titulo}
                      </p>
                      <p className="text-xs text-slate-500 mb-2">
                        {aiInsights.recomendacoes.video.canal}
                      </p>
                      <a
                        href={`https://www.youtube.com/watch?v=${aiInsights.recomendacoes.video.videoId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-medium text-violet-600 hover:text-violet-700"
                      >
                        Assistir no YouTube →
                      </a>
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={handleGenerateInsights}
                disabled={isGeneratingInsights}
                className="text-sm font-medium text-violet-600 hover:text-violet-700 disabled:opacity-50"
              >
                Gerar novamente
              </button>
            </div>
          )}
        </div>
      </div>

      {showIdealScriptModal && (
        <SalesScriptModal
          script={idealScript}
          isLoading={generatingIdealScript}
          onClose={() => setShowIdealScriptModal(false)}
        />
      )}

      <EmbedLinkModal
        isOpen={showEmbedModal}
        onClose={() => setShowEmbedModal(false)}
        userName={userName}
      />

      <ConfirmRemoveInstanceModal
        open={confirmRemove != null}
        instanceLabel={confirmRemove?.label ?? ""}
        loading={removeSubmitting}
        errorMessage={removeSubmitError}
        onCancel={closeRemoveInstanceModal}
        onConfirm={handleConfirmRemoveInstance}
      />

      {userId && criteriaEditInstanceId ? (
        <DashboardCriteriaEditFlow
          userId={userId}
          instanceId={criteriaEditInstanceId}
          open
          onClose={() => setCriteriaEditInstanceId(null)}
          onSaved={() => {
            setFrameworksMapVersion((v) => v + 1);
            void onCriteriaAnswersSaved?.();
          }}
        />
      ) : null}
    </div>
  );
};
