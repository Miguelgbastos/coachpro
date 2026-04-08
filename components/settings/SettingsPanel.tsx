import React, { useState } from "react";
import { CriteriaConfig } from "@/types";
import { ConnectionInstance } from "../sidebar/types";
import { CriteriaConfigComponent } from "../criteria-config/CriteriaConfig";
import { CriteriaOnboardingChoice } from "../criteria-onboarding/CriteriaOnboardingChoice";
import { CriteriaFrameworkPicker } from "../criteria-onboarding/CriteriaFrameworkPicker";
import { CriteriaOnboardingWizard } from "../criteria-onboarding/CriteriaOnboardingWizard";
import { getFlatQuestionsForLegacyWizard } from "../criteria-onboarding/constants";
import type {
  OnboardingMode,
  CriteriaOnboardingAnswers,
} from "../criteria-onboarding/types";
import {
  fetchFrameworksByIds,
  mergeQuestionsFromFrameworks,
  type FrameworkRow,
} from "@/src/services/framework-service";
import { supabasePersistence } from "@/src/services/supabase-persistence";
import type { UserPlan } from "@/src/services/plan-api";
import { AutomationPanel } from "../kanban/AutomationPanel";
import { AutomationSettings } from "../kanban/AutomationSettings";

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
  onAddConnection: () => void;
  onDisconnectInstance: (id: string) => void;
  /** Chamado para tentar reconectar uma instância salva (ex.: após reinício do servidor) */
  onReconnect?: (instanceId: string) => void;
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
}

