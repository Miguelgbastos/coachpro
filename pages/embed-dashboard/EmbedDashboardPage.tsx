import { useState, useEffect } from "react";
import { Dashboard } from "@/components/dashboard/Dashboard";
import { LoadingScreen } from "@/components/loading";
import type { ChatSession } from "@/types";
import type { ConnectionInstance } from "@/components/sidebar/types";
import { supabase } from "@/src/lib/supabase";

interface EmbedDashboardPageProps {
  token: string;
}

export const EmbedDashboardPage: React.FC<EmbedDashboardPageProps> = ({ token }) => {
  const [userId, setUserId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [connections, setConnections] = useState<ConnectionInstance[]>([]);
  const [hasKommoWebhook, setHasKommoWebhook] = useState(false);

  useEffect(() => {
    const validateToken = async () => {
      try {
        setLoading(true);
        const apiBase =
          (import.meta.env.VITE_API_URL as string | undefined)?.trim() ||
          (window.location.hostname.includes("coachpro.ia.br")
            ? window.location.origin
            : "https://app.coachpro.ia.br");
        const { data: authData } = supabase
          ? await supabase.auth.getSession()
          : { data: { session: null } };
        const coachproEmail = authData.session?.user?.email || "";
        const coachproUserId = authData.session?.user?.id || "";
        const query = new URLSearchParams();
        if (coachproEmail) query.set("coachpro_email", coachproEmail);
        if (coachproUserId) query.set("coachpro_user_id", coachproUserId);
        const qs = query.toString();
        const endpoint =
          `${apiBase}/api/embed/dashboard/${token}` + (qs ? `?${qs}` : "");
        const res = await fetch(endpoint);
        
        if (!res.ok) {
          if (res.status === 404) {
            setError("Link expirado ou inválido");
          } else {
            setError("Erro ao validar link");
          }
          return;
        }

        const data = await res.json();
        if (data.valid && data.userId) {
          setUserId(data.userId);
          setSessions(Array.isArray(data.sessions) ? data.sessions : []);
          setConnections(Array.isArray(data.connections) ? data.connections : []);
          setHasKommoWebhook(Boolean(data.hasKommoWebhook));
        } else {
          setError("Link inválido");
        }
      } catch (err: any) {
        console.error("[EmbedDashboardPage] Erro:", err);
        setError("Erro ao carregar dashboard");
      } finally {
        setLoading(false);
      }
    };

    validateToken();
  }, [token]);

  if (loading) {
    return <LoadingScreen />;
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <div className="bg-white rounded-lg p-8 shadow-lg max-w-md text-center">
          <svg
            className="w-12 h-12 mx-auto text-red-500 mb-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLineCap="round"
              strokeLineJoin="round"
              strokeWidth={2}
              d="M12 8v4m0 4v.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          <h1 className="text-2xl font-bold text-slate-900 mb-2">Oops!</h1>
          <p className="text-slate-600">{error}</p>
          <button
            onClick={() => window.location.href = "/"}
            className="mt-6 px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition"
          >
            Voltar para Home
          </button>
        </div>
      </div>
    );
  }

  if (!userId) {
    return <LoadingScreen />;
  }

  return (
    <div className="bg-slate-50 min-h-screen">
      <div className="p-4 bg-white border-b border-slate-200 shadow-sm">
        <div className="max-w-7xl mx-auto">
          <p className="text-sm text-slate-600">
            Você está visualizando o dashboard compartilhado de um usuário CoachPro
          </p>
        </div>
      </div>
      <Dashboard
        userId={userId}
        userName="Usuário"
        sessions={sessions}
        connections={connections}
        hasKommoWebhook={hasKommoWebhook}
        onRenameConnection={() => {}}
      />
    </div>
  );
};
