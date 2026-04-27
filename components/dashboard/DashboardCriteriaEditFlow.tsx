import React, { useCallback, useEffect, useState } from "react";
import { CriteriaFrameworkPicker } from "@/components/criteria-onboarding/CriteriaFrameworkPicker";
import { CriteriaOnboardingChoice } from "@/components/criteria-onboarding/CriteriaOnboardingChoice";
import { CriteriaOnboardingWizard } from "@/components/criteria-onboarding/CriteriaOnboardingWizard";
import { getFlatQuestionsForLegacyWizard } from "@/components/criteria-onboarding/constants";
import type {
  CriteriaOnboardingAnswers,
  OnboardingMode,
} from "@/components/criteria-onboarding/types";
import {
  fetchFrameworksByIds,
  mergeQuestionsFromFrameworks,
  type FrameworkRow,
} from "@/src/services/framework-service";
import { supabasePersistence } from "@/src/services/supabase-persistence";

type DashboardCriteriaEditFlowProps = {
  userId: string;
  instanceId: string;
  open: boolean;
  onClose: () => void;
  /** Após gravar no Supabase (mesmo fluxo que Ajustes → Refinar critérios). */
  onSaved?: () => void;
};

const emptyCriteria = (): CriteriaConfig => ({
  estrutura: "",
  spiced: "",
  solucao: "",
  objeções: "",
  rapport: "",
});

export const DashboardCriteriaEditFlow: React.FC<DashboardCriteriaEditFlowProps> = ({
  userId,
  instanceId,
  open,
  onClose,
  onSaved,
}) => {
  const [loadingAnswers, setLoadingAnswers] = useState(false);
  const [showFrameworkPicker, setShowFrameworkPicker] = useState(false);
  const [frameworks, setFrameworks] = useState<FrameworkRow[] | null>(null);
  const [legacyMode, setLegacyMode] = useState(false);
  const [onboardingMode, setOnboardingMode] =
    useState<OnboardingMode>("full");
  const [initialAnswers, setInitialAnswers] = useState<
    CriteriaOnboardingAnswers | undefined
  >(undefined);
  const [showWizard, setShowWizard] = useState(false);

  const reset = useCallback(() => {
    setLoadingAnswers(false);
    setShowFrameworkPicker(false);
    setFrameworks(null);
    setLegacyMode(false);
    setInitialAnswers(undefined);
    setShowWizard(false);
    setOnboardingMode("full");
  }, []);

  useEffect(() => {
    if (!open) {
      reset();
      return;
    }
    let cancelled = false;
    setLoadingAnswers(true);
    setInitialAnswers(undefined);
    setShowWizard(false);
    setShowFrameworkPicker(false);
    setFrameworks(null);
    setLegacyMode(false);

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
      .getCriteriaAnswers(userId, instanceId)
      .then(async (saved) => {
        if (cancelled) return;
        setLoadingAnswers(false);
        if (!saved) {
          setShowFrameworkPicker(true);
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
            setFrameworks(fws);
            setInitialAnswers(saved.answers);
            setOnboardingMode(saved.onboarding_mode);
            setShowWizard(true);
            return;
          }
        }
        if (hasContent) {
          setLegacyMode(true);
          setInitialAnswers(saved.answers);
          setOnboardingMode(saved.onboarding_mode);
          setShowWizard(true);
          return;
        }
        setShowFrameworkPicker(true);
      })
      .catch(() => {
        if (!cancelled) setLoadingAnswers(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, userId, instanceId, reset]);

  const handleWizardComplete = async (answers: CriteriaOnboardingAnswers) => {
    const ids = frameworks?.map((f) => f.id) ?? [];
    await supabasePersistence.saveCriteriaAnswers(
      userId,
      instanceId,
      legacyMode ? answers : { ...answers, selectedFrameworkIds: ids },
      onboardingMode,
      legacyMode ? null : ids[0] ?? null,
    );
    onSaved?.();
    reset();
    onClose();
  };

  if (!open) return null;

  if (loadingAnswers) {
    return (
      <div
        className="fixed inset-0 z-[140] overflow-y-auto bg-slate-900/70 backdrop-blur-sm flex items-start justify-center px-4 py-10"
        role="presentation"
      >
        <div
          className="bg-white rounded-2xl shadow-xl px-8 py-6 flex flex-col items-center gap-4 mt-[20vh]"
          role="status"
          aria-live="polite"
          aria-busy="true"
        >
          <div
            className="w-10 h-10 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin"
            aria-hidden
          />
          <p className="text-sm font-medium text-slate-700">
            Carregando suas respostas…
          </p>
        </div>
      </div>
    );
  }

  return (
    <>
      {showFrameworkPicker && (
        <CriteriaFrameworkPicker
          onConfirm={(fws) => {
            setFrameworks(fws);
            setShowFrameworkPicker(false);
          }}
          onCancel={() => {
            reset();
            onClose();
          }}
        />
      )}

      {!showWizard &&
        !showFrameworkPicker &&
        frameworks &&
        frameworks.length > 0 && (
          <CriteriaOnboardingChoice
            onChoose={(mode) => {
              setOnboardingMode(mode);
              setInitialAnswers(undefined);
              setShowWizard(true);
            }}
            onCancel={() => {
              reset();
              onClose();
            }}
          />
        )}

      {showWizard && (
        <CriteriaOnboardingWizard
          key={`${instanceId}-${legacyMode ? "legacy" : frameworks?.map((f) => f.id).join("-")}-${onboardingMode}-${initialAnswers ? "edit" : "new"}`}
          mode={onboardingMode}
          questions={
            legacyMode
              ? getFlatQuestionsForLegacyWizard(onboardingMode)
              : frameworks && frameworks.length > 0
                ? mergeQuestionsFromFrameworks(frameworks, onboardingMode)
                : []
          }
          frameworkName={
            legacyMode ? undefined : frameworks?.map((f) => f.name).join(", ")
          }
          initialAnswers={initialAnswers}
          onComplete={handleWizardComplete}
          onCancel={() => {
            setShowWizard(false);
            if (legacyMode) {
              reset();
              onClose();
            }
          }}
        />
      )}
    </>
  );
};
