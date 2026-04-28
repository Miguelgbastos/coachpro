/**
 * Marca flows de UI onde os critérios (questionário + frameworks ligados ao onboarding)
 * devem ser lidos/gravados com `instance_id` vazio no Supabase (= um formulário por workspace).
 */
export const WORKSPACE_CRITERIA_FLOW_ID = "__workspace__";

export const getCriteriaPersistenceInstanceId = (
  flowOrInstanceId: string,
): string => {
  if (
    flowOrInstanceId === WORKSPACE_CRITERIA_FLOW_ID ||
    flowOrInstanceId === ""
  ) {
    return "";
  }
  return flowOrInstanceId;
};
