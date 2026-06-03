import React, { useEffect, useMemo, useRef, useState } from "react";
import type { CriteriaConfig } from "@/types";
import type {
  CriteriaOnboardingAnswers,
  QuestionDefinition,
} from "@/components/criteria-onboarding/types";
import {
  fetchFrameworks,
  getExclusiveQuestionsGroupedByFramework,
  getSharedQuestionsFromCatalog,
  mergeQuestionsFromFrameworks,
  ONBOARDING_QUESTION_MODE,
  type FrameworkRow,
} from "@/src/services/framework-service";
import {
  collectQuestionsFromFrameworkGroups,
  flattenExclusiveStepsByFramework,
  groupQuestionsOnePerStep,
  questionsToById,
  type ExclusiveFrameworkStep,
} from "@/components/criteria-onboarding/build-wizard-steps";
import { StepMacrotema } from "@/components/criteria-onboarding/steps/StepMacrotema";
import { validateQuestionsAnswered } from "@/components/criteria-onboarding/validate-onboarding-answers";
import { sanitizeCriteriaAnswers } from "@/components/criteria-onboarding/question-value-utils";
import { supabasePersistence } from "@/src/services/supabase-persistence";
import { promptService } from "@/src/services/prompt-service";
import { buildCriteriaFromAnswers, deriveCriteriaConfigFromAnswers } from "@/src/services/criteria-builder";
import { generateCustomPrompt } from "@/geminiService";
import { showErrorToUser } from "@/src/utils/error-handler";
import { getCriteriaPersistenceInstanceId } from "@/constants/workspace-criteria";

type DashboardCriteriaEditFlowProps = {
  userId: string;
  instanceId: string;
  open: boolean;
  onClose: () => void;
  onSaved?: (payload: {
    criteria: CriteriaConfig;
    generatedPrompt?: string;
    selectedFrameworkIds: string[];
  }) => void;
  onSkip?: () => void;
  allowSkip?: boolean;
  /** Pré-seleciona frameworks ao retomar (após perguntas universais). */
  initialFrameworkIds?: string[];
  skipCriteriaStage?: boolean;
  /** Progresso global do onboarding (ex.: etapa 3 de 3 no heat map). */
  overallProgress?: { step: number; total: number };
  /** Ao fechar (X), persiste frameworks/respostas parciais antes de sair. */
  saveProgressOnClose?: boolean;
  requireAllAnswers?: boolean;
};

type ModalStage = "frameworks" | "universal" | "exclusive" | "criteria";

const DEFAULT_CRITERIA: CriteriaConfig = {
  estrutura:
    "Abertura adequada, apresentação profissional, identificação de necessidade, fechamento claro.",
  spiced:
    "Situação, Problema, Implicação, Necessidade (SPIN) explorados na conversa.",
  solucao:
    "Apresentação clara da solução, benefícios destacados, valor percebido pelo cliente.",
  objeções:
    "Identificação de objeções, tratamento adequado, transformação em oportunidade.",
  rapport:
    "Conexão empática, comunicação clara, engajamento mantido, tom profissional e amigável.",
};

const isEmptyCriteria = (c: CriteriaConfig): boolean =>
  !c || Object.values(c).every((v) => !String(v).trim());

const mergeAnswers = (
  prev: CriteriaOnboardingAnswers,
  partial: CriteriaOnboardingAnswers,
): CriteriaOnboardingAnswers => ({
  ...prev,
  ...(partial.contexto && { contexto: { ...prev.contexto, ...partial.contexto } }),
  ...(partial.qualificacao && {
    qualificacao: { ...prev.qualificacao, ...partial.qualificacao },
  }),
  ...(partial.diagnostico && {
    diagnostico: { ...prev.diagnostico, ...partial.diagnostico },
  }),
  ...(partial.postura && { postura: { ...prev.postura, ...partial.postura } }),
  ...(partial.sucesso && { sucesso: { ...prev.sucesso, ...partial.sucesso } }),
});

const QUESTION_MODE = ONBOARDING_QUESTION_MODE;