export const SettingsPanel: React.FC<SettingsPanelProps> = ({
  userId,
  connections,
  onAddConnection,
  onDisconnectInstance,
  onReconnect,
  instanceCriteria,
  onUpdateInstanceCriteria,
  onOpenCredits,
  plan,
  planLoading,
  onRefreshPlan,
  onLogout,
}) => {
  const [editingCriteriaInstanceId, setEditingCriteriaInstanceId] = useState<
    string | null
  >(null);
  const [refinarCriteriaInstanceId, setRefinarCriteriaInstanceId] = useState<
    string | null
  >(null);
  const [refinarLoadingAnswers, setRefinarLoadingAnswers] = useState(false);
  const [refinarOnboardingMode, setRefinarOnboardingMode] =
    useState<OnboardingMode>("full");
  const [showRefinarWizard, setShowRefinarWizard] = useState(false);
  const [refinarInitialAnswers, setRefinarInitialAnswers] = useState<
    CriteriaOnboardingAnswers | undefined
  >(undefined);
  const [refinarShowFrameworkPicker, setRefinarShowFrameworkPicker] =
    useState(false);
  const [refinarFrameworks, setRefinarFrameworks] = useState<FrameworkRow[] | null>(
    null,
  );
  const [refinarLegacyMode, setRefinarLegacyMode] = useState(false);

  const resetRefinarFlow = () => {
    setRefinarCriteriaInstanceId(null);
    setRefinarLoadingAnswers(false);
    setRefinarInitialAnswers(undefined);
    setShowRefinarWizard(false);
    setRefinarShowFrameworkPicker(false);
    setRefinarFrameworks(null);
    setRefinarLegacyMode(false);
  };

  // Ao abrir Refinar: carregar respostas; com framework_id abre wizard direto; legado sem framework_id usa perguntas do código; vazio → escolher framework no Supabase
  React.useEffect(() => {
    if (!refinarCriteriaInstanceId || !userId) return;
    let cancelled = false;
    setRefinarLoadingAnswers(true);
    setRefinarInitialAnswers(undefined);
    setShowRefinarWizard(false);
    setRefinarShowFrameworkPicker(false);
    setRefinarFrameworks(null);
    setRefinarLegacyMode(false);

    const hasAnswerContent = (a: CriteriaOnboardingAnswers | undefined) => {
      if (!a) return false;
      const { selectedFrameworkIds: _sf, ...blocos } = a;
      return Object.values(blocos).some(
        (bloco) =>
          bloco &&
          typeof bloco === "object" &&
          !Array.isArray(bloco) &&
          Object.keys(bloco as object).length > 0,
      );
    };

    supabasePersistence
      .getCriteriaAnswers(userId, refinarCriteriaInstanceId)
      .then(async (saved) => {
        if (cancelled) return;
        setRefinarLoadingAnswers(false);
        if (!saved) {
          setRefinarShowFrameworkPicker(true);
          return;
        }
        const hasContent = hasAnswerContent(saved.answers);
        if (hasContent && saved.framework_id) {
          const idsFromAnswers = saved.answers.selectedFrameworkIds;
          const idList =
            Array.isArray(idsFromAnswers) && idsFromAnswers.length > 0
              ? idsFromAnswers
              : [saved.framework_id];
          const fws = await fetchFrameworksByIds(idList);
          if (cancelled) return;
          if (fws.length > 0) {
            setRefinarFrameworks(fws);
            setRefinarInitialAnswers(saved.answers);
            setRefinarOnboardingMode(saved.onboarding_mode);
            setShowRefinarWizard(true);
            return;
          }
        }
        if (hasContent) {
          setRefinarLegacyMode(true);
          setRefinarInitialAnswers(saved.answers);
          setRefinarOnboardingMode(saved.onboarding_mode);
          setShowRefinarWizard(true);
          return;
        }
        setRefinarShowFrameworkPicker(true);
      })
      .catch(() => {
        if (!cancelled) setRefinarLoadingAnswers(false);
      });
    return () => {
      cancelled = true;
    };
  }, [refinarCriteriaInstanceId, userId]);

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
            <h5 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
              Conexões WhatsApp
            </h5>
            <button
              onClick={onAddConnection}
              className="text-[10px] font-bold text-emerald-600 hover:text-emerald-700 underline flex items-center gap-1"
            >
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
                  d="M12 4v16m8-8H4"
                />
              </svg>
              NOVA CONEXÃO
            </button>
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
                        Reconectar
                      </button>
                    )}
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDisconnectInstance(conn.id);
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

            {connections.length === 0 && (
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
                <p className="text-xs text-slate-400">Nenhuma conexão ativa</p>
                <button
                  onClick={onAddConnection}
                  className="mt-2 text-xs font-bold text-emerald-600 hover:text-emerald-700"
                >
                  Conectar WhatsApp
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex justify-between items-center px-1">
            <h5 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
              Critérios de Avaliação
            </h5>
          </div>
          <div className="space-y-2">
            {connections.map((conn) => {
              const criteria = instanceCriteria.get(conn.id);
              const hasCriteria =
                criteria &&
                Object.values(criteria).some((v) => v.trim() !== "");

              return (
                <div
                  key={conn.id}
                  className="p-3 bg-white border border-slate-200 rounded-xl shadow-sm"
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <div
                        className={`w-2 h-2 rounded-full ${getStatusColor(conn.status)}`}
                      />
                      <span className="text-xs font-black text-slate-800">
                        {conn.phoneNumber ? `+${conn.phoneNumber}` : conn.name}
                      </span>
                    </div>
                    <button
                      onClick={() => setEditingCriteriaInstanceId(conn.id)}
                      className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${
                        hasCriteria
                          ? "bg-emerald-50 text-emerald-600 hover:bg-emerald-100"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {hasCriteria ? "✏️ Editar" : "+ Adicionar"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setRefinarCriteriaInstanceId(conn.id);
                      }}
                      className="px-3 py-1.5 text-xs font-bold rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 transition-all"
                    >
                      Refinar critérios
                    </button>
                  </div>
                  {hasCriteria && (
                    <div className="mt-2 pt-2 border-t border-slate-100">
                      <p className="text-[10px] text-slate-500 line-clamp-2">
                        <span className="font-bold">
                          Critérios configurados:
                        </span>{" "}
                        Estrutura, SPICED, Solução, Objeções, Rapport
                      </p>
                    </div>
                  )}
                </div>
              );
            })}

            {connections.length === 0 && (
              <div className="p-4 text-center bg-slate-50 rounded-xl border-2 border-dashed border-slate-200">
                <p className="text-xs text-slate-400">
                  Nenhuma conexão disponível
                </p>
              </div>
            )}
          </div>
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

      {editingCriteriaInstanceId && (
        <CriteriaConfigComponent
          userId={userId}
          instanceId={editingCriteriaInstanceId}
          criteria={
            instanceCriteria.get(editingCriteriaInstanceId) || {
              estrutura: "",
              spiced: "",
              solucao: "",
              objeções: "",
              rapport: "",
            }
          }
          onSave={(criteria, generatedPrompt) => {
            onUpdateInstanceCriteria(
              editingCriteriaInstanceId,
              criteria,
              generatedPrompt,
            );
            setEditingCriteriaInstanceId(null);
          }}
          onCancel={() => setEditingCriteriaInstanceId(null)}
        />
      )}

      {refinarCriteriaInstanceId &&
        refinarShowFrameworkPicker &&
        !refinarLoadingAnswers && (
          <CriteriaFrameworkPicker
            onConfirm={(fws) => {
              setRefinarFrameworks(fws);
              setRefinarShowFrameworkPicker(false);
            }}
            onCancel={resetRefinarFlow}
          />
        )}

      {refinarCriteriaInstanceId && refinarLoadingAnswers && (
        <div
          className="fixed inset-0 bg-black/50 flex items-center justify-center z-100 p-4"
          style={{ pointerEvents: "auto" }}
          onClick={resetRefinarFlow}
        >
          <div
            className="bg-white rounded-2xl shadow-xl px-8 py-6 flex flex-col items-center gap-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="w-10 h-10 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin"
              aria-hidden
            />
            <p className="text-sm font-medium text-slate-700">
              Carregando suas respostas...
            </p>
          </div>
        </div>
      )}

      {refinarCriteriaInstanceId &&
        !refinarLoadingAnswers &&
        !showRefinarWizard &&
        !refinarShowFrameworkPicker &&
        refinarFrameworks &&
        refinarFrameworks.length > 0 && (
          <CriteriaOnboardingChoice
            onChoose={(mode) => {
              setRefinarOnboardingMode(mode);
              setRefinarInitialAnswers(undefined);
              setShowRefinarWizard(true);
            }}
            onCancel={resetRefinarFlow}
          />
        )}

      {refinarCriteriaInstanceId && showRefinarWizard && (
        <CriteriaOnboardingWizard
          key={`${refinarCriteriaInstanceId}-${refinarLegacyMode ? "legacy" : refinarFrameworks?.map((f) => f.id).join("-")}-${refinarOnboardingMode}-${refinarInitialAnswers ? "edit" : "new"}`}
          mode={refinarOnboardingMode}
          questions={
            refinarLegacyMode
              ? getFlatQuestionsForLegacyWizard(refinarOnboardingMode)
              : refinarFrameworks && refinarFrameworks.length > 0
                ? mergeQuestionsFromFrameworks(
                    refinarFrameworks,
                    refinarOnboardingMode,
                  )
                : []
          }
          frameworkName={
            refinarLegacyMode
              ? undefined
              : refinarFrameworks?.map((f) => f.name).join(", ")
          }
          initialAnswers={refinarInitialAnswers}
          onComplete={async (answers: CriteriaOnboardingAnswers) => {
            if (userId) {
              const ids = refinarFrameworks?.map((f) => f.id) ?? [];
              await supabasePersistence.saveCriteriaAnswers(
                userId,
                refinarCriteriaInstanceId,
                refinarLegacyMode
                  ? answers
                  : { ...answers, selectedFrameworkIds: ids },
                refinarOnboardingMode,
                refinarLegacyMode ? null : ids[0] ?? null,
              );
            }
            const defaultCriteria: CriteriaConfig = {
              estrutura: "",
              spiced: "",
              solucao: "",
              objeções: "",
              rapport: "",
            };
            onUpdateInstanceCriteria(
              refinarCriteriaInstanceId,
              defaultCriteria,
            );
            resetRefinarFlow();
          }}
          onCancel={() => {
            setShowRefinarWizard(false);
            if (refinarLegacyMode) resetRefinarFlow();
          }}
        />
      )}
    </div>
  );
};
