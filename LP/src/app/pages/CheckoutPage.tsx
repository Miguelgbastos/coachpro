import { useState, useEffect, useRef } from "react";
import { Button } from "../components/ui/button";
import { Header } from "../components/Header";

const API_BASE = import.meta.env.VITE_API_URL || (typeof window !== "undefined" ? window.location.origin : "");
const MP_PUBLIC_KEY = import.meta.env.VITE_MP_PUBLIC_KEY || "APP_USR-42adc348-ea9d-4fa0-b59e-eeb0cdf817a8";

declare global {
  interface Window {
    MercadoPago?: new (key: string) => {
      cardForm: (options: {
        amount: string;
        iframe: boolean;
        form: Record<string, { id: string; placeholder?: string }>;
        callbacks: {
          onFormMounted?: (error: unknown) => void;
          onSubmit: (event: Event) => void;
          onFetching?: (resource: string) => (() => void) | void;
        };
      }) => { getCardFormData: () => { token: string; cardholderEmail: string } };
    };
  }
}

export function CheckoutPage() {
  const [step, setStep] = useState<"email" | "payment_method" | "card">("email");
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [channels, setChannels] = useState(3);
  const [leadsPerMonth, setLeadsPerMonth] = useState(200);
  const cardFormRef = useRef<ReturnType<NonNullable<typeof window.MercadoPago>>["cardForm"] | null>(null);
  const formMountedRef = useRef(false);

  // Carrega SDK do Mercado Pago só na página de checkout (melhora LCP/FCP na home)
  useEffect(() => {
    if (typeof document === "undefined" || document.getElementById("mp-sdk-script")) return;
    const script = document.createElement("script");
    script.id = "mp-sdk-script";
    script.src = "https://sdk.mercadopago.com/js/v2";
    script.async = true;
    document.body.appendChild(script);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const c = parseInt(params.get("channels") || "3", 10);
    const l = parseInt(params.get("leads") || "200", 10);
    if (!isNaN(c) && c >= 1 && c <= 10) setChannels(c);
    if (!isNaN(l) && l >= 50 && l <= 1000) setLeadsPerMonth(l);
  }, []);

  const totalMonthly = channels * 99 + leadsPerMonth * 1;
  const totalStr = totalMonthly.toFixed(2);

  useEffect(() => {
    if (step !== "card" || formMountedRef.current) return;
    const mp = window.MercadoPago;
    if (!mp) {
      const t = setInterval(() => {
        if (window.MercadoPago) {
          clearInterval(t);
          initCardForm();
        }
      }, 200);
      return () => clearInterval(t);
    }
    initCardForm();
  }, [step]);

  const initCardForm = () => {
    const mp = window.MercadoPago;
    if (!mp || formMountedRef.current) return;
    formMountedRef.current = true;
    const instance = new mp(MP_PUBLIC_KEY);
    cardFormRef.current = instance.cardForm({
      amount: totalStr,
      iframe: true,
      form: {
        id: "form-checkout",
        cardNumber: { id: "form-checkout__cardNumber", placeholder: "Número do cartão" },
        expirationDate: { id: "form-checkout__expirationDate", placeholder: "MM/AA" },
        securityCode: { id: "form-checkout__securityCode", placeholder: "Código de segurança" },
        cardholderName: { id: "form-checkout__cardholderName", placeholder: "Titular do cartão" },
        issuer: { id: "form-checkout__issuer", placeholder: "Banco emissor" },
        installments: { id: "form-checkout__installments", placeholder: "Parcelas" },
        identificationType: { id: "form-checkout__identificationType", placeholder: "Tipo de documento" },
        identificationNumber: { id: "form-checkout__identificationNumber", placeholder: "Número do documento" },
        cardholderEmail: { id: "form-checkout__cardholderEmail", placeholder: "E-mail" },
      },
      callbacks: {
        onFormMounted: (err) => {
          if (err) console.warn("CardForm mounted error:", err);
        },
        onSubmit: (event) => {
          event.preventDefault();
          const formData = cardFormRef.current?.getCardFormData();
          if (!formData?.token) {
            setError("Não foi possível obter o token do cartão.");
            return;
          }
          handleCardSubmit(formData.token, formData.cardholderEmail || email);
        },
      },
    });
  };

  const handleCardSubmit = async (cardTokenId: string, payerEmail: string) => {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/checkout/create-guest`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: payerEmail.trim() || email.trim(),
          channels,
          leadsPerMonth,
          card_token_id: cardTokenId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Erro ao criar assinatura");
      }
      if (data.initPoint) {
        window.location.href = data.initPoint;
        return;
      }
      setSuccess(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao processar pagamento");
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const emailTrim = email.trim();
    if (!emailTrim || !emailTrim.includes("@")) {
      setError("Informe um email válido");
      return;
    }
    setStep("payment_method");
  };

  const handlePayWithWallet = async () => {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/checkout/create-guest-wallet`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          channels: Number(channels),
          leadsPerMonth: Number(leadsPerMonth),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Erro ao gerar link de pagamento");
      if (data.initPoint) {
        window.location.href = data.initPoint;
      } else {
        throw new Error("Link de pagamento não disponível");
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Erro ao processar");
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-white via-green-50 to-white">
        <Header />
        <main className="max-w-md mx-auto px-4 py-16">
          <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-8 text-center">
            <div className="w-16 h-16 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-6">
              <span className="text-3xl">✓</span>
            </div>
            <h1 className="text-2xl font-bold text-gray-900 mb-2">Assinatura ativa!</h1>
            <p className="text-gray-600 mb-6">
              Crie sua conta com o mesmo email usado no pagamento para acessar o Coach Pro.
            </p>
            <Button
              className="bg-green-600 hover:bg-green-700 text-white"
              onClick={() => (window.location.href = "/app?subscription=success")}
            >
              Criar conta e acessar
            </Button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-white via-green-50 to-white">
      <Header />
      <main className="max-w-md mx-auto px-4 py-16">
        <div className="bg-white rounded-2xl shadow-xl border border-gray-200 p-8">
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Finalizar assinatura</h1>
          <p className="text-gray-600 mb-6">
            {channels} canal(is) × R$99 + {leadsPerMonth} leads × R$1 = <strong>R${totalMonthly}/mês</strong>
          </p>

          {step === "email" ? (
            <form onSubmit={handleEmailSubmit} className="space-y-4">
              <div>
                <label htmlFor="email" className="block text-sm font-medium text-gray-700 mb-1">
                  Seu email
                </label>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="seu@email.com"
                  className="w-full p-4 border border-gray-300 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-green-500 outline-none"
                />
              </div>
              {error && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-red-600 text-sm">
                  {error}
                </div>
              )}
              <Button type="submit" className="w-full bg-green-600 hover:bg-green-700 text-white py-6 text-lg">
                Continuar para pagamento
              </Button>
            </form>
          ) : step === "payment_method" ? (
            <div className="space-y-4">
              <p className="text-sm text-gray-600">Email: <strong>{email}</strong></p>
              {error && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-red-600 text-sm">
                  {error}
                </div>
              )}
              <Button
                type="button"
                onClick={handlePayWithWallet}
                disabled={loading}
                className="w-full bg-[#009ee3] hover:bg-[#0088c4] text-white py-6 text-lg"
              >
                {loading ? "Redirecionando..." : "Pagar com conta Mercado Pago"}
              </Button>
              <p className="text-center text-sm text-gray-500">ou</p>
              <Button
                type="button"
                variant="outline"
                className="w-full border-2 border-gray-300 py-6 text-lg"
                onClick={() => setStep("card")}
              >
                Pagar com cartão de crédito/débito
              </Button>
            </div>
          ) : (
            <>
              <p className="text-sm text-gray-600 mb-4">Email: <strong>{email}</strong></p>
              <style>{`
                #form-checkout { display: flex; flex-direction: column; gap: 12px; max-width: 100%; }
                #form-checkout .container { height: 40px; display: block; border: 1px solid #d1d5db; border-radius: 8px; padding: 8px 12px; }
                #form-checkout input, #form-checkout select { width: 100%; padding: 10px 12px; border: 1px solid #d1d5db; border-radius: 8px; }
              `}</style>
              <form id="form-checkout">
                <div id="form-checkout__cardNumber" className="container" />
                <div id="form-checkout__expirationDate" className="container" />
                <div id="form-checkout__securityCode" className="container" />
                <input type="text" id="form-checkout__cardholderName" placeholder="Titular do cartão" />
                <select id="form-checkout__issuer" placeholder="Banco emissor">
                  <option value="">Banco emissor</option>
                </select>
                <select id="form-checkout__installments" placeholder="Parcelas">
                  <option value="">Parcelas</option>
                </select>
                <select id="form-checkout__identificationType" placeholder="Tipo de documento">
                  <option value="">Tipo de documento</option>
                </select>
                <input type="text" id="form-checkout__identificationNumber" placeholder="CPF ou CNPJ" />
                <input type="email" id="form-checkout__cardholderEmail" placeholder="E-mail" defaultValue={email} />
                {error && (
                  <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-red-600 text-sm">
                    {error}
                  </div>
                )}
                <Button
                  type="submit"
                  id="form-checkout__submit"
                  disabled={loading}
                  className="w-full bg-green-600 hover:bg-green-700 text-white py-6 text-lg"
                >
                  {loading ? "Processando..." : "Assinar agora"}
                </Button>
              </form>
            </>
          )}

          <p className="mt-6 text-xs text-gray-500 text-center">
            Pagamento processado com segurança pelo Mercado Pago. Após a assinatura, crie sua conta com o mesmo email
            para ativar o plano.
          </p>
        </div>
      </main>
    </div>
  );
}