const resolveInitialFlowState = (
  allFrameworks: FrameworkRow[],
  savedAnswers: CriteriaOnboardingAnswers | null,
  selectedIds: string[],
  options?: { skipCriteriaStage?: boolean },
): { stage: ModalStage; stepIndex: number; isComplete: boolean } => {
  const universalQuestions = getSharedQuestionsFromCatalog(allFrameworks, QUESTION_MODE);
  const universalSteps = groupQuestionsOnePerStep(universalQuestions);
  const universalById = questionsToById(universalQuestions);

  if (selectedIds.length === 0) {
    return { stage: "frameworks", stepIndex: 0, isComplete: false };
  }

  if (universalSteps.length > 0) {
    if (!savedAnswers) {
      return { stage: "universal", stepIndex: 0, isComplete: false };
    }

    for (let i = 0; i < universalSteps.length; i += 1) {
      const err = validateQuestionsAnswered(
        universalSteps[i].questionIds,
        savedAnswers,
        universalById,
      );
      if (err) return { stage: "universal", stepIndex: i, isComplete: false };
    }
  }

  const exclusiveGroups = getExclusiveQuestionsGroupedByFramework(
    allFrameworks,
    selectedIds,
    QUESTION_MODE,
  );
  const exclusiveSteps = flattenExclusiveStepsByFramework(exclusiveGroups);
  const exclusiveQuestions = collectQuestionsFromFrameworkGroups(exclusiveGroups);
  const allById = questionsToById([...universalQuestions, ...exclusiveQuestions]);

  if (exclusiveSteps.length > 0) {
    if (!savedAnswers) {
      return { stage: "exclusive", stepIndex: 0, isComplete: false };
    }

    for (let i = 0; i < exclusiveSteps.length; i += 1) {
      const err = validateQuestionsAnswered(
        exclusiveSteps[i].questionIds,
        savedAnswers,
        allById,
      );
      if (err) return { stage: "exclusive", stepIndex: i, isComplete: false };
    }
  }

  if (options?.skipCriteriaStage) {
    return { stage: "frameworks", stepIndex: 0, isComplete: true };
  }

  return { stage: "criteria", stepIndex: 0, isComplete: false };
};

const buildFallbackPrompt = (
  formData: CriteriaConfig,
  mergedAnswers: CriteriaOnboardingAnswers,
): string => {
  const fromAnswers = buildCriteriaFromAnswers(mergedAnswers).trim();
  if (fromAnswers) return fromAnswers;

  return [
    `ESTRUTURA: ${formData.estrutura}`,
    `FRAMEWORK: ${formData.spiced}`,
    `SOLUÇÃO: ${formData.solucao}`,
    `OBJEÇÕES: ${formData.objeções}`,
    `RAPPORT: ${formData.rapport}`,
  ].join("\n\n");
};

