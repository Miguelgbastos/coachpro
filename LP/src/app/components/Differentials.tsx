import { Check, X } from "lucide-react";
import { Button } from "./ui/button";

export function Differentials() {
  const differentials = [
    {
      title: "Sem Custo de API do WhatsApp",
      description: "Conexão direta via linked devices. Não precisa da API oficial paga do WhatsApp.",
      competitors: false,
      us: true
    },
    {
      title: "IA Personalizada por Negócio",
      description: "O prompt de avaliação é gerado sob medida para sua empresa e metodologia de vendas.",
      competitors: false,
      us: true
    },
    {
      title: "Metodologia em 3 Camadas",
      description: "Análise em diagnóstico da dor (SPICED), qualificação da oportunidade (MEDDIC) e postura do vendedor (Challenger), além dos 5 pilares. Não é só nota genérica — é auditoria que reflete como você vende.",
      competitors: false,
      us: true
    },
    {
      title: "Tempo Real com WebSocket",
      description: "Mensagens aparecem instantaneamente. Sem delay, sem necessidade de exportar arquivos.",
      competitors: false,
      us: true
    },
    {
      title: "Script de Vendas Ideal a Partir de Vendas Fechadas",
      description: "Marque conversas como vendas concluídas e a IA identifica padrões para gerar um script ideal replicável, com objeções e respostas que funcionaram.",
      competitors: false,
      us: true
    },
    {
      title: "Multi-Usuário com Isolamento",
      description: "Cada gestor tem seus dados isolados de forma segura. Ideal para agências e franquias.",
      competitors: false,
      us: true
    }
  ];

  return (
    <section className="py-20 bg-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-16">
          <span className="inline-block px-4 py-2 bg-purple-100 text-purple-700 rounded-full text-sm mb-4">
            DIFERENCIAIS
          </span>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl mb-4">
            Por Que Somos Diferentes das Outras Soluções?
          </h2>
          <p className="text-lg text-gray-600 max-w-3xl mx-auto">
            Não somos apenas mais uma ferramenta de monitoramento. 
            Somos uma plataforma completa de auditoria inteligente.
          </p>
        </div>

        <div className="max-w-4xl mx-auto">
          <div className="bg-gray-50 rounded-xl overflow-hidden">
            <div className="grid grid-cols-3 gap-px bg-gray-200">
              <div className="bg-white p-6">
                <h3 className="text-lg">Funcionalidade</h3>
              </div>
              <div className="bg-gray-50 p-6 text-center">
                <h3 className="text-lg text-gray-500">Concorrentes</h3>
              </div>
              <div className="bg-green-50 p-6 text-center">
                <h3 className="text-lg text-green-700">Coach Pro</h3>
              </div>
            </div>

            {differentials.map((diff, index) => (
              <div key={index} className="grid grid-cols-3 gap-px bg-gray-200">
                <div className="bg-white p-6">
                  <div className="text-base mb-1">{diff.title}</div>
                  <div className="text-sm text-gray-600">{diff.description}</div>
                </div>
                <div className="bg-gray-50 p-6 flex items-center justify-center">
                  {diff.competitors ? (
                    <Check className="w-6 h-6 text-gray-400" />
                  ) : (
                    <X className="w-6 h-6 text-red-400" />
                  )}
                </div>
                <div className="bg-green-50 p-6 flex items-center justify-center">
                  {diff.us && <Check className="w-6 h-6 text-green-700" />}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-12 text-center space-y-6">
          <p className="text-gray-600">
            + Sincronização automática de histórico | + Dashboard em tempo real | + Google Gemini AI
          </p>
          <Button size="lg" className="bg-green-600 hover:bg-green-700 text-lg px-8 py-6" asChild>
            <a href="#plano-personalizado">Escolher Coach Pro</a>
          </Button>
        </div>
      </div>
    </section>
  );
}
