import React, { useEffect, useState } from "react";
import { CriteriaConfig } from "@/types";
import { ConnectionInstance } from "../sidebar/types";
import {
  supabasePersistence,
  type KommoWebhookRow,
} from "@/src/services/supabase-persistence";
import type { UserPlan } from "@/src/services/plan-api";
import { AutomationPanel } from "../kanban/AutomationPanel";
import { AutomationSettings } from "../kanban/AutomationSettings";
import { showErrorToUser } from "@/src/utils/error-handler";
import { publishNotice } from "@/src/utils/notice-bus";
import { DashboardCriteriaEditFlow } from "../dashboard/DashboardCriteriaEditFlow";
import { fetchFrameworksByIds } from "@/src/services/framework-service";
import { ConfirmRemoveInstanceModal } from "../dashboard/ConfirmRemoveInstanceModal";

const getStatusColor = (status: ConnectionInstance["status"]) => {
  switch (status) {
    case "active":
      return "bg-emerald-500";
    case "connecting":
      return "bg-amber-500 animate-pulse";
    case "inactive":
      return "bg-slate-300";
  }
};

const getStatusText = (status: ConnectionInstance["status"]) => {
  switch (status) {
    case "active":
      return "ATIVO";
    case "connecting":
      return "CONECTANDO";
    case "inactive":
      return "INATIVO";
  }
};