export const DashboardCriteriaEditFlow: React.FC<DashboardCriteriaEditFlowProps> = ({
  userId,
  instanceId,
  open,
  onClose,
  onSaved,
  onSkip,
  allowSkip = false,
  initialFrameworkIds,
  skipCriteriaStage = false,
  requireAllAnswers = true,
  overallProgress,
  saveProgressOnClose = false,
}) => {
  const [loading, setLoading] = useState(false);
  const [frameworks, setFrameworks] = useState<FrameworkRow[]>([]);
  const [selectedFrameworkIds, setSelectedFrameworkIds] = useState<string[]>([]);
  const [stage, setStage] = useState<ModalStage>("frameworks");
  const [questionStepIndex, setQuestionStepIndex] = useState(0);
  const [answers, setAnswers] = useState<CriteriaOnboardingAnswers>({});
  const [formData, setFormData] = useState<CriteriaConfig>(DEFAULT_CRITERIA);
  const [generatedPrompt, setGeneratedPrompt] = useState<string | null>(null);
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [isGeneratingPrompt, setIsGeneratingPrompt] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [suggestedFromDb, setSuggestedFromDb] = useState(false);
  const pendingAutoFinalizeRef = useRef(false);

  const persistenceInstanceId = useMemo(
    () => getCriteriaPersistenceInstanceId(instanceId),
    [instanceId],
  );

  useEffect(() => {
    if (!open) return;

    let cancelled = false;
    setLoading(true);
    setSaveError(null);

    void (async () => {
      const [allFrameworks, savedAnswers, workspaceFrameworkIds] = await Promise.all([
        fetchFrameworks(),
        supabasePersistence.getCriteriaAnswers(userId, persistenceInstanceId),
        supabasePersistence.getWorkspaceFrameworkSelections(userId),
      ]);
      if (cancelled) return;

      setFrameworks(allFrameworks);

      const idsFromInitial =
        initialFrameworkIds?.filter((id) => typeof id === "string" && id.trim()) ?? [];
      const idsFromAnswers = savedAnswers?.answers?.selectedFrameworkIds;
      const selectedIds =
        idsFromInitial.length > 0
          ? idsFromInitial
          : Array.isArray(idsFromAnswers) && idsFromAnswers.length > 0
            ? idsFromAnswers
            : workspaceFrameworkIds.length > 0
              ? workspaceFrameworkIds
              : savedAnswers?.framework_id
                ? [savedAnswers.framework_id]
                : [];
      setSelectedFrameworkIds(selectedIds);

      const selectedFrameworkRows = allFrameworks.filter((fw) =>
        selectedIds.includes(fw.id),
      );
      const activeQuestions = mergeQuestionsFromFrameworks(
        selectedFrameworkRows,
        ONBOARDING_QUESTION_MODE,
      );

      const sanitizedSavedAnswers = savedAnswers?.answers
        ? sanitizeCriteriaAnswers(savedAnswers.answers, activeQuestions)
        : null;

      if (sanitizedSavedAnswers) {
        setAnswers(sanitizedSavedAnswers);
      } else {
        setAnswers({});
      }

      const frameworkSeedId = selectedIds[0] ?? savedAnswers?.framework_id;
      const criteriaRes = await promptService.getCriteria(
        userId,
        frameworkSeedId ?? undefined,
      );
      if (cancelled) return;

      if (criteriaRes.data) {
        const criteriaFromDb: CriteriaConfig = {
          estrutura: criteriaRes.data.estrutura ?? "",
          spiced: criteriaRes.data.spiced ?? "",
          solucao: criteriaRes.data.solucao ?? "",
          objeções: criteriaRes.data.objecoes ?? "",
          rapport: criteriaRes.data.rapport ?? "",
        };
        setFormData(
          isEmptyCriteria(criteriaFromDb) ? DEFAULT_CRITERIA : criteriaFromDb,
        );
        if (criteriaRes.data.generated_prompt?.trim()) {
          setGeneratedPrompt(criteriaRes.data.generated_prompt.trim());
          setShowPromptPreview(true);
        } else {
          setGeneratedPrompt(null);
          setShowPromptPreview(false);
        }
        setSuggestedFromDb(true);
      } else {
        setFormData(DEFAULT_CRITERIA);
        setGeneratedPrompt(null);
        setShowPromptPreview(false);
        setSuggestedFromDb(false);
      }

      const { stage: initialStage, stepIndex, isComplete } = resolveInitialFlowState(
        allFrameworks,
        sanitizedSavedAnswers,
        selectedIds,
        { skipCriteriaStage },
      );
      setStage(initialStage);
      setQuestionStepIndex(stepIndex);
      pendingAutoFinalizeRef.current = isComplete && skipCriteriaStage;
      setLoading(false);
    })().catch((error: unknown) => {
      if (cancelled) return;
      setLoading(false);
      showErrorToUser(error, "Erro ao carregar critérios");
    });

    return () => {
      cancelled = true;
    };
  }, [
    open,
    userId,
    persistenceInstanceId,
    initialFrameworkIds,
    skipCriteriaStage,
  ]);

  const universalQuestions = useMemo(
    () => getSharedQuestionsFromCatalog(frameworks, QUESTION_MODE),
    [frameworks],
  );

  const selectedFrameworkRows = useMemo(() => {
    if (selectedFrameworkIds.length === 0) return [];
    const idSet = new Set(selectedFrameworkIds);
    return frameworks.filter((f) => idSet.has(f.id));
  }, [frameworks, selectedFrameworkIds]);

  const exclusiveGroups = useMemo(
    () =>
      getExclusiveQuestionsGroupedByFramework(
        frameworks,
        selectedFrameworkIds,
        QUESTION_MODE,
      ),
    [frameworks, selectedFrameworkIds],
  );

  const exclusiveQuestions = useMemo(
    () => collectQuestionsFromFrameworkGroups(exclusiveGroups),
    [exclusiveGroups],
  );

  const universalSteps = useMemo(
    () => groupQuestionsOnePerStep(universalQuestions),
    [universalQuestions],
  );

  const exclusiveSteps = useMemo(
    () => flattenExclusiveStepsByFramework(exclusiveGroups),
    [exclusiveGroups],
  );

  const currentExclusiveStep =
    stage === "exclusive" ? (exclusiveSteps[questionStepIndex] as ExclusiveFrameworkStep | undefined) : undefined;

  const activeSteps =
    stage === "universal"
      ? universalSteps
      : stage === "exclusive"
        ? exclusiveSteps
        : [];

  const currentStep = activeSteps[questionStepIndex];
  const isQuestionFirst = questionStepIndex === 0;
  const isQuestionLast =
    activeSteps.length === 0 || questionStepIndex === activeSteps.length - 1;

  const allQuestions = useMemo(
    () => [...universalQuestions, ...exclusiveQuestions],
    [universalQuestions, exclusiveQuestions],
  );

  const buildPersistableAnswers = (): CriteriaOnboardingAnswers =>
    sanitizeCriteriaAnswers(
      { ...answers, selectedFrameworkIds },
      allQuestions,
    );

  const questionsById = useMemo(
    () => questionsToById(allQuestions),
    [allQuestions],
  );

  const titleLabel = useMemo(() => {
    if (stage === "criteria") return "Painéis Heat Map";
    if (stage === "universal") return "Perguntas universais";
    if (stage === "frameworks") return "Escolha os frameworks";
    if (stage === "exclusive" && currentExclusiveStep) {
      return currentExclusiveStep.frameworkName;
    }
    if (selectedFrameworkRows.length === 0) return "Critérios de avaliação";
    return selectedFrameworkRows.map((f) => f.name).join(", ");
  }, [stage, selectedFrameworkRows, currentExclusiveStep]);

  const totalFlowSteps = useMemo(() => {
    let count = 1;
    if (universalSteps.length > 0) count += 1;
    count += 1;
    if (!skipCriteriaStage) count += 1;
    return count;
  }, [skipCriteriaStage, universalSteps.length]);

  const visualStepIndex = useMemo(() => {
    if (stage === "frameworks") return 1;
    if (stage === "universal") return 2;
    if (stage === "exclusive") {
      return universalSteps.length > 0 ? 3 : 2;
    }
    if (stage === "criteria") return totalFlowSteps;
    return 1;
  }, [stage, universalSteps.length, totalFlowSteps]);

  const displayStepIndex = overallProgress?.step ?? visualStepIndex;
  const displayTotalSteps = overallProgress?.total ?? totalFlowSteps;

  const isLastStepOfFlow = useMemo(() => {
    if (stage === "criteria") return true;
    if (stage === "exclusive") return isQuestionLast;
    if (stage === "universal") {
      return isQuestionLast && exclusiveSteps.length === 0;
    }
    if (stage === "frameworks") {
      return universalSteps.length === 0 && exclusiveSteps.length === 0;
    }
    return false;
  }, [
    stage,
    isQuestionLast,
    universalSteps.length,
    exclusiveSteps.length,
  ]);

  const hasAnswerContent = (value: CriteriaOnboardingAnswers): boolean => {
    const blocks = [
      "contexto",
      "qualificacao",
      "diagnostico",
      "postura",
      "sucesso",
    ] as const;
    for (const bloco of blocks) {
      const block = value[bloco];
      if (!block || typeof block !== "object") continue;
      for (const answer of Object.values(block)) {
        if (
          answer !== undefined &&
          answer !== null &&
          String(answer).trim() !== ""
        ) {
          return true;
        }
      }
    }
    return false;
  };

  const persistPartialProgress = async (): Promise<void> => {
    if (selectedFrameworkIds.length > 0) {
      await supabasePersistence.saveFrameworkSelections(
        userId,
        persistenceInstanceId,
        selectedFrameworkIds,
      );
    }

    const mergedAnswers = buildPersistableAnswers();

    if (hasAnswerContent(mergedAnswers) || selectedFrameworkIds.length > 0) {
      await supabasePersistence.saveCriteriaAnswers(
        userId,
        persistenceInstanceId,
        mergedAnswers,
        QUESTION_MODE,
        selectedFrameworkIds[0] ?? null,
      );
    }

    if (stage === "criteria" && !isEmptyCriteria(formData)) {
      const mergedForPrompt: CriteriaOnboardingAnswers = {
        ...mergedAnswers,
        selectedFrameworkIds,
      };
      let promptToPersist = generatedPrompt?.trim() || "";
      if (!promptToPersist) {
        promptToPersist = buildFallbackPrompt(formData, mergedForPrompt);
      }
      await promptService.saveCriteria(userId, formData, promptToPersist, {
        frameworkId: selectedFrameworkIds[0] ?? null,
      });
    }
  };

  const handleCloseWithSave = () => {
    void (async () => {
      if (saveProgressOnClose) {
        try {
          await persistPartialProgress();
        } catch (error) {
          console.warn("[DashboardCriteriaEditFlow] save on close:", error);
        }
      }
      onClose();
    })();
  };

  const stageSubtitle = useMemo(() => {
    if (stage === "universal") {
      return `Perguntas universais (${questionStepIndex + 1}/${Math.max(universalSteps.length, 1)})`;
    }
    if (stage === "frameworks") {
      return "Seleção de frameworks (pode escolher mais de um)";
    }
    if (stage === "criteria") {
      return "Configuração dos painéis Heat Map";
    }
    if (stage === "exclusive" && currentExclusiveStep) {
      return `${currentExclusiveStep.frameworkName} (${currentExclusiveStep.stepInFramework}/${currentExclusiveStep.totalInFramework})`;
    }
    if (stage === "exclusive") {
      return `Perguntas específicas (${questionStepIndex + 1}/${Math.max(exclusiveSteps.length, 1)})`;
    }
    return null;
  }, [stage, questionStepIndex, universalSteps.length, exclusiveSteps.length, currentExclusiveStep]);

  const handleToggleFramework = (id: string) => {
    setSelectedFrameworkIds((prev) =>
      prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id],
    );
  };

  const handleGeneratePrompt = async () => {
    setIsGeneratingPrompt(true);
    setSaveError(null);
    try {
      const contextFromAnswers = buildCriteriaFromAnswers({
        ...answers,
        selectedFrameworkIds,
      });
      const result = await generateCustomPrompt(
        formData,
        contextFromAnswers.trim() ? contextFromAnswers : undefined,
      );
      setGeneratedPrompt(result.prompt);
      setShowPromptPreview(true);
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "Erro ao gerar prompt personalizado.",
      );
    } finally {
      setIsGeneratingPrompt(false);
    }
  };

  const handleSaveUnified = async () => {
    if (selectedFrameworkIds.length === 0) {
      setSaveError("Selecione pelo menos um framework para continuar.");
      return;
    }

    const mergedAnswers = buildPersistableAnswers();

    if (requireAllAnswers && allQuestions.length > 0) {
      const allById = questionsToById(allQuestions) as Record<string, QuestionDefinition>;
      const validationError = validateQuestionsAnswered(
        allQuestions.map((q) => q.id),
        mergedAnswers,
        allById,
      );
      if (validationError && !generatedPrompt?.trim() && !suggestedFromDb) {
        setSaveError(validationError);
        return;
      }
    }

    setIsSaving(true);
    setSaveError(null);
    try {
      const firstFrameworkId = selectedFrameworkIds[0] ?? null;

      await supabasePersistence.saveCriteriaAnswers(
        userId,
        persistenceInstanceId,
        mergedAnswers,
        QUESTION_MODE,
        firstFrameworkId,
      );

      let promptToPersist = generatedPrompt?.trim() || "";
      if (!promptToPersist) {
        try {
          const contextFromAnswers = buildCriteriaFromAnswers(mergedAnswers);
          const generated = await generateCustomPrompt(
            formData,
            contextFromAnswers.trim() ? contextFromAnswers : undefined,
          );
          promptToPersist = generated.prompt;
        } catch (error) {
          if (import.meta.env.DEV) {
            console.warn(
              "Prompt IA indisponível; usando fallback determinístico.",
              error,
            );
          }
          promptToPersist = buildFallbackPrompt(formData, mergedAnswers);
        }
        setGeneratedPrompt(promptToPersist);
      }

      const res = await promptService.saveCriteria(
        userId,
        formData,
        promptToPersist,
        { frameworkId: firstFrameworkId },
      );
      if (res.error) throw new Error(res.error.message);

      onSaved?.({
        criteria: formData,
        generatedPrompt: promptToPersist || undefined,
        selectedFrameworkIds,
      });
      if (!skipCriteriaStage) {
        onClose();
      }
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "Erro ao salvar questionário.",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const goToNextAfterExclusive = () => {
    if (skipCriteriaStage) {
      void handleSaveUnified();
      return;
    }
    const mergedAnswers: CriteriaOnboardingAnswers = {
      ...answers,
      selectedFrameworkIds,
    };
    const derived = deriveCriteriaConfigFromAnswers(mergedAnswers);
    setFormData((prev) => {
      if (suggestedFromDb && !isEmptyCriteria(prev)) return prev;
      return {
        estrutura: derived.estrutura?.trim() || prev.estrutura,
        spiced: derived.spiced?.trim() || prev.spiced,
        solucao: derived.solucao?.trim() || prev.solucao,
        objeções: derived.objeções?.trim() || prev.objeções,
        rapport: derived.rapport?.trim() || prev.rapport,
      };
    });
    setStage("criteria");
  };

  const goToNextAfterUniversal = () => {
    if (exclusiveSteps.length === 0) {
      goToNextAfterExclusive();
      return;
    }

    const mergedAnswers: CriteriaOnboardingAnswers = {
      ...answers,
      selectedFrameworkIds,
    };
    const allById = questionsToById(allQuestions) as Record<string, QuestionDefinition>;
    let firstMissingExclusiveStep = -1;
    for (let i = 0; i < exclusiveSteps.length; i += 1) {
      const err = validateQuestionsAnswered(
        exclusiveSteps[i].questionIds,
        mergedAnswers,
        allById,
      );
      if (err) {
        firstMissingExclusiveStep = i;
        break;
      }
    }

    if (firstMissingExclusiveStep === -1) {
      goToNextAfterExclusive();
      return;
    }

    setStage("exclusive");
    setQuestionStepIndex(firstMissingExclusiveStep);
    setSaveError(null);
  };

  const goToNextAfterFrameworks = async () => {
    if (selectedFrameworkIds.length === 0) {
      setSaveError("Selecione pelo menos um framework.");
      return;
    }

    setSaveError(null);

    try {
      await supabasePersistence.saveFrameworkSelections(
        userId,
        persistenceInstanceId,
        selectedFrameworkIds,
      );
    } catch (error) {
      console.error("Erro ao salvar frameworks:", error);
    }

    if (universalSteps.length === 0) {
      goToNextAfterUniversal();
      return;
    }

    const mergedAnswers: CriteriaOnboardingAnswers = {
      ...answers,
      selectedFrameworkIds,
    };
    const universalById = questionsToById(universalQuestions) as Record<
      string,
      QuestionDefinition
    >;
    let firstMissingUniversalStep = -1;
    for (let i = 0; i < universalSteps.length; i += 1) {
      const err = validateQuestionsAnswered(
        universalSteps[i].questionIds,
        mergedAnswers,
        universalById,
      );
      if (err) {
        firstMissingUniversalStep = i;
        break;
      }
    }

    if (firstMissingUniversalStep === -1) {
      goToNextAfterUniversal();
      return;
    }

    setStage("universal");
    setQuestionStepIndex(firstMissingUniversalStep);
  };

  useEffect(() => {
    if (!open || loading || !pendingAutoFinalizeRef.current) return;
    pendingAutoFinalizeRef.current = false;
    void handleSaveUnified();
  }, [open, loading]);

  const validateCurrentStep = (): string | null => {
    if (!requireAllAnswers || !currentStep) return null;
    return validateQuestionsAnswered(
      currentStep.questionIds,
      answers,
      questionsById as Record<string, QuestionDefinition>,
    );
  };

  const handleBack = () => {
    if (loading) return;
    setSaveError(null);
    if (stage === "frameworks") {
      return;
    }
    if (stage === "universal") {
      if (isQuestionFirst) {
        setStage("frameworks");
        setQuestionStepIndex(0);
      } else {
        setQuestionStepIndex((i) => i - 1);
      }
      return;
    }
    if (stage === "exclusive") {
      if (isQuestionFirst) {
        if (universalSteps.length > 0) {
          setStage("universal");
          setQuestionStepIndex(Math.max(universalSteps.length - 1, 0));
        } else {
          setStage("frameworks");
          setQuestionStepIndex(0);
        }
      } else {
        setQuestionStepIndex((i) => i - 1);
      }
      return;
    }
    if (stage === "criteria") {
      if (exclusiveSteps.length > 0) {
        setStage("exclusive");
        setQuestionStepIndex(exclusiveSteps.length - 1);
      } else if (universalSteps.length > 0) {
        setStage("universal");
        setQuestionStepIndex(universalSteps.length - 1);
      } else {
        setStage("frameworks");
        setQuestionStepIndex(0);
      }
    }
  };

  const handlePrimaryAction = () => {
    if (loading) return;
    if (stage === "frameworks") {
      if (selectedFrameworkIds.length === 0) {
        setSaveError("Selecione pelo menos um framework.");
        return;
      }
      setSaveError(null);
      void goToNextAfterFrameworks();
      return;
    }
    if (stage === "universal" || stage === "exclusive") {
      const validationError = validateCurrentStep();
      if (validationError) {
        setSaveError(validationError);
        return;
      }
      setSaveError(null);
      if (stage === "universal") {
        if (isQuestionLast) {
          goToNextAfterUniversal();
        } else {
          setQuestionStepIndex((i) => i + 1);
        }
        return;
      }
      if (isQuestionLast) {
        goToNextAfterExclusive();
      } else {
        setQuestionStepIndex((i) => i + 1);
      }
      return;
    }
    void handleSaveUnified();
  };

  const renderQuestionStep = () => {
    if (!currentStep) {
      return (
        <div className="space-y-4">
          <p className="text-sm text-slate-500">
            Nenhuma pergunta disponível nesta etapa.
          </p>
          <button
            type="button"
            onClick={() => {
              if (stage === "universal") goToNextAfterUniversal();
              else goToNextAfterExclusive();
            }}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-sm font-bold hover:bg-emerald-700"
          >
            Continuar
          </button>
        </div>
      );
    }

    return (
      <StepMacrotema
        questionIds={currentStep.questionIds}
        answers={answers}
        onChange={(partial) => setAnswers((prev) => mergeAnswers(prev, partial))}
        questionsById={questionsById as Record<string, QuestionDefinition>}
        description={
          stage === "universal"
            ? "14 macrotemas universais — aplicam-se a qualquer método de vendas e personalizam a análise da IA."
            : `Perguntas específicas do framework ${currentExclusiveStep?.frameworkName ?? ""}.`
        }
      />
    );
  };

  const primaryButtonLabel = useMemo(() => {
    if (isSaving) return "Salvando...";
    if (isLastStepOfFlow) return "Concluir";
    return "Próximo";
  }, [isLastStepOfFlow, isSaving, stage]);

  const backButtonLabel = "Anterior";
  const showBackButton = stage !== "frameworks";

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[160] overflow-x-hidden overflow-y-auto overscroll-y-contain bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-900"
      style={{ pointerEvents: "auto" }}
    >
      <div className="flex min-h-[100dvh] w-full min-w-0 items-start justify-center px-4 py-6 pb-12 sm:items-center sm:py-10">
        <div
          className="my-auto flex h-[min(92dvh,calc(100dvh-2rem))] w-full max-w-[min(56rem,calc(100vw-2rem))] min-h-0 min-w-0 shrink flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="p-6 border-b border-slate-200">
            <div className="flex min-w-0 items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="text-lg font-black text-slate-800 sm:text-2xl">
                  Critérios de Avaliação
                </h2>
                <p className="mt-1 text-xs font-bold uppercase tracking-wide text-emerald-600 break-words">
                  {titleLabel}
                </p>
                {stageSubtitle ? (
                  <p className="text-xs font-bold uppercase tracking-wide text-slate-500 mt-1">
                    {stageSubtitle}
                  </p>
                ) : null}
                <p className="text-sm text-slate-500 mt-1">
                  Etapa {displayStepIndex} de {displayTotalSteps}
                </p>
                {suggestedFromDb && stage === "criteria" && (
                  <p className="text-xs text-emerald-700 mt-1">
                    Critérios existentes carregados como sugestão.
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={handleCloseWithSave}
                className="p-2 text-slate-400 hover:text-slate-600 transition-colors"
                aria-label="Fechar e salvar progresso"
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
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>
            <div className="flex gap-2 mt-4">
              {Array.from({ length: displayTotalSteps }).map((_, i) => (
                <div
                  key={i}
                  className={`h-1.5 flex-1 rounded-full transition-colors ${
                    i + 1 <= displayStepIndex ? "bg-emerald-500" : "bg-slate-200"
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-6">
            {loading ? (
              <div className="h-full flex flex-col items-center justify-center gap-4">
                <div className="w-10 h-10 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                <p className="text-sm text-slate-600">
                  Carregando questionário e critérios...
                </p>
              </div>
              ) : stage === "frameworks" ? (
                <div className="space-y-5">
                  <p className="text-sm text-slate-500 leading-relaxed">
                    Selecione um ou mais frameworks de vendas. Em seguida você
                    responderá às{" "}
                    <span className="font-bold text-slate-700">
                      perguntas universais
                    </span>{" "}
                    e depois às perguntas específicas de cada framework
                    selecionado, em sequência.
                  </p>
                  {selectedFrameworkIds.length > 0 ? (
                    <p className="text-xs font-bold text-emerald-700">
                      {selectedFrameworkIds.length} framework
                      {selectedFrameworkIds.length > 1 ? "s" : ""} selecionado
                      {selectedFrameworkIds.length > 1 ? "s" : ""}:{" "}
                      {selectedFrameworkRows.map((f) => f.name).join(", ")}
                    </p>
                  ) : null}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {frameworks.map((fw) => {
                    const selected = selectedFrameworkIds.includes(fw.id);
                    return (
                      <button
                        key={fw.id}
                        type="button"
                        onClick={() => handleToggleFramework(fw.id)}
                        className={`text-left rounded-2xl border-2 p-4 transition-all ${
                          selected
                            ? "border-emerald-500 bg-emerald-50"
                            : "border-slate-200 hover:border-emerald-300"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-bold text-slate-800">{fw.name}</h3>
                          {selected ? (
                            <span className="text-emerald-600 text-xs font-black">
                              Selecionado
                            </span>
                          ) : null}
                        </div>
                        {fw.description ? (
                          <p className="mt-1 text-xs text-slate-500">{fw.description}</p>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : stage === "universal" || stage === "exclusive" ? (
              <div className="space-y-4">
                <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">
                  {currentStep?.title ?? "Pergunta"}
                </p>
                {renderQuestionStep()}
              </div>
            ) : (
              <div className="space-y-6">
                <p className="text-sm text-slate-500">
                  Defina os critérios dos pilares do Heatmap. Este conteúdo será
                  salvo junto das respostas do questionário.
                </p>
                <div className="space-y-2">
                  <label className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                    Estrutura
                  </label>
                  <textarea
                    value={formData.estrutura}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, estrutura: e.target.value }))
                    }
                    className="w-full p-4 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none resize-none min-h-[90px] text-sm text-slate-900 placeholder:text-slate-400"
                  />
                </div>
                <div className="space-y-2">
                  <label className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                    SPICED / Framework
                  </label>
                  <textarea
                    value={formData.spiced}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, spiced: e.target.value }))
                    }
                    className="w-full p-4 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none resize-none min-h-[90px] text-sm text-slate-900 placeholder:text-slate-400"
                  />
                </div>
                <div className="space-y-2">
                  <label className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                    Solução
                  </label>
                  <textarea
                    value={formData.solucao}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, solucao: e.target.value }))
                    }
                    className="w-full p-4 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none resize-none min-h-[90px] text-sm text-slate-900 placeholder:text-slate-400"
                  />
                </div>
                <div className="space-y-2">
                  <label className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                    Objeções
                  </label>
                  <textarea
                    value={formData.objeções}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, objeções: e.target.value }))
                    }
                    className="w-full p-4 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none resize-none min-h-[90px] text-sm text-slate-900 placeholder:text-slate-400"
                  />
                </div>
                <div className="space-y-2">
                  <label className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                    Rapport
                  </label>
                  <textarea
                    value={formData.rapport}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, rapport: e.target.value }))
                    }
                    className="w-full p-4 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none resize-none min-h-[90px] text-sm text-slate-900 placeholder:text-slate-400"
                  />
                </div>

                {(showPromptPreview || generatedPrompt) && (
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl">
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <p className="text-xs font-black uppercase tracking-wider text-slate-700">
                        Prompt gerado
                      </p>
                      <button
                        type="button"
                        onClick={() => setShowPromptPreview((prev) => !prev)}
                        className="text-xs text-slate-500 hover:text-slate-700"
                      >
                        {showPromptPreview ? "Ocultar" : "Mostrar"}
                      </button>
                    </div>
                    {showPromptPreview && (
                      <textarea
                        value={generatedPrompt ?? ""}
                        onChange={(e) => setGeneratedPrompt(e.target.value)}
                        className="w-full p-3 border border-slate-200 rounded-lg min-h-[160px] text-sm text-slate-900 placeholder:text-slate-400 focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    )}
                  </div>
                )}
              </div>
            )}

            {saveError ? (
              <div className="mt-5 p-3 rounded-xl border border-red-200 bg-red-50 text-sm text-red-700">
                {saveError}
              </div>
            ) : null}
          </div>

          <div className="p-6 border-t border-slate-200 flex flex-wrap gap-3">
            {showBackButton ? (
              <button
                type="button"
                onClick={handleBack}
                className="px-6 py-3 border border-slate-300 text-slate-700 font-bold rounded-xl hover:bg-slate-50 transition-colors"
              >
                {backButtonLabel}
              </button>
            ) : null}

            <div className="flex-1" />

            {stage === "criteria" && (
              <button
                type="button"
                onClick={handleGeneratePrompt}
                disabled={isGeneratingPrompt || isSaving}
                className="px-6 py-3 border-2 border-emerald-500 text-emerald-600 font-bold rounded-xl hover:bg-emerald-50 transition-colors disabled:opacity-50"
              >
                {isGeneratingPrompt ? "Gerando..." : "Gerar Prompt"}
              </button>
            )}

            <button
              type="button"
              onClick={handlePrimaryAction}
              disabled={isSaving || isGeneratingPrompt}
              className="px-6 py-3 bg-emerald-500 text-white font-black rounded-xl hover:bg-emerald-600 shadow-lg shadow-emerald-500/20 transition-all active:scale-[0.98] disabled:opacity-50"
            >
              {primaryButtonLabel}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
