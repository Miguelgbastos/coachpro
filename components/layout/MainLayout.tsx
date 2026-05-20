import React, { useState } from 'react';
import { Sidebar } from '../sidebar/Sidebar';
import { MainLayoutProps } from './types';

const SIDEBAR_WIDTH_PX = 430;

export const MainLayout: React.FC<MainLayoutProps> = ({
  children,
  userId,
  sessions,
  activeSessionId,
  onSelectSession,
  userName,
  onLogout,
  onUpdateSessionPrompt,
  onAddConnection,
  connections,
  onDisconnectInstance,
  currentView,
  onViewChange,
  instanceCriteria,
  onUpdateInstanceCriteria,
  settingsSubView,
  historyLoading,
  onOpenCredits,
  onBackFromCredits,
  onProfilePictureError,
}) => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  const viewLabel =
    currentView === "chats"
      ? "Chats"
      : currentView === "dashboard"
        ? "Dashboard"
        : currentView === "kanban"
          ? "Kanban"
          : "Ajustes";

  return (
    <div className="h-screen flex flex-col bg-slate-100 overflow-hidden">
      {/* Barra superior única */}
      <div className="px-4 py-3 bg-slate-900 text-white border-b border-slate-800 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            onClick={() => setIsSidebarOpen((prev) => !prev)}
            className="p-2 rounded-lg text-slate-200 hover:text-white hover:bg-slate-800"
            aria-label={isSidebarOpen ? "Fechar menu lateral" : "Abrir menu lateral"}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <h2 className="font-black tracking-tight truncate">Coach Pro AI</h2>
        </div>
        <div className="min-w-0 text-right">
          <p className="text-xs sm:text-sm text-emerald-300 font-semibold">{viewLabel}</p>
          <p className="text-[11px] text-slate-200 truncate">{userName}</p>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex overflow-hidden">
        {isSidebarOpen && (
          <aside
            className="h-full flex-shrink-0 border-r border-slate-200 bg-white"
            style={{ width: `${SIDEBAR_WIDTH_PX}px`, maxWidth: '90vw' }}
          >
            <Sidebar
              userId={userId}
              sessions={sessions}
              activeSessionId={activeSessionId}
              onSelectSession={onSelectSession}
              userName={userName}
              onLogout={onLogout}
              onUpdateSessionPrompt={onUpdateSessionPrompt}
              onAddConnection={onAddConnection}
              isOpen={isSidebarOpen}
              setIsOpen={setIsSidebarOpen}
              connections={connections}
              onDisconnectInstance={onDisconnectInstance}
              currentView={currentView}
              onViewChange={onViewChange}
              instanceCriteria={instanceCriteria}
              onUpdateInstanceCriteria={onUpdateInstanceCriteria}
              settingsSubView={settingsSubView}
              historyLoading={historyLoading}
              onOpenCredits={onOpenCredits}
              onBackFromCredits={onBackFromCredits}
              onProfilePictureError={onProfilePictureError}
            />
          </aside>
        )}

        {/* Conteúdo principal */}
        <main className="flex-1 flex flex-col overflow-hidden min-w-0">
          <div className="flex-1 min-h-0 overflow-hidden">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};
