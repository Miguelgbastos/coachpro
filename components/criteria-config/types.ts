import { CriteriaConfig } from "@/types";

export interface CriteriaConfigProps {
  criteria?: CriteriaConfig;
  userId?: string;
  /** Identificador da instância WhatsApp; usado para carregar `framework_id` em `criteria_answers` quando `frameworkId` não vem na prop. */
  instanceId?: string;
  /** UUID do framework em `frameworks_questions`. `null` = linha legada sem framework; omitido = resolver via instância ou critério “mais recente”. */
  frameworkId?: string | null;
  onSave: (criteria: CriteriaConfig, generatedPrompt?: string) => void;
  onCancel: () => void;
}
