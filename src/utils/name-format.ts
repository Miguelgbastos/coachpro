/**
 * Formata nome para "Title Case" simples:
 * - remove espaços extras
 * - deixa cada palavra com inicial maiúscula e resto minúsculo
 */
export const formatDisplayName = (value?: string | null): string => {
  const cleaned = (value || "").trim().replace(/\s+/g, " ");
  if (!cleaned) return "";
  return cleaned
    .split(" ")
    .map((part) => {
      const [first = "", ...rest] = part;
      return `${first.toLocaleUpperCase("pt-BR")}${rest.join("").toLocaleLowerCase("pt-BR")}`;
    })
    .join(" ");
};

