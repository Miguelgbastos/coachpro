import React, { useEffect, useState } from 'react';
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
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  const viewLabel =
    currentView === "chats"
      ? "Chats"
      : currentView === "dashboard"
        ? "Dashboard"
        : currentView === "kanban"
          ? "Kanban"
          : "Ajustes";

  return (
    <div className="h-screen flex bg-slate-100 overflow-hidden relative">
      {/* Backdrop da sidebar */}
      {isSidebarOpen && (
        <button
          type="button"
          aria-label="Fechar menu lateral"
          onClick={() => setIsSidebarOpen(false)}
          className="absolute inset-0 z-40 bg-slate-900/35"
        />
      )}

      {/* Sidebar em modo drawer (abre pelo menu hambúrguer) */}
      <div
        className={`absolute top-0 left-0 bottom-0 z-50 transition-transform duration-200 ease-out ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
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
      </div>
      
      {/* Conteúdo principal */}
      <main className="flex-1 flex flex-col overflow-hidden min-w-0">
        {/* Barra superior única */}
        <div className="px-4 py-3 bg-slate-900 text-white border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setIsSidebarOpen(true)}
              className="p-2 rounded-lg text-slate-200 hover:text-white hover:bg-slate-800"
              aria-label="Abrir menu lateral"
            >
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <h2 className="font-black tracking-tight truncate">Coach Pro AI</h2>
          </div>
          <span className="text-xs sm:text-sm text-emerald-300 font-semibold">{viewLabel}</span>
        </div>

        <div className="flex-1 min-h-0 overflow-hidden">
          {children}
        </div>
      </main>
    </div>
  );
};
