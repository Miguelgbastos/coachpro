import { CriteriaConfig } from "@/types";

export interface CriteriaConfigProps {
    criteria: CriteriaConfig;
    userId?: string;
    /** Quando informado, o "Gerar prompt" usa as 24 respostas do questionário (criteria_answers) desta instância, se existirem. */
    instanceId?: string;
    onSave: (criteria: CriteriaConfig, generatedPrompt?: string) => void;
    onCancel: () => void;
  }