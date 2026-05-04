/**
 * Erros de rede do fetch (Node/undici) — mensagens genéricas como "fetch failed"
 * escondem a causa (ENOTFOUND, certificado, IPv6, etc.).
 */
export const describeNodeFetchError = (err: unknown): string => {
  if (!(err instanceof Error)) return String(err);
  const parts: string[] = [];
  if (err.name && err.name !== "Error") parts.push(err.name);
  parts.push(err.message);

  let depth = 0;
  let c: unknown = err.cause;
  while (c && depth < 6) {
    if (c instanceof Error) {
      const ne = c as NodeJS.ErrnoException;
      if (ne.code) parts.push(`code=${ne.code}`);
      parts.push(ne.message);
      c = ne.cause;
    } else if (typeof c === "object" && c !== null && "code" in c) {
      parts.push(`code=${String((c as { code: unknown }).code)}`);
      break;
    } else {
      parts.push(String(c));
      break;
    }
    depth += 1;
  }

  return parts.filter(Boolean).join(" | ");
};
