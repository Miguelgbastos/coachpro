import React, { useEffect, useMemo, useState } from "react";
import type { ChatSession } from "@/types";
import { getDisplayContactName } from "@/src/utils/contact-display";
import { formatDisplayName } from "@/src/utils/name-format";
import {
  extractKommoLeadId,
  kommoLeadAvatarLabel,
  sessionMatchesLeadSearch,
} from "@/src/utils/kommo-lead-id";
import { searchConversations } from "@/src/services/dashboard-api";

type LeadListPanelProps = {
  sessions: ChatSession[];
  activeSessionId: string | null;
  onSelectSession: (id: string) => void;
  userName: string;
  historyLoading?: boolean;
  onProfilePictureError?: (sessionId: string) => void;
  totalSessionCount?: number;
};

const MAX_DISPLAYED = 100;

export const LeadListPanel: React.FC<LeadListPanelProps> = ({
  sessions,
  activeSessionId,
  onSelectSession,
  userName,
  historyLoading = false,
  totalSessionCount,
}) => {
  const [searchFilter, setSearchFilter] = useState("");
  const [remoteResults, setRemoteResults] = useState<ChatSession[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const displayUserName = formatDisplayName(userName) || "Usuário";

  useEffect(() => {
    const term = searchFilter.trim();
    if (term.length < 2) {
      setRemoteResults([]);
      setSearchLoading(false);
      return;
    }
    let cancelled = false;
    setSearchLoading(true);
    const timer = window.setTimeout(() => {
      void searchConversations(term).then((rows) => {
        if (cancelled) return;
        setRemoteResults(rows);
        setSearchLoading(false);
      });
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchFilter]);

  const { filteredSessions, totalSessions } = useMemo(() => {
    const validSessions = sessions.filter((session) => {
      if (session.contactJid?.includes("status@")) return false;
      if (session.id?.includes("status@")) return false;
      if (session.contactJid?.includes("@broadcast")) return false;
      if (session.id?.includes("@broadcast")) return false;
      if (session.contactJid?.includes("@g.us")) return false;
      if (session.id?.includes("@g.us")) return false;
      if (!session.contactJid || !session.id) return false;
      return true;
    });

    const uniqueSessions = validSessions.filter(
      (s, idx, arr) => arr.findIndex((sess) => sess.id === s.id) === idx,
    );

    const sorted = uniqueSessions.sort(
      (a, b) => (b.lastMessageTimestamp || 0) - (a.lastMessageTimestamp || 0),
    );

    const totalSessions = totalSessionCount ?? sorted.length;
    const term = searchFilter.trim();

    if (!term) {
      return { filteredSessions: sorted.slice(0, MAX_DISPLAYED), totalSessions };
    }

    if (term.length >= 2 && remoteResults.length > 0) {
      const seen = new Set<string>();
      const merged: ChatSession[] = [];
      for (const s of [...remoteResults, ...sorted]) {
        if (seen.has(s.id)) continue;
        if (!sessionMatchesLeadSearch(s, term)) continue;
        seen.add(s.id);
        merged.push(s);
      }
      return { filteredSessions: merged.slice(0, 50), totalSessions };
    }

    const filtered = sorted
      .filter((s) => sessionMatchesLeadSearch(s, term))
      .slice(0, 50);
    return { filteredSessions: filtered, totalSessions };
  }, [sessions, searchFilter, remoteResults, totalSessionCount]);

  return (
    <aside
      className="h-full w-[300px] flex-shrink-0 flex flex-col bg-[#11161d] border-r border-slate-800/80"
      aria-label="Lista de leads"
    >
      <div className="p-4 border-b border-slate-800/80">
        <div className="flex items-center gap-3 mb-3">
          <div className="w-9 h-9 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 font-bold text-sm">
            {displayUserName.charAt(0)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-slate-100 truncate">{displayUserName}</p>
            <p className="text-[10px] text-slate-500 uppercase tracking-wide">Gestor de Vendas</p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">
            Leads
          </span>
          <span className="text-[10px] text-slate-500">{totalSessions}</span>
        </div>
      </div>

      <div className="px-3 py-2 border-b border-slate-800/60">
        <div className="relative">
          <input
            type="search"
            value={searchFilter}
            onChange={(e) => setSearchFilter(e.target.value)}
            placeholder="Buscar lead ou código..."
            className="w-full pl-9 pr-3 py-2.5 bg-[#0a0d12] border border-slate-700/80 rounded-xl text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-500/50"
            aria-label="Buscar lead ou código"
          />
          <svg
            className="w-4 h-4 absolute left-3 top-3 text-slate-500"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
            aria-hidden
          >
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto min-h-0">
        {filteredSessions.length === 0 ? (
          <div className="p-6 text-center text-slate-500 text-sm">
            {(historyLoading && !searchFilter.trim()) ||
            (searchLoading && searchFilter.trim().length >= 2) ? (
              <span className="flex items-center justify-center gap-2">
                <span className="w-4 h-4 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
                Carregando…
              </span>
            ) : (
              "Nenhum lead encontrado"
            )}
          </div>
        ) : (
          filteredSessions.map((session) => {
            const isActive = activeSessionId === session.id;
            const score = session.analysisHistory[0]?.result?.score;
            const heatmapScore = session.heatmapHistory?.[0]?.analysis?.nota_final;

            return (
              <button
                key={session.id}
                type="button"
                onClick={() => onSelectSession(session.id)}
                className={`w-full text-left px-3 py-3 border-b border-slate-800/50 transition-colors ${
                  isActive
                    ? "bg-emerald-500/10 border-l-2 border-l-emerald-400"
                    : "hover:bg-white/5 border-l-2 border-l-transparent"
                }`}
              >
                <div className="flex gap-3">
                  <div
                    className={`w-10 h-10 rounded-full flex-shrink-0 flex items-center justify-center text-xs font-bold ${
                      isActive ? "bg-emerald-500 text-[#0a0d12]" : "bg-slate-700 text-slate-300"
                    }`}
                  >
                    {kommoLeadAvatarLabel(session)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex justify-between gap-1 mb-0.5">
                      <span className="text-sm font-semibold text-slate-100 truncate">
                        {getDisplayContactName(session.contactName)}
                      </span>
                      <span className="text-[10px] text-slate-500 shrink-0">{session.timestamp}</span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate leading-snug">
                      {extractKommoLeadId(session)
                        ? `Lead #${extractKommoLeadId(session)} · ${session.lastMessage || "Sem prévia"}`
                        : session.lastMessage || "Sem prévia"}
                    </p>
                    {(score != null || heatmapScore != null) && (
                      <div className="flex flex-wrap gap-1.5 mt-1.5">
                        {score != null && (
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-800 text-emerald-400">
                            Análise: {score}%
                          </span>
                        )}
                        {heatmapScore != null && (
                          <span className="text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-800 text-amber-400">
                            Métrica: {Math.round(heatmapScore * 10)}%
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
};
