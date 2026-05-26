/**
 * Formatação de notas do Kommo exibidas como "mensagens" no chat (sem conteúdo de conversa).
 */

export const decodeHtmlEntities = (raw: string): string => {
  const s = String(raw || "");
  if (typeof document !== "undefined") {
    const ta = document.createElement("textarea");
    ta.innerHTML = s;
    return ta.value;
  }
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#0*34;/g, '"')
    .replace(/&#x0*22;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
};

/** Rótulos comuns nas notas geradas pelo Coach Pro / widget — inserir quebra quando vierem colados. */
const NOTE_SECTION_MARKERS: string[] = [
  "Coach Pro - Analise automatica",
  "Coach Pro - Analise via Widget Kommo",
  "Coach Pro - Venda concluida",
  "Contato:",
  "Sessao:",
  "Gerado em:",
  "Usuario:",
  "--- Analise classica ---",
  "--- Heatmap ---",
  "Resumo da analise classica:",
  "Resumo da analise heatmap:",
  "Nota geral:",
  "Pontos fortes:",
  "Melhorias:",
  "Orientacao do coach:",
  "Orientação do coach:",
  "Motivo técnico:",
  "Motivo tecnico:",
  "Nota final:",
  "Status:",
  "Perfil DISC:",
  "BANT:",
  "Dor real:",
  "Erros de conversao:",
  "Erros de conversão:",
  "Proxima acao:",
  "Próxima acao:",
  "Próxima ação:",
  "Marcado em:",
  "- Budget:",
  "- Authority:",
  "- Need:",
  "- Timeline:",
];

export const normalizeKommoNoteText = (raw: string): string => {
  let t = decodeHtmlEntities(raw).replace(/\r\n/g, "\n");

  for (const marker of NOTE_SECTION_MARKERS) {
    const esc = marker.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    t = t.replace(new RegExp(`([^\\n])(${esc})`, "gi"), "$1\n\n$2");
  }

  t = t.replace(/\n{3,}/g, "\n\n").trim();
  return t;
};

export const tryPrettyJsonLine = (line: string): string => {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return line;
  try {
    const parsed = JSON.parse(trimmed);
    return JSON.stringify(parsed, null, 2);
  } catch {
    return line;
  }
};

export type KommoNoteLinePart = {
  key: string;
  label: string;
  value: string;
};

/**
 * Divide o texto em blocos por linha; linhas `Rótulo: valor` viram partes com label em destaque.
 */
export const parseKommoNoteDisplayParts = (normalizedText: string): KommoNoteLinePart[] => {
  const lines = normalizedText.split("\n");
  const parts: KommoNoteLinePart[] = [];
  let i = 0;

  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (line.trim() === "") {
      parts.push({ key: `blank-${i++}`, label: "", value: "" });
      continue;
    }

    const colonIdx = line.indexOf(":");
    if (colonIdx > 0 && colonIdx < 80) {
      const maybeLabel = line.slice(0, colonIdx).trim();
      const rest = line.slice(colonIdx + 1).trim();
      const labelHasSpaceOrShort =
        maybeLabel.length <= 72 &&
        !maybeLabel.includes("\n") &&
        /^[A-Za-zÀ-ÿ0-9\s\-_/{}&]+$/u.test(maybeLabel);
      if (labelHasSpaceOrShort && maybeLabel.length >= 2) {
        if (!rest.length) {
          parts.push({
            key: `header-${i++}`,
            label: "",
            value: maybeLabel,
          });
          continue;
        }
        const value = tryPrettyJsonLine(rest);
        parts.push({
          key: `line-${i++}`,
          label: maybeLabel,
          value,
        });
        continue;
      }
    }

    parts.push({
      key: `line-${i++}`,
      label: "",
      value: tryPrettyJsonLine(line),
    });
  }

  return parts;
};

export const isKommoNoteMessageId = (messageId: string): boolean =>
  String(messageId || "").startsWith("kommo-note-");
