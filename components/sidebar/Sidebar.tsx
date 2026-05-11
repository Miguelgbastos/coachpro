import React, { useState, useMemo } from "react";
import { ChatSession } from "@/types";
import { SidebarProps, ConnectionInstance } from "./types";
import { getDisplayContactName } from "@/src/utils/contact-display";
import { formatDisplayName } from "@/src/utils/name-format";

export const Sidebar: React.FC<SidebarProps> = ({
  userId,
  sessions,
  activeSessionId,
  onSelectSession,
  onLogout,
  onUpdateSessionPrompt,
  onAddConnection,
  userName,
  isOpen,
  setIsOpen,
  connections,
  onDisconnectInstance,
  currentView,
  onViewChange,
  instanceCriteria,
  onUpdateInstanceCriteria,
  settingsSubView = "main",
  onOpenCredits,
  onBackFromCredits,
  onProfilePictureError,
  historyLoading = false,
}) => {
  const view = currentView;
  const [searchFilter, setSearchFilter] = useState("");
  const displayUserName = formatDisplayName(userName) || "Usuário";

  // Exibir todas as conversas sincronizadas (sem corte artificial no Kommo).
  const MAX_DISPLAYED_CONVERSATIONS = Number.MAX_SAFE_INTEGER;

  // Filtra sessões baseado no termo de busca
  const { filteredSessions, totalSessions, hasMoreSessions } = useMemo(() => {
    // Filtrar sessões inválidas (status, grupos, etc) e remover duplicatas
    const validSessions = sessions.filter((session) => {
      // Remover sessões de status (pode vir em diferentes formatos)
      if (session.contactJid?.includes("status@")) return false;
      if (session.id?.includes("status@")) return false;
      if (session.contactJid?.includes("@broadcast")) return false;
      if (session.id?.includes("@broadcast")) return false;
      // FILTRO: Remover conversas de grupo
      if (session.contactJid?.includes("@g.us")) return false;
      if (session.id?.includes("@g.us")) return false;
      if (!session.contactJid || !session.id) return false;
      return true;
    });

    // Remover duplicatas por ID
    const uniqueSessions = validSessions.filter(
      (s, idx, arr) => arr.findIndex((sess) => sess.id === s.id) === idx,
    );

    // Ordenar por última mensagem (mais recente primeiro)
    const sortedSessions = uniqueSessions.sort((a, b) => {
      const aTime = a.lastMessageTimestamp || 0;
      const bTime = b.lastMessageTimestamp || 0;
      return bTime - aTime; // Ordem decrescente (mais recente primeiro)
    });

    const totalSessions = sortedSessions.length;
    const hasMoreSessions = totalSessions > MAX_DISPLAYED_CONVERSATIONS;

    // Limitar número de conversas exibidas (melhora performance)
    const limitedSessions = sortedSessions.slice(
      0,
      MAX_DISPLAYED_CONVERSATIONS,
    );

    if (!searchFilter.trim()) {
      return {
        filteredSessions: limitedSessions,
        totalSessions,
        hasMoreSessions,
      };
    }

    const term = searchFilter.trim().toLowerCase();
    const termDigitsOnly = /^\d+$/.test(term);

    const filtered = limitedSessions.filter((session) => {
      if (session.contactName.toLowerCase().includes(term)) return true;
      if (getDisplayContactName(session.contactName).toLowerCase().includes(term))
        return true;
      if (session.lastMessage.toLowerCase().includes(term)) return true;
      if (session.messages.some((m) => m.text.toLowerCase().includes(term))) return true;
      if (session.id.toLowerCase().includes(term)) return true;
      if (session.contactJid?.toLowerCase().includes(term)) return true;
      const jid = session.contactJid;
      if (jid && /^kommo:\d+$/i.test(jid)) {
        const leadDigits = jid.replace(/^kommo:/i, "");
        if (termDigitsOnly && leadDigits.includes(term)) return true;
      }
      return false;
    });

    return {
      filteredSessions: filtered,
      totalSessions,
      hasMoreSessions,
    };
  }, [sessions, searchFilter]);


  const getStatusColor = (status: ConnectionInstance["status"]) => {
    switch (status) {
      case "active":
        return "bg-emerald-500";
      case "connecting":
        return "bg-amber-500 animate-pulse";
      case "inactive":
        return "bg-slate-300";
    }
  };

  const getStatusText = (status: ConnectionInstance["status"]) => {
    switch (status) {
      case "active":
        return "ATIVO";
      case "connecting":
        return "CONECTANDO";
      case "inactive":
        return "INATIVO";
    }
  };

  return (
    <div
      className={`h-full w-full bg-white border-r relative ${isOpen ? "block" : "hidden"} lg:block`}
    >
      <div className="h-full flex flex-col">
        {/* Header com User Info */}
        <div className="p-4 border-b bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500 flex items-center justify-center font-bold text-white shadow-lg shadow-emerald-900/20">
              {displayUserName.charAt(0)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-sm truncate">{displayUserName}</p>
              <p className="text-[10px] text-emerald-400 font-bold uppercase tracking-wider">
                Dashboard Admin
              </p>
            </div>
          </div>
          <button
            onClick={() => setIsOpen(false)}
            className="lg:hidden text-slate-400 hover:text-white"
          >
            <svg
              className="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        {/* Tab Switcher — em lg+ usa grelha para caber sem scroll horizontal */}
        <nav
          className="flex border-b text-[11px] font-bold shrink-0 overflow-x-auto overflow-y-hidden lg:grid lg:grid-cols-4 lg:w-full lg:overflow-visible lg:text-xs [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
          aria-label="Navegação principal"
        >
          <button
            type="button"
            onClick={() => onViewChange("chats")}
            className={`flex-shrink-0 min-w-[4.5rem] py-3 px-1.5 transition-all flex items-center justify-center gap-1 whitespace-nowrap lg:min-w-0 lg:w-full lg:px-2 lg:py-3.5 ${view === "chats" ? "text-emerald-600 border-b-2 border-emerald-500 bg-emerald-50/30" : "text-slate-400 hover:bg-slate-50"}`}
          >
            <svg
              className="w-4 h-4 flex-shrink-0"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z"
              />
            </svg>
            CHATS
          </button>
          <button
            type="button"
            onClick={() => onViewChange("dashboard")}
            className={`flex-shrink-0 min-w-[4.5rem] py-3 px-1.5 transition-all flex items-center justify-center gap-1 whitespace-nowrap lg:min-w-0 lg:w-full lg:px-2 lg:py-3.5 ${view === "dashboard" ? "text-emerald-600 border-b-2 border-emerald-500 bg-emerald-50/30" : "text-slate-400 hover:bg-slate-50"}`}
          >
            <svg
              className="w-4 h-4 flex-shrink-0"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
              />
            </svg>
            DASHBOARD
          </button>
          <button
            type="button"
            onClick={() => onViewChange("kanban")}
            className={`flex-shrink-0 min-w-[4.5rem] py-3 px-1.5 transition-all flex items-center justify-center gap-1 whitespace-nowrap lg:min-w-0 lg:w-full lg:px-2 lg:py-3.5 ${view === "kanban" ? "text-emerald-600 border-b-2 border-emerald-500 bg-emerald-50/30" : "text-slate-400 hover:bg-slate-50"}`}
          >
            <svg
              className="w-4 h-4 flex-shrink-0"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7m0 10a2 2 0 002 2h2a2 2 0 002-2V7a2 2 0 00-2-2h-2a2 2 0 00-2 2"
              />
            </svg>
            KANBAN
          </button>
          <button
            type="button"
            onClick={() => onViewChange("settings")}
            className={`flex-shrink-0 min-w-[4.5rem] py-3 px-1.5 transition-all flex items-center justify-center gap-1 whitespace-nowrap lg:min-w-0 lg:w-full lg:px-2 lg:py-3.5 ${view === "settings" ? "text-emerald-600 border-b-2 border-emerald-500 bg-emerald-50/30" : "text-slate-400 hover:bg-slate-50"}`}
          >
            <svg
              className="w-4 h-4 flex-shrink-0"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
              />
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
              />
            </svg>
            AJUSTES
          </button>
        </nav>

        <div className="flex-1 overflow-y-auto bg-slate-50/50">
          {view === "chats" || view === "dashboard" || view === "settings" || view === "kanban" ? (
            <div className="divide-y divide-slate-100">
              {view === "settings" && settingsSubView === "credits" && (
                <div className="p-4 border-b border-slate-100">
                  <button
                    type="button"
                    onClick={onBackFromCredits}
                    className="w-full py-3 px-4 bg-slate-100 text-slate-600 font-bold rounded-xl hover:bg-slate-200 transition-all flex items-center justify-center gap-2 text-xs"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
                    </svg>
                    Voltar aos Ajustes
                  </button>
                </div>
              )}
              <div className="p-4">
                <div className="relative">
                  <input
                    type="text"
                    value={searchFilter}
                    onChange={(e) => setSearchFilter(e.target.value)}
                    placeholder="Filtrar conversas..."
                    className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 transition-all"
                  />
                  <svg
                    className="w-4 h-4 absolute left-3 top-2.5 text-slate-400"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                    />
                  </svg>
                  {searchFilter && (
                    <button
                      onClick={() => setSearchFilter("")}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                    >
                      <svg
                        className="w-4 h-4"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M6 18L18 6M6 6l12 12"
                        />
                      </svg>
                    </button>
                  )}
                </div>
                {searchFilter && (
                  <p className="text-[10px] text-slate-400 mt-2 px-1">
                    {filteredSessions.length} de {totalSessions} conversas
                    {hasMoreSessions && (
                      <span
                        className="text-amber-500 ml-1"
                        title={`Mostrando apenas as ${MAX_DISPLAYED_CONVERSATIONS} conversas mais recentes`}
                      >
                        ⚠️
                      </span>
                    )}
                  </p>
                )}
              </div>

              {filteredSessions.length === 0 ? (
                <div className="p-8 text-center">
                  {historyLoading && !searchFilter.trim() ? (
                    <>
                      <div className="w-10 h-10 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-3" />
                      <p className="text-sm text-slate-500">Carregando histórico…</p>
                      <p className="text-xs text-slate-400 mt-1">Aguarde a sincronização das conversas</p>
                    </>
                  ) : (
                    <>
                      <svg
                        className="w-12 h-12 mx-auto text-slate-200 mb-3"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth="2"
                          d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                        />
                      </svg>
                      <p className="text-sm text-slate-400">Nenhuma conversa encontrada</p>
                      <p className="text-xs text-slate-300 mt-1">Tente outro termo de busca</p>
                    </>
                  )}
                </div>
              ) : (
                filteredSessions.map((session) => (
                  <button
                    key={session.id}
                    onClick={() => {
                      onSelectSession(session.id);
                      if (view === "dashboard") onViewChange("chats");
                      if (window.innerWidth < 1024) setIsOpen(false);
                    }}
                    className={`w-full p-4 flex items-center gap-3 transition-all hover:bg-white ${activeSessionId === session.id ? "bg-white border-r-4 border-emerald-500 shadow-sm" : ""}`}
                  >
                    <div
                      className={`relative w-12 h-12 rounded-full flex-shrink-0 shadow-sm overflow-hidden ${activeSessionId === session.id ? "bg-emerald-500" : "bg-slate-300"}`}
                    >
                      {session.profilePicture ? (
                        <img
                          src={session.profilePicture}
                          alt={getDisplayContactName(session.contactName)}
                          className="absolute inset-0 w-full h-full object-cover"
                          onError={(e) => {
                            // Se a imagem falhar, mostrar inicial e tentar refetch (ex.: URL expirada)
                            const target = e.target as HTMLImageElement;
                            target.style.display = "none";
                            const fallback =
                              target.parentElement?.querySelector(
                                ".avatar-fallback",
                              );
                            if (fallback) fallback.classList.remove("hidden");
                            onProfilePictureError?.(session.id);
                          }}
                        />
                      ) : null}
                      <span
                        className={`avatar-fallback absolute inset-0 flex items-center justify-center text-white font-bold text-lg ${session.profilePicture ? "hidden" : ""}`}
                      >
                        {getDisplayContactName(session.contactName).charAt(0)}
                      </span>
                      {session.analysisHistory.length > 0 && (
                        <div className="absolute -top-1 -right-1 w-5 h-5 bg-emerald-500 rounded-full flex items-center justify-center text-[10px] font-bold text-white border-2 border-white z-10">
                          {session.analysisHistory.length}
                        </div>
                      )}
                    </div>
                    <div className="flex-1 text-left overflow-hidden">
                      <div className="flex justify-between items-baseline mb-1">
                        <h4
                          className={`font-bold text-sm truncate ${activeSessionId === session.id ? "text-slate-900" : "text-slate-600"}`}
                        >
                          {getDisplayContactName(session.contactName)}
                        </h4>
                        <span className="text-[10px] text-slate-400 font-medium">
                          {session.timestamp}
                        </span>
                      </div>
                      <p className="text-xs text-slate-400 truncate leading-relaxed">
                        {session.lastMessage}
                      </p>
                      {session.analysisHistory.length > 0 && (
                        <div className="flex items-center gap-1 mt-1">
                          <span
                            className={`text-[10px] font-bold ${
                              session.analysisHistory[0].result.score >= 70
                                ? "text-emerald-500"
                                : session.analysisHistory[0].result.score >= 50
                                  ? "text-amber-500"
                                  : "text-red-500"
                            }`}
                          >
                            Score: {session.analysisHistory[0].result.score}%
                          </span>
                        </div>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          ) : null}
        </div>
      </div>

    </div>
  );
};
export type { ConnectionInstance };
