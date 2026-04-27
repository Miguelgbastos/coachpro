import { CriteriaConfig } from "@/types";

export interface CriteriaConfigProps {
  criteria?: CriteriaConfig;
  userId?: string;
  /** Identificador da instância WhatsApp; usado para carregar `framework_id` das respostas quando `frameworkId` não vem na prop. */
  instanceId?: string;
  /** UUID do framework em `frameworks`. `null` = sem framework principal; omitido = resolver via instância ou critério mais recente. */
  frameworkId?: string | null;
  onSave: (criteria: CriteriaConfig, generatedPrompt?: string) => void;
  onCancel: () => void;
}