export interface SettingsPanelProps {
  userId: string | undefined;
  connections: ConnectionInstance[];
  onAddWhatsAppConnection: () => void;
  onAddKommoConnection: () => void;
  onDisconnectInstance: (id: string) => void | Promise<void>;
  /** Chamado para tentar reconectar uma instância salva (ex.: após reinício do servidor) */
  onReconnect?: (instanceId: string) => void | Promise<void>;
  /** Desativa uma instância sem excluir dados */
  onDeactivateInstance?: (instanceId: string) => void | Promise<void>;
  /** Desativa Kommo sem excluir webhook/dados */
  onDeactivateKommo?: () => void | Promise<void>;
  instanceCriteria: Map<string, CriteriaConfig>;
  onUpdateInstanceCriteria: (
    instanceId: string,
    criteria: CriteriaConfig,
    generatedPrompt?: string,
  ) => void;
  onOpenCredits?: () => void;
  /** Dados do plano para exibir em destaque no topo */
  plan?: UserPlan | null;
  planLoading?: boolean;
  onRefreshPlan?: () => void;
  onLogout: () => void;
  /** Após excluir webhook Kommo no painel de conexões. */
  onKommoWebhookRemoved?: () => void | Promise<void>;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  userId,
  connections,
  onAddWhatsAppConnection,
  onAddKommoConnection,
  onDisconnectInstance,
  onReconnect,
  onDeactivateInstance,
  onDeactivateKommo,
  instanceCriteria,
  onUpdateInstanceCriteria,
  onOpenCredits,
  plan,
  planLoading,
  onRefreshPlan,
  onLogout,
  onKommoWebhookRemoved,
}) => {
  const [criteriaFlowInstanceId, setCriteriaFlowInstanceId] = useState<
    string | null
  >(null);
  const [criteriaSummaries, setCriteriaSummaries] = useState<
    Array<{
      sourceId: string;
      sourceLabel: string;
      frameworks: string[];
      questionnaireDone: boolean;
      pillarsDone: boolean;
    }>
  >([]);
  const [criteriaSourceSelection, setCriteriaSourceSelection] = useState<string>("");

  const [kommoRow, setKommoRow] = useState<KommoWebhookRow | null>(null);
  const [kommoFetchError, setKommoFetchError] = useState<string | null>(null);
  const [kommoWebhookCopied, setKommoWebhookCopied] = useState(false);
  const [removingKommoWebhook, setRemovingKommoWebhook] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const [removeSubmitting, setRemoveSubmitting] = useState(false);
  const [removeSubmitError, setRemoveSubmitError] = useState<string | null>(null);
  const [deactivatingInstanceId, setDeactivatingInstanceId] = useState<string | null>(
    null,
  );
  const [deactivatingKommo, setDeactivatingKommo] = useState(false);

  const kommoDisplayUrl = React.useMemo(() => {
    if (!kommoRow?.webhook_url?.trim()) return null;
    const st = (kommoRow.status || "active").toLowerCase();
    if (st === "disabled") return null;
    return kommoRow.webhook_url.trim();
  }, [kommoRow]);

  const kommoStatus = (kommoRow?.status || "").toLowerCase();
  const kommoIsConfigured = Boolean(
    kommoRow?.webhook_url?.trim() && kommoRow?.secret?.trim(),
  );
  const kommoIsInactiveConfigured = kommoIsConfigured && kommoStatus === "disabled";

  /** Mostrar cartão de critérios para Kommo quando há integração ativa (URL visível ou webhook guardado). */
  const showKommoCriteriaRow = React.useMemo(() => {
    if (kommoDisplayUrl) return true;
    const st = (kommoRow?.status || "active").toLowerCase();
    return Boolean(kommoRow?.webhook_url?.trim()) && st !== "disabled";
  }, [kommoDisplayUrl, kommoRow]);

  const hasCriteriaText = (instanceId: string) =>
    Boolean(
      instanceCriteria.get(instanceId) &&
        Object.values(instanceCriteria.get(instanceId) || {}).some(
          (v) => typeof v === "string" && v.trim() !== "",
        ),
    );

  const handleConfigureCriteriaShortcut = () => {
    if (criteriaSummaries.length === 0) {
      publishNotice({
        title: "Sem conexão",
        message:
          "Conecte Kommo CRM ou WhatsApp na secção Conexões antes de configurar critérios.",
      });
      return;
    }
    const fallbackSourceId = criteriaSummaries[0]?.sourceId ?? null;
    setCriteriaFlowInstanceId(criteriaSourceSelection || fallbackSourceId);
  };

  const refreshKommoWebhook = React.useCallback(() => {
    if (!userId) return;
    setKommoWebhookCopied(false);
    void supabasePersistence.getKommoWebhookResult(userId).then(({ row, errorMessage }) => {
      setKommoRow(row);
      setKommoFetchError(errorMessage);
    });
  }, [userId]);

  useEffect(() => {
    refreshKommoWebhook();
  }, [refreshKommoWebhook]);

  useEffect(() => {
    if (!userId) {
      setCriteriaSummaries([]);
      setCriteriaSourceSelection("");
      return;
    }

    const sources: Array<{ sourceId: string; sourceLabel: string }> = [
      ...connections.map((conn) => ({
        sourceId: conn.id,
        sourceLabel: conn.phoneNumber ? `+${conn.phoneNumber}` : conn.name,
      })),
      ...(showKommoCriteriaRow
        ? [{ sourceId: "kommo", sourceLabel: "Kommo CRM" }]
        : []),
    ];

    if (sources.length === 0) {
      setCriteriaSummaries([]);
      setCriteriaSourceSelection("");
      return;
    }

    let cancelled = false;
    void (async () => {
      const workspaceFrameworkIds =
        await supabasePersistence.getWorkspaceFrameworkSelections(userId);
      const loaded = await Promise.all(
        sources.map(async (source) => {
          const saved = await supabasePersistence.getCriteriaAnswers(
            userId,
            source.sourceId,
          );
          const idsFromAnswers = saved?.answers?.selectedFrameworkIds;
          const frameworkIds =
            Array.isArray(idsFromAnswers) && idsFromAnswers.length > 0
              ? idsFromAnswers
              : saved?.framework_id
                ? [saved.framework_id]
                : workspaceFrameworkIds;
          const frameworkRows =
            frameworkIds.length > 0 ? await fetchFrameworksByIds(frameworkIds) : [];
          const frameworks = frameworkRows.map((fw) => fw.name);
          const hasQuestionnaireAnswers = Boolean(
            saved &&
              Object.entries(saved.answers || {}).some(([key, value]) => {
                if (key === "selectedFrameworkIds") return false;
                return (
                  value &&
                  typeof value === "object" &&
                  !Array.isArray(value) &&
                  Object.keys(value as object).length > 0
                );
              }),
          );
          return {
            sourceId: source.sourceId,
            sourceLabel: source.sourceLabel,
            frameworks,
            questionnaireDone: hasQuestionnaireAnswers,
            pillarsDone: hasCriteriaText(source.sourceId),
          };
        }),
      );

      if (cancelled) return;
      setCriteriaSummaries(loaded);
      setCriteriaSourceSelection((prev) => {
        if (prev && loaded.some((item) => item.sourceId === prev)) return prev;
        return loaded[0]?.sourceId ?? "";
      });
    })().catch((error) => {
      if (!cancelled) {
        showErrorToUser(error, "Erro ao carregar resumo de critérios");
      }
    });

    return () => {
      cancelled = true;
    };
  }, [userId, connections, showKommoCriteriaRow, instanceCriteria]);

  return (
    <div className="flex flex-col h-full">
      <div className="p-3 sm:p-4 border-b bg-slate-900 text-white shrink-0">
        <h3 className="font-bold flex items-center gap-2 text-sm sm:text-base">
          <svg
            className="w-5 h-5 text-emerald-400 shrink-0"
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
          Ajustes
        </h3>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-6 pb-20">
        {/* Meu plano e créditos em destaque no topo */}
        {onOpenCredits && (
          <div className="space-y-3">
            <h5 className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-1">
              Meu plano e créditos
            </h5>
            <button
              type="button"
              onClick={onOpenCredits}
              className="w-full p-5 bg-linear-to-br from-emerald-50 to-white border-2 border-emerald-200 rounded-2xl shadow-sm flex items-center justify-between gap-4 hover:border-emerald-300 hover:from-emerald-50/80 transition-all text-left"
              aria-label="Meu Plano e Créditos"
            >
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 bg-emerald-500 rounded-2xl flex items-center justify-center text-white shadow-md">
                  <svg
                    className="w-8 h-8"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z"
                    />
                  </svg>
                </div>
                <div>
                  {planLoading ? (
                    <p className="text-sm text-slate-500">
                      Carregando plano...
                    </p>
                  ) : plan?.hasPlan ? (
                    <>
                      <p className="font-bold text-slate-800 text-base">
                        {plan.channelsLimit} canal(is) · {plan.leadsPerMonth}{" "}
                        leads/mês
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {plan.leadsAuditedThisMonth} de {plan.leadsPerMonth}{" "}
                        análises usadas este mês
                        {plan.periodEnd && (
                          <>
                            {" "}
                            · Renovação:{" "}
                            {new Date(plan.periodEnd).toLocaleDateString(
                              "pt-BR",
                            )}
                          </>
                        )}
                      </p>
                    </>
                  ) : (
                    <p className="font-bold text-slate-800 text-base">
                      Ver plano e créditos
                    </p>
                  )}
                </div>
              </div>
              <svg
                className="w-6 h-6 text-emerald-500 shrink-0"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                  d="M9 5l7 7-7 7"
                />
              </svg>
            </button>
          </div>
        )}

        <div className="space-y-3">
          <div className="flex justify-between items-center px-1">
            <div>
              <h5 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                Conexões
              </h5>
              <p className="text-[11px] text-slate-500 mt-0.5">
                WhatsApp e Kommo CRM
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onAddWhatsAppConnection}
                className="text-[10px] font-bold text-emerald-600 hover:text-emerald-700 underline"
              >
                + Adicionar WhatsApp
              </button>
              <span className="text-slate-300 text-[10px]">|</span>
              <button
                type="button"
                onClick={onAddKommoConnection}
                className="text-[10px] font-bold text-blue-600 hover:text-blue-700 underline"
              >
                + Adicionar Kommo CRM
              </button>
            </div>
          </div>
          <div className="space-y-2">
            {connections.map((conn) => (
              <div
                key={conn.id}
                className="p-3 bg-white border border-slate-200 rounded-xl shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-2 h-2 rounded-full ${getStatusColor(conn.status)}`}
                    />
                    <div>
                      <span className="text-xs font-bold text-slate-700">
                        {conn.phoneNumber ? `+${conn.phoneNumber}` : conn.name}
                      </span>
                      {conn.connectedAt && (
                        <p className="text-[10px] text-slate-400">
                          Conectado: {conn.connectedAt}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                        conn.status === "active"
                          ? "bg-emerald-50 text-emerald-600"
                          : conn.status === "connecting"
                            ? "bg-amber-50 text-amber-600"
                            : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {getStatusText(conn.status)}
                    </span>
                    {conn.status === "active" && onDeactivateInstance && (
                      <button
                        type="button"
                        disabled={deactivatingInstanceId === conn.id}
                        onClick={async (e) => {
                          e.stopPropagation();
                          try {
                            setDeactivatingInstanceId(conn.id);
                            await onDeactivateInstance(conn.id);
                          } catch (error) {
                            showErrorToUser(error, "Não foi possível desativar WhatsApp");
                          } finally {
                            setDeactivatingInstanceId(null);
                          }
                        }}
                        className="px-2 py-1 text-[10px] font-bold text-amber-700 hover:bg-amber-50 rounded-lg transition-all disabled:opacity-60"
                        title="Desativar conexão"
                        aria-label="Desativar conexão"
                      >
                        {deactivatingInstanceId === conn.id ? "..." : "Desativar"}
                      </button>
                    )}
                    {conn.status !== "active" && onReconnect && (
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          onReconnect(conn.id);
                        }}
                        className="px-2 py-1 text-[10px] font-bold text-emerald-600 hover:bg-emerald-50 rounded-lg transition-all"
                        title="Tentar reconectar"
                        aria-label="Reconectar"
                      >
                        {conn.status === "inactive" ? "Ativar" : "Reconectar"}
                      </button>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setRemoveSubmitError(null);
                        setConfirmRemove({
                          id: conn.id,
                          label: conn.phoneNumber ? `+${conn.phoneNumber}` : conn.name,
                        });
                      }}
                      className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all active:scale-95"
                      title="Remover conexão"
                      aria-label="Remover conexão"
                    >
                      <svg
                        className="w-4 h-4"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M6 18L18 6M6 6l12 12"
                        />
                      </svg>
                    </button>
                  </div>
                </div>
              </div>
            ))}

            {/* Kommo CRM — mesma lista visual que uma instância */}
            <div className="p-3 bg-white border border-blue-200 rounded-xl shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-2 h-2 rounded-full bg-blue-500 shrink-0 mt-1.5" />
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-slate-700">
                      Kommo CRM
                    </span>
                    <p className="text-[10px] text-slate-400 mt-0.5">
                      Webhook para payloads do CRM (uma URL por conta)
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                      kommoDisplayUrl
                        ? "bg-blue-50 text-blue-700"
                        : kommoRow && !kommoDisplayUrl
                          ? "bg-amber-50 text-amber-700"
                          : "bg-slate-100 text-slate-500"
                    }`}
                  >
                    {kommoDisplayUrl
                      ? "Webhook ativo"
                      : kommoRow && !kommoDisplayUrl
                        ? "Inativo"
                        : "Não configurado"}
                  </span>
                  {kommoIsInactiveConfigured && (
                    <button
                      type="button"
                      onClick={onAddKommoConnection}
                      className="px-2 py-1 text-[10px] font-bold text-blue-700 hover:bg-blue-50 rounded-lg transition-all"
                      title="Ativar Kommo CRM"
                      aria-label="Ativar Kommo CRM"
                    >
                      Ativar
                    </button>
                  )}
                  {kommoDisplayUrl && onDeactivateKommo && (
                    <button
                      type="button"
                      disabled={deactivatingKommo}
                      onClick={async () => {
                        try {
                          setDeactivatingKommo(true);
                          await onDeactivateKommo();
                          await refreshKommoWebhook();
                        } catch (error) {
                          showErrorToUser(error, "Não foi possível desativar Kommo CRM");
                        } finally {
                          setDeactivatingKommo(false);
                        }
                      }}
                      className="px-2 py-1 text-[10px] font-bold text-amber-700 hover:bg-amber-50 rounded-lg transition-all disabled:opacity-60"
                      title="Desativar Kommo CRM"
                      aria-label="Desativar Kommo CRM"
                    >
                      {deactivatingKommo ? "..." : "Desativar"}
                    </button>
                  )}
                </div>
              </div>
              {kommoFetchError ? (
                <div className="mt-3 p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
                  <p className="font-bold">Não foi possível carregar o webhook</p>
                  <p className="mt-1 opacity-90">
                    Em geral falta política RLS de leitura na tabela{" "}
                    <code className="text-[10px]">webhooks_kommo</code> no Supabase.
                    Execute o script{" "}
                    <code className="text-[10px]">scripts/supabase-webhooks-kommo-rls.sql</code>{" "}
                    no SQL Editor do projeto.
                  </p>
                  <button
                    type="button"
                    onClick={refreshKommoWebhook}
                    className="mt-2 text-[11px] font-bold text-amber-800 underline"
                  >
                    Tentar novamente
                  </button>
                </div>
              ) : kommoDisplayUrl ? (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    value={kommoDisplayUrl}
                    readOnly
                    className="w-full flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 text-slate-800 text-[11px] font-mono break-all"
                    aria-label="URL do webhook Kommo"
                  />
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(kommoDisplayUrl);
                          setKommoWebhookCopied(true);
                          window.setTimeout(() => setKommoWebhookCopied(false), 2000);
                        } catch {
                          setKommoWebhookCopied(true);
                          window.setTimeout(() => setKommoWebhookCopied(false), 2000);
                        }
                      }}
                      className="px-3 py-2 rounded-lg bg-blue-600 text-white text-[11px] font-black hover:bg-blue-700 min-w-[120px]"
                    >
                      {kommoWebhookCopied ? "Copiado" : "Copiar"}
                    </button>
                    <button
                      type="button"
                      disabled={removingKommoWebhook}
                      onClick={async () => {
                        if (!userId) return;
                        try {
                          setRemovingKommoWebhook(true);
                          await supabasePersistence.removeKommoWebhook(userId);
                          setKommoRow(null);
                          setKommoWebhookCopied(false);
                          void onKommoWebhookRemoved?.();
                          refreshKommoWebhook();
                        } catch (error) {
                          showErrorToUser(error, "Erro ao excluir webhook Kommo");
                        } finally {
                          setRemovingKommoWebhook(false);
                        }
                      }}
                      className="px-3 py-2 rounded-lg border border-red-200 bg-red-50 text-red-700 text-[11px] font-black hover:bg-red-100 disabled:opacity-50 min-w-[120px]"
                    >
                      {removingKommoWebhook ? "…" : "Excluir"}
                    </button>
                  </div>
                </div>
              ) : kommoIsInactiveConfigured ? (
                <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                  <p className="text-[11px] text-amber-800">
                    Webhook Kommo está inativo. Clique em <strong>Ativar</strong>{" "}
                    para usar o CRM como canal principal.
                  </p>
                </div>
              ) : (
                <p className="mt-3 text-[11px] text-slate-500">
                  Gere o webhook na tela inicial com &quot;Conectar Kommo CRM&quot;. Se o registo já
                  existe na tabela <code className="text-[10px]">webhooks_kommo</code> mas esta linha
                  continua em &quot;Não configurado&quot;, falta política RLS de SELECT para o cliente
                  autenticado — execute{" "}
                  <code className="text-[10px]">scripts/supabase-webhooks-kommo-rls.sql</code> no
                  Supabase.
                </p>
              )}
            </div>

            {connections.length === 0 && !kommoDisplayUrl && (
              <div className="p-6 text-center bg-slate-50 rounded-xl border-2 border-dashed border-slate-200">
                <svg
                  className="w-8 h-8 mx-auto text-slate-300 mb-2"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth="2"
                    d="M12 18h.01M8 21h8a2 2 0 002-2V5a2 2 0 00-2-2H8a2 2 0 00-2 2v14a2 2 0 002 2z"
                  />
                </svg>
                <p className="text-xs text-slate-400">Nenhuma conexão WhatsApp ativa</p>
                <button
                  onClick={onAddWhatsAppConnection}
                  className="mt-2 text-xs font-bold text-emerald-600 hover:text-emerald-700"
                >
                  Conectar WhatsApp
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <div className="px-1">
            <h5 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
              Critérios de Avaliação
            </h5>
          </div>
          <p className="text-[11px] text-slate-500 px-1 leading-relaxed">
            Configure frameworks, perguntas e critérios finais por fonte.
          </p>
          <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 space-y-3">
            {criteriaSummaries.length > 0 ? (
              <ul className="space-y-2">
                {criteriaSummaries.map((item) => (
                  <li
                    key={item.sourceId}
                    className="text-[11px] text-slate-700 flex flex-wrap items-center gap-x-2 gap-y-1"
                  >
                    <span className="font-black">{item.sourceLabel}</span>
                    <span className="text-slate-400">-</span>
                    <span>
                      Questionário:{" "}
                      <span
                        className={
                          item.questionnaireDone
                            ? "text-emerald-700 font-bold"
                            : "text-amber-700 font-bold"
                        }
                      >
                        {item.questionnaireDone ? "preenchido" : "pendente"}
                      </span>
                    </span>
                    <span className="text-slate-400">-</span>
                    <span>
                      Pilares:{" "}
                      <span
                        className={
                          item.pillarsDone
                            ? "text-emerald-700 font-bold"
                            : "text-amber-700 font-bold"
                        }
                      >
                        {item.pillarsDone ? "configurados" : "pendentes"}
                      </span>
                    </span>
                    <span className="text-slate-400">-</span>
                    <span className="text-slate-500">
                      Frameworks:{" "}
                      {item.frameworks.length > 0
                        ? item.frameworks.join(", ")
                        : "nenhum selecionado"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-slate-500">
                Nenhuma fonte disponível para configurar critérios. Conecte Kommo CRM ou WhatsApp acima.
              </p>
            )}

            {criteriaSummaries.length > 1 && (
              <div className="pt-1">
                <label className="block text-[10px] uppercase tracking-wide font-black text-slate-400 mb-1">
                  Fonte para configurar
                </label>
                <select
                  value={criteriaSourceSelection}
                  onChange={(e) => setCriteriaSourceSelection(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-200 text-[12px] text-slate-700 bg-white"
                >
                  {criteriaSummaries.map((item) => (
                    <option key={item.sourceId} value={item.sourceId}>
                      {item.sourceLabel}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={handleConfigureCriteriaShortcut}
            className="w-full px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-[11px] font-black uppercase tracking-wide hover:bg-emerald-700 transition-colors shadow-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2"
            aria-label="Configurar critérios"
          >
            Configurar critérios
          </button>
        </div>

        {/* Automação por IA — Kanban */}
        <div className="space-y-3">
          <h5 className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-1">
            Automação por IA — Kanban
          </h5>
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
            <AutomationPanel />
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl shadow-sm p-4">
            <AutomationSettings />
          </div>
        </div>

        <div className="pt-6 border-t space-y-2">
          <button
            onClick={onLogout}
            className="w-full py-3 px-4 bg-slate-100 text-slate-600 font-bold rounded-xl hover:bg-red-50 hover:text-red-600 transition-all flex items-center justify-center gap-2 text-xs"
            aria-label="Encerrar Sessão"
          >
            <svg
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"
              />
            </svg>
            Encerrar Sessão
          </button>
        </div>
      </div>

      {userId && criteriaFlowInstanceId ? (
        <DashboardCriteriaEditFlow
          userId={userId}
          instanceId={criteriaFlowInstanceId}
          open
          onClose={() => setCriteriaFlowInstanceId(null)}
          onSaved={({ criteria, generatedPrompt }) => {
            onUpdateInstanceCriteria(
              criteriaFlowInstanceId,
              criteria,
              generatedPrompt,
            );
            setCriteriaFlowInstanceId(null);
          }}
        />
      ) : null}

      <ConfirmRemoveInstanceModal
        open={confirmRemove != null}
        instanceLabel={confirmRemove?.label ?? ""}
        loading={removeSubmitting}
        errorMessage={removeSubmitError}
        onCancel={() => {
          if (removeSubmitting) return;
          setConfirmRemove(null);
          setRemoveSubmitError(null);
        }}
        onConfirm={async () => {
          if (!confirmRemove) return;
          try {
            setRemoveSubmitting(true);
            setRemoveSubmitError(null);
            await onDisconnectInstance(confirmRemove.id);
            setConfirmRemove(null);
          } catch (error) {
            setRemoveSubmitError(
              error instanceof Error
                ? error.message
                : "Não foi possível remover a conexão.",
            );
          } finally {
            setRemoveSubmitting(false);
          }
        }}
      />
    </div>
  );
};
