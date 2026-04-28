import React, { useEffect, useState } from 'react';
import { Sidebar } from '../sidebar/Sidebar';
import { SidebarResizer } from '../resizer/SidebarResizer';
import { MainLayoutProps } from './types';

/** Breakpoint Tailwind `lg` — desktop com sidebar redimensionável em % da viewport */
const DESKTOP_MIN_WIDTH_PX = 1024;

type SidebarResizeBounds = { minWidth: number; maxWidth: number };

const getSidebarResizeBounds = (): SidebarResizeBounds => {
  if (typeof window === 'undefined') {
    return { minWidth: 260, maxWidth: 960 };
  }
  const vw = window.innerWidth;
  const isDesktop = vw >= DESKTOP_MIN_WIDTH_PX;
  return {
    minWidth: 260,
    maxWidth: isDesktop ? Math.min(1400, Math.round(vw * 0.65)) : Math.min(vw, 440),
  };
};

/** Em desktop a sidebar inicia em ~40% da largura; mobile usa largura típica de drawer. */
const getDefaultSidebarWidthPx = (): number => {
  const { minWidth, maxWidth } = getSidebarResizeBounds();
  if (typeof window === 'undefined') {
    return Math.max(minWidth, Math.min(maxWidth, 560));
  }
  const vw = window.innerWidth;
  const isDesktop = vw >= DESKTOP_MIN_WIDTH_PX;
  const target = isDesktop ? Math.round(vw * 0.4) : Math.min(Math.round(vw * 0.92), maxWidth);
  return Math.max(minWidth, Math.min(maxWidth, target));
};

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
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => getDefaultSidebarWidthPx());
  const [resizeBounds, setResizeBounds] = useState<SidebarResizeBounds>(() =>
    getSidebarResizeBounds(),
  );

  useEffect(() => {
    const handleResize = () => {
      const next = getSidebarResizeBounds();
      setResizeBounds(next);
      setSidebarWidth((prev) => Math.max(next.minWidth, Math.min(next.maxWidth, prev)));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return (
    <div className="h-screen flex bg-slate-100 overflow-hidden relative">
      {/* Botão para abrir sidebar quando fechada */}
      {!isSidebarOpen && (
        <button 
          onClick={() => setIsSidebarOpen(true)}
          className="fixed top-4 left-4 z-40 p-3 bg-white shadow-xl border border-slate-100 rounded-2xl text-slate-600 hover:text-emerald-500 transition-all active:scale-95 animate-fade-in"
        >
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16m-7 6h7" />
          </svg>
        </button>
      )}

      {/* Sidebar */}
      <div 
        className="relative flex-shrink-0" 
        style={{ 
          width: isSidebarOpen ? `${sidebarWidth}px` : '0px', 
          transition: isSidebarOpen ? 'width 0.2s' : 'none',
          overflow: 'hidden'
        }}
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
        {isSidebarOpen && (
          <SidebarResizer
            onResize={setSidebarWidth}
            currentWidth={sidebarWidth}
            minWidth={resizeBounds.minWidth}
            maxWidth={resizeBounds.maxWidth}
          />
        )}
      </div>
      
      {/* Conteúdo principal */}
      <main className="flex-1 flex flex-col overflow-hidden">
        {/* Mobile Navbar */}
        <div className="p-4 bg-white border-b flex items-center gap-4 lg:hidden">
          <button onClick={() => setIsSidebarOpen(true)} className="p-2 text-slate-500">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
          </button>
          <h2 className="font-black text-slate-800 tracking-tight">Coach Pro AI</h2>
        </div>
        
        {children}
      </main>
    </div>
  );
};
