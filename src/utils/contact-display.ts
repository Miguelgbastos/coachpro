/**
 * Retorna o nome do contato adequado para exibição.
 * Quando o backend envia "LID: xxx..." (contato sem nome resolvido), exibe "Contato".
 */
export const getDisplayContactName = (contactName: string | undefined): string => {
  if (!contactName || contactName.trim() === "") return "Contato";
  if (contactName.startsWith("LID:")) return "Contato";
  return contactName;
};
