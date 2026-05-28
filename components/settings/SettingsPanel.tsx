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
import { AccountMembersPanel } from "./AccountMembersPanel";
import { showErrorToUser } from "@/src/utils/error-handler";
import { publishNotice } from "@/src/utils/notice-bus";
import { isKommoWebhookRowActive } from "@/src/utils/kommo-webhook-status";
import { DashboardCriteriaEditFlow } from "../dashboard/DashboardCriteriaEditFlow";
import { fetchFrameworksByIds } from "@/src/services/framework-service";
import { ConfirmRemoveInstanceModal } from "../dashboard/ConfirmRemoveInstanceModal";
import { WORKSPACE_CRITERIA_FLOW_ID } from "@/constants/workspace-criteria";
import type { AccountPermissionKey } from "@/src/types/account-members";

const getStatusColor = (status: ConnectionInstance["status"]) => {
  switch (status) {
    case "active":
      return "bg-emerald-500";
    case "connecting":
      return "bg-amber-500 animate-pulse";
    case "inactive":
      return "bg-slate-600";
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
  /** Apenas criar/registar webhook (sem desactivar WhatsApp); canal CRM activo só após «Ativar». */
  onPrepareKommoWebhook: () => void | Promise<void>;
  /** Tornar Kommo o canal principal (desactiva WhatsApp na app). */
  onActivateKommoChannel: () => void | Promise<void>;
  /** Bump do pai para voltar a carregar cartão Kommo após operações externas */
  kommoSettingsRefreshNonce?: number;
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
  /** Após gravar critérios com âmbito workspace (`__workspace__`) — recarregar mapa/session. */
  onCriteriaAnswersSaved?: () => void | Promise<void>;
  /** Permissões da conta (owner ou membro). */
  canAccess?: (key: AccountPermissionKey) => boolean;
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  userId,
  connections,
  onAddWhatsAppConnection,
  onPrepareKommoWebhook,
  onActivateKommoChannel,
  kommoSettingsRefreshNonce = 0,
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
  onCriteriaAnswersSaved,
  canAccess,
}) => {
  const [criteriaFlowInstanceId, setCriteriaFlowInstanceId] = useState<
    string | null
  >(null);
  /** Resumo único para o workspace (questionário / pilares por playbook global). */
  const [workspaceCritSummary, setWorkspaceCritSummary] = useState<{
    frameworks: string[];
    questionnaireDone: boolean;
    pillarsDone: boolean;
  } | null>(null);

  const [kommoRow, setKommoRow] = useState<KommoWebhookRow | null>(null);
  const [kommoFetchError, setKommoFetchError] = useState<string | null>(null);
  const [kommoWebhookCopied, setKommoWebhookCopied] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const [confirmRemoveKommoOpen, setConfirmRemoveKommoOpen] = useState(false);
  const [removeSubmitting, setRemoveSubmitting] = useState(false);
  const [removeSubmitError, setRemoveSubmitError] = useState<string | null>(null);
  const [kommoRemoveSubmitting, setKommoRemoveSubmitting] = useState(false);
  const [kommoRemoveError, setKommoRemoveError] = useState<string | null>(null);
  const [deactivatingInstanceId, setDeactivatingInstanceId] = useState<string | null>(
    null,
  );
  const [deactivatingKommo, setDeactivatingKommo] = useState(false);
  const [activeTab, setActiveTab] = useState<
    "plano" | "conexoes" | "criterios" | "automacao" | "usuarios"
  >("plano");

  const can = canAccess ?? (() => true);

  const settingsTabs = React.useMemo(
    () =>
      [
        can("can_manage_billing") && {
          id: "plano" as const,
          label: "Plano e Créditos",
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
            </svg>
          ),
        },
        can("can_manage_connections") && {
          id: "conexoes" as const,
          label: "Conexões",
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1" />
            </svg>
          ),
        },
        can("can_manage_criteria") && {
          id: "criterios" as const,
          label: "Critérios de Avaliação",
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" />
            </svg>
          ),
        },
        can("can_manage_kommo") && {
          id: "automacao" as const,
          label: "Automação Kanban",
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
          ),
        },
        can("can_manage_team") && {
          id: "usuarios" as const,
          label: "Usuários",
          icon: (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z" />
            </svg>
          ),
        },
      ].filter(Boolean) as Array<{
        id: "plano" | "conexoes" | "criterios" | "automacao" | "usuarios";
        label: string;
        icon: React.ReactNode;
      }>,
    [can],
  );

  useEffect(() => {
    if (settingsTabs.length === 0) return;
    if (!settingsTabs.some((tab) => tab.id === activeTab)) {
      setActiveTab(settingsTabs[0].id);
    }
  }, [activeTab, settingsTabs]);

  /** URL guardada para copiar (inclui canal inativo até «Ativar»). */
  const kommoUrlToShow = React.useMemo(
    () => kommoRow?.webhook_url?.trim() || null,
    [kommoRow?.webhook_url],
  );

  const kommoIsConfigured = Boolean(
    kommoRow?.webhook_url?.trim() && kommoRow?.secret?.trim(),
  );
  const kommoChannelActive = isKommoWebhookRowActive(kommoRow);
  const kommoIsInactiveConfigured =
    kommoIsConfigured && !isKommoWebhookRowActive(kommoRow);

  const handleConfigureCriteriaShortcut = () => {
    const hasChannel =
      connections.length > 0 ||
      Boolean(kommoRow?.webhook_url?.trim() && kommoRow?.secret?.trim());
    if (!hasChannel) {
      publishNotice({
        title: "Sem conexão",
        message:
          "Conecte Kommo CRM ou WhatsApp na secção Conexões antes de configurar critérios.",
      });
      return;
    }
    setCriteriaFlowInstanceId(WORKSPACE_CRITERIA_FLOW_ID);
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
    if (!kommoSettingsRefreshNonce) return;
    refreshKommoWebhook();
  }, [kommoSettingsRefreshNonce, refreshKommoWebhook]);

  useEffect(() => {
    if (!userId) {
      setWorkspaceCritSummary(null);
      return;
    }

    let cancelled = false;
    void (async () => {
      const workspaceFrameworkIds =
        await supabasePersistence.getWorkspaceFrameworkSelections(userId);
      let saved = await supabasePersistence.getCriteriaAnswers(userId, null);
      const tryLegacySources = (): string[] => {
        const ids = connections.map((c) => c.id);
        if (
          kommoRow?.webhook_url?.trim() &&
          kommoRow?.secret?.trim()
        ) {
          ids.push("kommo");
        }
        return ids;
      };
      if (!saved) {
        for (const src of tryLegacySources()) {
          const row = await supabasePersistence.getCriteriaAnswers(userId, src);
          if (row?.answers && Object.keys(row.answers).length > 0) {
            saved = row;
            break;
          }
        }
      }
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
      if (cancelled) return;
      const pillarsFilled = [...instanceCriteria.values()].some(
        (c) =>
          c &&
          Object.values(c).some(
            (v) => typeof v === "string" && v.trim() !== "",
          ),
      );
      setWorkspaceCritSummary({
        frameworks,
        questionnaireDone: hasQuestionnaireAnswers,
        pillarsDone: pillarsFilled,
      });
    })().catch((error) => {
      if (!cancelled) {
        showErrorToUser(error, "Erro ao carregar resumo de critérios");
      }
    });

    return () => {
      cancelled = true;
    };
  }, [userId, connections, instanceCriteria, kommoRow?.webhook_url, kommoRow?.secret]);

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0f1419] text-slate-200">
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 lg:p-10 pb-24">
        <div className="max-w-5xl mx-auto w-full">
          <div className="flex items-center mb-6 sm:mb-8 gap-3">
            <svg
              className="w-7 h-7 text-emerald-500 shrink-0"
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
            <h1 className="text-xl sm:text-2xl font-bold text-slate-100">Ajustes</h1>
          </div>

          <div className="flex flex-wrap gap-2 sm:gap-3 mb-6" role="tablist" aria-label="Secções de ajustes">
            {settingsTabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center px-4 sm:px-5 py-2 sm:py-2.5 text-xs sm:text-sm font-medium transition-all duration-200 rounded-full border shadow-sm ${
                    isActive
                      ? "bg-emerald-500 border-emerald-500 text-white shadow-emerald-500/20 -translate-y-0.5"
                      : "bg-[#11161d] border-slate-700/80 text-slate-400 hover:bg-[#161b22] hover:text-slate-200 hover:border-slate-600"
                  }`}
                >
                  <span className={`mr-2 ${isActive ? "text-white" : "text-slate-500"}`}>
                    {tab.icon}
                  </span>
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="bg-[#161b22] border border-slate-800/80 rounded-2xl shadow-sm p-5 sm:p-6 md:p-8 min-h-[400px]">
            {activeTab === "plano" && (
              <div className="space-y-4">
                <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider">
                  Meu plano e créditos
                </h3>
                <details className="bg-[#161b22] border border-emerald-500/40 rounded-xl shadow-sm group">
                  <summary className="flex items-center justify-between gap-4 p-4 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                    <div className="flex items-center gap-4 min-w-0">
                      <div className="bg-emerald-500 p-3 rounded-lg text-white shrink-0">
                        <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z" />
                        </svg>
                      </div>
                      <div className="min-w-0">
                        {planLoading ? (
                          <p className="text-sm text-slate-400">Carregando plano...</p>
                        ) : plan?.hasPlan ? (
                          <>
                            <h4 className="text-base sm:text-lg font-bold text-slate-200">
                              {plan.analysesPerMonth.toLocaleString("pt-BR")} análises/mês
                            </h4>
                            <p className="text-xs sm:text-sm text-slate-400 mt-1 truncate">
                              {plan.analysesUsedThisMonth} usadas · {plan.currentUsages} disponíveis
                            </p>
                          </>
                        ) : (
                          <h4 className="text-base sm:text-lg font-bold text-slate-200">
                            Sem plano ativo
                          </h4>
                        )}
                      </div>
                    </div>
                    <svg
                      className="w-5 h-5 text-emerald-500 shrink-0 transition-transform group-open:rotate-180"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" />
                    </svg>
                  </summary>
                  <div className="px-4 pb-4 pt-0 border-t border-slate-800/60 space-y-3 text-sm text-slate-400">
                    {planLoading ? (
                      <p>Carregando detalhes do plano...</p>
                    ) : plan?.hasPlan ? (
                      <>
                        <p>
                          Análises no plano:{" "}
                          <span className="text-slate-200 font-medium">
                            {plan.analysesPerMonth.toLocaleString("pt-BR")}/mês
                          </span>
                        </p>
                        <p>
                          Utilizadas este mês:{" "}
                          <span className="text-slate-200">{plan.analysesUsedThisMonth}</span>
                        </p>
                        <p>
                          Disponíveis agora:{" "}
                          <span className="text-slate-200">{plan.currentUsages}</span>
                        </p>
                        {plan.periodEnd ? (
                          <p>
                            Renovação:{" "}
                            <span className="text-slate-200">
                              {new Date(plan.periodEnd).toLocaleDateString("pt-BR")}
                            </span>
                          </p>
                        ) : null}
                        <p className="text-xs text-slate-500">
                          Cobrança somente por análise (R$1/análise). Canais ilimitados.
                        </p>
                      </>
                    ) : (
                      <p>Assine um plano para usar análises com IA no Coach Pro.</p>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {onRefreshPlan ? (
                        <button
                          type="button"
                          onClick={onRefreshPlan}
                          disabled={planLoading}
                          className="px-3 py-2 text-xs font-medium text-slate-300 border border-slate-700 rounded-lg hover:bg-slate-800/80 disabled:opacity-50"
                        >
                          Atualizar
                        </button>
                      ) : null}
                      {onOpenCredits ? (
                        <button
                          type="button"
                          onClick={onOpenCredits}
                          className="px-3 py-2 text-xs font-medium text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg hover:bg-emerald-500/20"
                        >
                          Gerenciar plano e créditos
                        </button>
                      ) : null}
                    </div>
                  </div>
                </details>
              </div>
            )}

            {activeTab === "conexoes" && (
              <div className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-end gap-4 mb-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider">
                      Conexões
                    </h3>
                    <p className="text-sm text-slate-400 mt-1">WhatsApp e Kommo CRM</p>
                  </div>
                  <div className="flex flex-wrap gap-2 sm:gap-3">
                    <button
                      type="button"
                      onClick={onAddWhatsAppConnection}
                      className="px-4 py-2 text-sm font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 rounded-lg hover:bg-emerald-500/20 transition-colors"
                    >
                      + Adicionar WhatsApp
                    </button>
                    <button
                      type="button"
                      onClick={() => void onPrepareKommoWebhook()}
                      className="px-4 py-2 text-sm font-medium text-blue-400 bg-blue-500/10 border border-blue-500/30 rounded-lg hover:bg-blue-500/20 transition-colors"
                    >
                      + Adicionar Kommo CRM
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
            {connections.map((conn) => (
              <div
                key={conn.id}
                className="p-4 sm:p-5 bg-[#161b22] border border-slate-800/80 rounded-xl shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-2 h-2 rounded-full ${getStatusColor(conn.status)}`}
                    />
                    <div>
                      <span className="text-xs font-bold text-slate-200">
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
                            : "bg-slate-700/50 text-slate-400"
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
            <div className="p-4 sm:p-5 bg-[#161b22] border border-slate-800/80 rounded-xl shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-2 h-2 rounded-full bg-blue-500 shrink-0 mt-1.5" />
                  <div className="min-w-0">
                    <span className="text-xs font-bold text-slate-200">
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
                      kommoChannelActive
                        ? "bg-blue-50 text-blue-700"
                        : kommoIsInactiveConfigured
                          ? "bg-amber-50 text-amber-700"
                          : "bg-slate-700/50 text-slate-400"
                    }`}
                  >
                    {kommoChannelActive
                      ? "Webhook ativo"
                      : kommoIsInactiveConfigured
                        ? "Inativo"
                        : "Não configurado"}
                  </span>
                  {kommoIsInactiveConfigured && (
                    <button
                      type="button"
                      onClick={() => void onActivateKommoChannel()}
                      className="px-2 py-1 text-[10px] font-bold text-blue-700 hover:bg-blue-50 rounded-lg transition-all"
                      title="Ativar Kommo CRM"
                      aria-label="Ativar Kommo CRM"
                    >
                      Ativar
                    </button>
                  )}
                  {kommoChannelActive && onDeactivateKommo && (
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
                  {kommoIsConfigured && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setKommoRemoveError(null);
                        setConfirmRemoveKommoOpen(true);
                      }}
                      className="p-1.5 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all active:scale-95"
                      title="Remover integração Kommo CRM"
                      aria-label="Remover integração Kommo CRM"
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
              ) : (
                <>
                  {kommoUrlToShow ? (
                    <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                      <div className="flex-1 bg-[#0a0d12] border border-slate-700/80 rounded-lg px-4 py-2 text-sm font-mono text-slate-400 overflow-hidden text-ellipsis whitespace-nowrap min-w-0">
                        {kommoUrlToShow}
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(kommoUrlToShow);
                            setKommoWebhookCopied(true);
                            window.setTimeout(() => setKommoWebhookCopied(false), 2000);
                          } catch {
                            setKommoWebhookCopied(true);
                            window.setTimeout(() => setKommoWebhookCopied(false), 2000);
                          }
                        }}
                        className="flex items-center justify-center px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium transition-colors shadow-sm shrink-0"
                      >
                        {kommoWebhookCopied ? "Copiado" : "Copiar"}
                      </button>
                    </div>
                  ) : null}
                  {kommoIsInactiveConfigured ? (
                    <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
                      <p className="text-[11px] text-amber-800">
                        Webhook registado como <strong>inativo</strong>: não altera o WhatsApp até
                        clicar em <strong>Ativar</strong>. Enquanto inativo, o CRM não envia eventos
                        aceites pelo servidor (URL só passa a receber após activação).
                      </p>
                    </div>
                  ) : null}
                  {!kommoUrlToShow && !kommoIsConfigured ? (
                    <p className="mt-3 text-[11px] text-slate-500">
                      Use «+ Adicionar Kommo CRM» para gerar o webhook ou a tela inicial com
                      &quot;Conectar Kommo CRM&quot;. Se o registo já existe na tabela{" "}
                      <code className="text-[10px]">webhooks_kommo</code> mas aparece como não
                      configurado, falta política RLS de SELECT — execute{" "}
                      <code className="text-[10px]">scripts/supabase-webhooks-kommo-rls.sql</code> no
                      Supabase.
                    </p>
                  ) : null}
                </>
              )}
            </div>

            {connections.length === 0 && !kommoUrlToShow && (
              <div className="p-6 text-center bg-[#0a0d12] rounded-xl border-2 border-dashed border-slate-800/80">
                <svg
                  className="w-8 h-8 mx-auto text-slate-600 mb-2"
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
                <p className="text-xs text-slate-500">Nenhuma conexão WhatsApp ativa</p>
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
            )}

            {activeTab === "criterios" && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-2">
                    Critérios de Avaliação
                  </h3>
                  <p className="text-sm text-slate-300">
                    Um único questionário, pilares e frameworks para o seu workspace aplicam-se a
                    todas as conexões (WhatsApp e Kommo CRM).
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800/80 bg-[#161b22] px-4 py-3 shadow-sm">
            {workspaceCritSummary ? (
              <p className="text-sm font-medium text-slate-200 flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>Critérios da conta</span>
                <span className="text-slate-600">—</span>
                <span>
                  <span className="text-slate-400">Questionário:</span>{" "}
                  <span
                    className={
                      workspaceCritSummary.questionnaireDone
                        ? "text-emerald-600 font-semibold"
                        : "text-orange-500 font-semibold"
                    }
                  >
                    {workspaceCritSummary.questionnaireDone ? "preenchido" : "pendente"}
                  </span>
                </span>
                <span className="text-slate-600">—</span>
                <span>
                  <span className="text-slate-400">Pilares:</span>{" "}
                  <span
                    className={
                      workspaceCritSummary.pillarsDone
                        ? "text-emerald-600 font-semibold"
                        : "text-orange-500 font-semibold"
                    }
                  >
                    {workspaceCritSummary.pillarsDone ? "configurados" : "pendentes"}
                  </span>
                </span>
                <span className="text-slate-600">—</span>
                <span>
                  <span className="text-slate-400">Frameworks:</span>{" "}
                  {workspaceCritSummary.frameworks.length > 0
                    ? workspaceCritSummary.frameworks.join(", ")
                    : "nenhum selecionado"}
                </span>
              </p>
            ) : (
              <p className="text-sm text-slate-400">
                Nenhuma fonte disponível para configurar critérios. Conecte Kommo CRM ou WhatsApp na
                aba Conexões.
              </p>
            )}
                </div>
          <button
            type="button"
            onClick={handleConfigureCriteriaShortcut}
            className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 text-white rounded-xl font-bold tracking-wide transition-colors shadow-sm uppercase text-sm"
            aria-label="Configurar critérios"
          >
            Configurar critérios
          </button>
              </div>
            )}

            {activeTab === "automacao" && (
              <div className="space-y-6">
                <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider">
                  Automação por IA — Kanban
                </h3>
                <div className="border border-slate-800/80 rounded-xl shadow-sm overflow-hidden">
                  <AutomationPanel />
                </div>
                <div className="border border-slate-800/80 rounded-xl shadow-sm p-4">
                  <AutomationSettings />
                </div>
              </div>
            )}

            {activeTab === "usuarios" && can("can_manage_team") && (
              <AccountMembersPanel />
            )}

            {settingsTabs.length === 0 && (
              <p className="text-sm text-slate-400">
                Não há secções de ajustes disponíveis para o seu perfil. Use «Encerrar Sessão» abaixo
                para sair.
              </p>
            )}
          </div>

          <div className="mt-6 pt-4 border-t border-slate-800/80">
          <button
            onClick={onLogout}
            className="w-full py-3 px-4 bg-[#161b22] border border-slate-800/80 text-slate-300 font-bold rounded-xl hover:bg-red-500/10 hover:text-red-400 hover:border-red-500/30 transition-all flex items-center justify-center gap-2 text-xs"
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
      </div>

      {userId && criteriaFlowInstanceId ? (
        <DashboardCriteriaEditFlow
          userId={userId}
          instanceId={criteriaFlowInstanceId}
          open
          onClose={() => setCriteriaFlowInstanceId(null)}
          onSaved={() => {
            void onCriteriaAnswersSaved?.();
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

      <ConfirmRemoveInstanceModal
        variant="kommo"
        open={confirmRemoveKommoOpen}
        instanceLabel="Kommo CRM"
        loading={kommoRemoveSubmitting}
        errorMessage={kommoRemoveError}
        onCancel={() => {
          if (kommoRemoveSubmitting) return;
          setConfirmRemoveKommoOpen(false);
          setKommoRemoveError(null);
        }}
        onConfirm={async () => {
          if (!userId) return;
          try {
            setKommoRemoveSubmitting(true);
            setKommoRemoveError(null);
            await supabasePersistence.removeKommoWebhook(userId);
            setKommoRow(null);
            setKommoWebhookCopied(false);
            setConfirmRemoveKommoOpen(false);
            void onKommoWebhookRemoved?.();
            refreshKommoWebhook();
          } catch (error) {
            setKommoRemoveError(
              error instanceof Error
                ? error.message
                : "Não foi possível remover a integração Kommo CRM.",
            );
          } finally {
            setKommoRemoveSubmitting(false);
          }
        }}
      />
    </div>
  );
};
