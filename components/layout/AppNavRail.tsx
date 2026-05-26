import React from "react";
import { formatDisplayName } from "@/src/utils/name-format";

type AppView = "chats" | "dashboard" | "settings" | "kanban";

type AppNavRailProps = {
  currentView: AppView;
  onViewChange: (view: AppView) => void;
  userName: string;
  onLogout: () => void;
  showChats?: boolean;
  showDashboard?: boolean;
  showKanban?: boolean;
  showSettings?: boolean;
};

const navItemClass = (active: boolean): string =>
  active
    ? "bg-emerald-500/15 text-emerald-400 border-l-2 border-emerald-400"
    : "text-slate-400 hover:text-slate-200 hover:bg-white/5 border-l-2 border-transparent";

export const AppNavRail: React.FC<AppNavRailProps> = ({
  currentView,
  onViewChange,
  userName,
  onLogout,
  showChats = true,
  showDashboard = true,
  showKanban = true,
  showSettings = true,
}) => {
  const displayName = formatDisplayName(userName) || "Usuário";
  const initial = displayName.charAt(0).toUpperCase();

  return (
    <aside
      className="h-full w-[72px] flex-shrink-0 flex flex-col items-center py-4 gap-2 bg-[#0a0d12] border-r border-slate-800/80"
      aria-label="Navegação principal"
    >
      <div
        className="w-10 h-10 rounded-full bg-emerald-500 flex items-center justify-center text-sm font-black text-[#0a0d12] shadow-lg shadow-emerald-500/30 mb-2"
        title="Coach Pro"
      >
        C
      </div>

      <nav className="flex-1 flex flex-col items-stretch w-full gap-1 px-1">
        {showChats && (
        <button
          type="button"
          onClick={() => onViewChange("chats")}
          className={`flex flex-col items-center gap-1 py-3 px-1 rounded-lg text-[9px] font-bold uppercase tracking-wide transition-colors ${navItemClass(currentView === "chats")}`}
          aria-label="Leads"
          aria-current={currentView === "chats" ? "page" : undefined}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
          Leads
        </button>
        )}
        {showDashboard && (
        <button
          type="button"
          onClick={() => onViewChange("dashboard")}
          className={`flex flex-col items-center gap-1 py-3 px-1 rounded-lg text-[9px] font-bold uppercase tracking-wide transition-colors ${navItemClass(currentView === "dashboard")}`}
          aria-label="Métricas"
          aria-current={currentView === "dashboard" ? "page" : undefined}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
          </svg>
          Métricas
        </button>
        )}
        {showKanban && (
        <button
          type="button"
          onClick={() => onViewChange("kanban")}
          className={`flex flex-col items-center gap-1 py-3 px-1 rounded-lg text-[9px] font-bold uppercase tracking-wide transition-colors ${navItemClass(currentView === "kanban")}`}
          aria-label="Kanban"
          aria-current={currentView === "kanban" ? "page" : undefined}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 17V7m0 10a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h2a2 2 0 012 2m0 10a2 2 0 002 2h2a2 2 0 002-2M9 7a2 2 0 012-2h2a2 2 0 012 2m0 10V7m0 10a2 2 0 002 2h2a2 2 0 002-2V7a2 2 0 00-2-2h-2a2 2 0 00-2 2" />
          </svg>
          Kanban
        </button>
        )}
        {showSettings && (
        <button
          type="button"
          onClick={() => onViewChange("settings")}
          className={`flex flex-col items-center gap-1 py-3 px-1 rounded-lg text-[9px] font-bold uppercase tracking-wide transition-colors ${navItemClass(currentView === "settings")}`}
          aria-label="Ajustes"
          aria-current={currentView === "settings" ? "page" : undefined}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
          </svg>
          Ajustes
        </button>
        )}
      </nav>

      <button
        type="button"
        onClick={onLogout}
        className="w-9 h-9 rounded-full bg-slate-700 text-emerald-300 text-xs font-bold flex items-center justify-center hover:bg-slate-600 transition-colors"
        title={`${displayName} — Sair`}
        aria-label="Sair da conta"
      >
        {initial}
      </button>
    </aside>
  );
};
