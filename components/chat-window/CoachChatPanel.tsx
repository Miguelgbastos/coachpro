import React, { RefObject } from "react";

export type CoachChatMessage = {
  id: string;
  role: "user" | "assistant";
  text: string;
};

type CoachChatPanelProps = {
  messages: CoachChatMessage[];
  input: string;
  onInputChange: (value: string) => void;
  onSend: () => void;
  isSending: boolean;
  isLoadingHistory: boolean;
  endRef: RefObject<HTMLDivElement | null>;
  suggestionPrompts?: string[];
};

export const CoachChatPanel: React.FC<CoachChatPanelProps> = ({
  messages,
  input,
  onInputChange,
  onSend,
  isSending,
  isLoadingHistory,
  endRef,
  suggestionPrompts = [
    "Como contornar preço?",
    "Mensagem de Follow-up",
    "Validar autoridade",
  ],
}) => {
  const handleSuggestionClick = (text: string) => {
    onInputChange(text);
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#161b22] rounded-xl border border-slate-800/80 overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
            3. Chat com o Coach
          </p>
          <p className="text-xs text-slate-400 truncate">
            Pergunte sobre objeções, follow-up ou e-mails
          </p>
        </div>
        <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shrink-0">
          Live
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-3 min-h-0">
        {messages.length === 0 && !isLoadingHistory && (
          <p className="text-xs text-slate-500 leading-relaxed">
            Faça uma pergunta sobre este lead. A IA usa notas do CRM, conversa em tela e análises
            já executadas.
          </p>
        )}
        {isLoadingHistory && messages.length === 0 && (
          <p className="text-xs text-slate-500 flex items-center gap-2">
            <span className="inline-block w-3 h-3 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            Carregando…
          </p>
        )}
        {messages.map((m) => (
          <div
            key={m.id}
            className={`rounded-lg px-3 py-2 text-xs ${
              m.role === "user"
                ? "bg-emerald-500/10 text-slate-200 ml-2 border border-emerald-500/20"
                : "bg-[#0f1419] text-slate-300 mr-2 border border-slate-700/60"
            }`}
          >
            <p className="text-[9px] font-bold uppercase tracking-wide text-slate-500 mb-1">
              {m.role === "user" ? "Você" : "Coach"}
            </p>
            <div className="space-y-1 whitespace-pre-wrap break-words">{m.text}</div>
          </div>
        ))}
        {isSending && (
          <p className="text-xs text-slate-500 flex items-center gap-2">
            <span className="inline-block w-3 h-3 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
            Pensando…
          </p>
        )}
        <div ref={endRef} />
      </div>

      <div className="p-3 border-t border-slate-800/80 shrink-0 space-y-2 bg-[#11161d]">
        <div className="flex flex-wrap gap-1.5">
          {suggestionPrompts.map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => handleSuggestionClick(label)}
              className="text-[10px] px-2 py-1 rounded-lg bg-slate-800 text-slate-400 hover:text-emerald-400 hover:bg-slate-700 transition-colors"
            >
              {label}
            </button>
          ))}
        </div>
        <label htmlFor="coach-chat-input-panel" className="sr-only">
          Pergunta ao Coach
        </label>
        <textarea
          id="coach-chat-input-panel"
          value={input}
          onChange={(e) => onInputChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              onSend();
            }
          }}
          placeholder="Pergunte qualquer coisa ao Coach..."
          rows={2}
          disabled={isSending}
          className="w-full rounded-lg border border-slate-700/80 bg-[#0a0d12] px-3 py-2 text-xs text-slate-200 placeholder:text-slate-600 resize-none focus:outline-none focus:ring-1 focus:ring-emerald-500/50 disabled:opacity-50"
        />
        <button
          type="button"
          onClick={onSend}
          disabled={isSending || !input.trim()}
          className="w-full py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#0a0d12] text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          Enviar
        </button>
      </div>
    </div>
  );
};
