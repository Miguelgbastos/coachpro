import React, { useEffect, useState } from "react";
import { supabase, isSupabaseConfigured } from "../../src/lib/supabase";

const BRIDGE_MSG_TYPE = "COACHPRO_KOMMO_WIDGET_AUTH";

/**
 * Página aberta em popup a partir do widget Kommo.
 * Após login na Coach Pro, envia tokens ao opener via postMessage (fluxo tipo OAuth).
 */
export const KommoWidgetBridgePage: React.FC = () => {
  const [status, setStatus] = useState("A preparar…");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const parentOrigin = params.get("origin") || "*";

    const run = async () => {
      if (!isSupabaseConfigured || !supabase) {
        setStatus("Supabase não está configurado neste ambiente.");
        return;
      }

      const { data: { session } } = await supabase.auth.getSession();

      if (!session) {
        const bridgePath =
          "/kommo-widget-bridge" +
          (window.location.search ? window.location.search : "");
        setStatus("Redirecionando para o login…");
        window.location.replace(
          `/login?redirect=${encodeURIComponent(bridgePath)}`,
        );
        return;
      }

      const payload = {
        access_token: session.access_token,
        refresh_token: session.refresh_token ?? "",
        expires_at: session.expires_at ?? null,
        user_id: session.user.id,
        user_email: session.user.email ?? "",
      };

      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(
          { type: BRIDGE_MSG_TYPE, payload },
          parentOrigin,
        );
        setStatus("Ligação concluída. Esta janela vai fechar.");
        window.setTimeout(() => {
          try {
            window.close();
          } catch {
            setStatus("Pode fechar esta janela manualmente.");
          }
        }, 600);
        return;
      }

      setStatus(
        "Sessão ativa, mas não foi aberta como popup a partir do Kommo. Pode fechar esta página.",
      );
    };

    void run();
  }, []);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-slate-900 text-slate-100 p-6">
      <div className="max-w-md w-full rounded-2xl border border-slate-700 bg-slate-800/80 p-8 text-center shadow-xl">
        <h1 className="text-lg font-bold text-white mb-2">Coach Pro × Kommo</h1>
        <p className="text-sm text-slate-300 leading-relaxed">{status}</p>
      </div>
    </div>
  );
};
