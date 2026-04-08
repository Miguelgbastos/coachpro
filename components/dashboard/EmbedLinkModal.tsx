import { useState, useEffect } from "react";
import {
  generateDashboardEmbedLink,
  getDashboardEmbedLink,
  revokeDashboardEmbedLink,
} from "@/src/services/dashboard-api";

interface EmbedLinkModalProps {
  isOpen: boolean;
  onClose: () => void;
  userName: string;
}

export const EmbedLinkModal: React.FC<EmbedLinkModalProps> = ({
  isOpen,
  onClose,
  userName,
}) => {
  const [embedLink, setEmbedLink] = useState<string | null>(null);
  const [iframeCode, setIframeCode] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isOpen) {
      loadEmbedLink();
    }
  }, [isOpen]);

  const loadEmbedLink = async () => {
    try {
      setLoading(true);
      setError(null);
      const link = await getDashboardEmbedLink();
      if (link?.embed_token) {
        const baseUrl = import.meta.env.VITE_API_URL || window.location.origin;
        const fullUrl = `${baseUrl}/embed/dashboard/${link.embed_token}`;
        const iframe = `<iframe src="${fullUrl}" width="100%" height="600" frameborder="0" allow="fullscreen"></iframe>`;
        setEmbedLink(fullUrl);
        setIframeCode(iframe);
      }
    } catch (err: any) {
      setError(err.message || "Erro ao carregar link");
    } finally {
      setLoading(false);
    }
  };

  const handleGenerateNewLink = async () => {
    try {
      setLoading(true);
      setError(null);
      const result = await generateDashboardEmbedLink();
      const baseUrl = import.meta.env.VITE_API_URL || window.location.origin;
      const fullUrl = `${baseUrl}/embed/dashboard/${result.embed_token}`;
      const iframe = `<iframe src="${fullUrl}" width="100%" height="600" frameborder="0" allow="fullscreen"></iframe>`;
      setEmbedLink(fullUrl);
      setIframeCode(iframe);
    } catch (err: any) {
      setError(err.message || "Erro ao gerar link");
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async () => {
    if (!confirm("Tem certeza? O link será revogado e deixará de funcionar.")) {
      return;
    }
    try {
      setLoading(true);
      setError(null);
      await revokeDashboardEmbedLink();
      setEmbedLink(null);
      setIframeCode(null);
    } catch (err: any) {
      setError(err.message || "Erro ao revogar link");
    } finally {
      setLoading(false);
    }
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-50">
      <div className="max-h-96 w-full max-w-2xl overflow-y-auto rounded-lg bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between border-b pb-4">
          <h2 className="text-xl font-bold">Link de Visualização do Dashboard</h2>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600"
            aria-label="Fechar"
          >
            ✕
          </button>
        </div>

        <div className="space-y-4 py-4">
          {error && (
            <div className="rounded-lg bg-red-50 p-4 text-sm text-red-700">
              {error}
            </div>
          )}

          {!embedLink ? (
            <div className="space-y-4">
              <p className="text-sm text-gray-600">
                Gere um link para permitir que outras pessoas visualizem seu dashboard sem autenticação.
              </p>
              <button
                onClick={handleGenerateNewLink}
                disabled={loading}
                className="w-full rounded-lg bg-blue-600 px-4 py-2 text-white hover:bg-blue-700 disabled:opacity-50"
              >
                {loading ? "Gerando..." : "Gerar Link de Visualização"}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  URL do Link
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={embedLink}
                    readOnly
                    className="flex-1 rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-sm font-mono"
                  />
                  <button
                    onClick={() => handleCopy(embedLink)}
                    className="rounded-lg bg-gray-200 px-4 py-2 text-sm hover:bg-gray-300"
                  >
                    {copied ? "Copiado!" : "Copiar"}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Código para Incorporar (iframe)
                </label>
                <div className="flex gap-2">
                  <textarea
                    value={iframeCode || ""}
                    readOnly
                    className="flex-1 rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-sm font-mono"
                    rows={4}
                  />
                  <button
                    onClick={() => handleCopy(iframeCode || "")}
                    className="rounded-lg bg-gray-200 px-4 py-2 text-sm hover:bg-gray-300"
                  >
                    {copied ? "Copiado!" : "Copiar"}
                  </button>
                </div>
              </div>

              <div className="rounded-lg bg-blue-50 p-3 text-sm text-blue-700">
                Este link permite que qualquer pessoa visualize seu dashboard sem fazer login.
              </div>

              <div className="flex gap-2">
                <button
                  onClick={handleRevoke}
                  disabled={loading}
                  className="flex-1 rounded-lg border border-red-600 px-4 py-2 text-sm text-red-600 hover:bg-red-50 disabled:opacity-50"
                >
                  {loading ? "Revogando..." : "Revogar Link"}
                </button>
                <button
                  onClick={onClose}
                  className="flex-1 rounded-lg bg-gray-200 px-4 py-2 text-sm hover:bg-gray-300"
                >
                  Fechar
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
