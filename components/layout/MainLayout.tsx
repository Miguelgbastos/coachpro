import React from "react";
import { AppNavRail } from "./AppNavRail";
import { LeadListPanel } from "./LeadListPanel";
import { MainLayoutProps } from "./types";

export const MainLayout: React.FC<MainLayoutProps> = ({
  children,
  sessions,
  activeSessionId,
  onSelectSession,
  userName,
  onLogout,
  currentView,
  onViewChange,
  historyLoading,
  onProfilePictureError,
  totalSessionCount,
  showChats = true,
  showDashboard = true,
  showKanban = true,
  showSettings = true,
}) => {
  const showLeadList = currentView === "chats";

  return (
    <div className="h-screen flex overflow-hidden bg-[#0a0d12] text-slate-200">
      <AppNavRail
        currentView={currentView}
        onViewChange={onViewChange}
        userName={userName}
        onLogout={onLogout}
        showChats={showChats}
        showDashboard={showDashboard}
        showKanban={showKanban}
        showSettings={showSettings}
      />

      {showLeadList && (
        <LeadListPanel
          sessions={sessions}
          activeSessionId={activeSessionId}
          onSelectSession={(id) => onSelectSession(id)}
          userName={userName}
          historyLoading={historyLoading}
          onProfilePictureError={onProfilePictureError}
          totalSessionCount={totalSessionCount}
        />
      )}

      <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
        {children}
      </main>
    </div>
  );
};
