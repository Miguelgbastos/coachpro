import { 
  UserPlus, 
  Smartphone, 
  Sparkles, 
  Eye, 
  BarChart3,
  ArrowDown
} from "lucide-react";
import { Button } from "./ui/button";

export function HowItWorks() {
  const steps = [
    {
      number: "01",
      icon: UserPlus,
      title: "Crie sua conta",
      description: "30 segundos. Email e senha. Pronto.",
      highlight: false
    },
    {
      number: "02",
      icon: Smartphone,
      title: "Conecte o WhatsApp",
      description: "Escaneie o QR Code e pronto. Nada de API, webhooks ou configuração técnica. Funciona com WhatsApp Business ou pessoal.",
      highlight: true,
      highlightText: "⚡ Passo mais simples de todos"
    },
    {
      number: "03",
      icon: Sparkles,
      title: "Configure a análise (rápido ou completo)",
      description: "Escolha o questionário rápido (8 perguntas) ou completo (24 perguntas em 5 blocos). A IA usa seus critérios para avaliar em 3 camadas: diagnóstico (SPICED), qualificação (MEDDIC) e postura (Challenger), além do heatmap em 5 pilares e probabilidade de fechamento.",
      highlight: false
    },
    {
      number: "04",
      icon: Eye,
      title: "Monitore em tempo real",
      description: "Todas as conversas sincronizam automaticamente. Histórico completo disponível no painel.",
      highlight: false
    },
    {
      number: "05",
      icon: BarChart3,
      title: "Clique e audite",
      description: "Um clique e a IA analisa: nota por pilar, diagnóstico (SPICED), qualificação (MEDDIC), postura (Challenger), probabilidade de fechamento, pontos fracos e script de vendas personalizado.",
      highlight: false
    }
  ];

  return (
    <section className="py-20 bg-gradient-to-b from-gray-50 to-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-16">
          <span className="inline-block px-4 py-2 bg-green-100 text-green-700 rounded-full text-sm font-semibold mb-4">
            COMO FUNCIONA
          </span>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl mb-4">
            De Zero a Auditoria em <span className="text-green-700">Menos de 5 Minutos</span>
          </h2>
          <p className="text-lg text-gray-600 max-w-3xl mx-auto">
            <strong>Sem complicação técnica.</strong> Sem ferramentas externas. <strong>Só conectar e usar.</strong>
          </p>
        </div>

        {/* LAYOUT HORIZONTAL EM TELAS GRANDES - MELHORA VISUAL */}
        <div className="hidden lg:block mb-16">
          <div className="grid grid-cols-5 gap-4 max-w-6xl mx-auto">
            {steps.map((step, index) => {
              const Icon = step.icon;
              return (
                <div key={index} className="text-center">
                  <div className={`mx-auto mb-4 w-20 h-20 rounded-2xl flex items-center justify-center shadow-xl ${
                    step.highlight ? 'bg-yellow-400 ring-4 ring-yellow-200' : 'bg-gradient-to-br from-green-500 to-teal-600'
                  }`}>
                    <Icon className={`w-10 h-10 ${step.highlight ? 'text-gray-900' : 'text-white'}`} />
                  </div>
                  <div className="text-3xl text-green-700 font-bold mb-2">{step.number}</div>
                  <h3 className="text-lg font-semibold mb-2">{step.title}</h3>
                  {step.highlight && (
                    <div className="bg-yellow-100 text-yellow-800 text-xs font-bold py-1 px-2 rounded-full mb-2 inline-block">
                      {step.highlightText}
                    </div>
                  )}
                  <p className="text-sm text-gray-600 leading-relaxed">{step.description}</p>
                </div>
              );
            })}
          </div>
        </div>

        {/* LAYOUT VERTICAL EM MOBILE - MANTÉM BOA LEITURA */}
        <div className="lg:hidden max-w-4xl mx-auto relative">
          <div className="absolute left-8 top-16 bottom-16 w-0.5 bg-gradient-to-b from-green-200 via-green-400 to-green-600 hidden md:block"></div>
          
          <div className="space-y-6">
            {steps.map((step, index) => {
              const Icon = step.icon;
              const isLast = index === steps.length - 1;
              
              return (
                <div key={index}>
                  <div className={`relative bg-white rounded-xl p-6 shadow-lg transition-all duration-300 ${
                    step.highlight ? 'border-4 border-yellow-400 bg-yellow-50' : 'border-2 border-gray-100 hover:border-green-300'
                  }`}>
                    <div className="flex items-start gap-6">
                      <div className="flex-shrink-0 relative z-10">
                        <div className={`w-16 h-16 rounded-xl flex items-center justify-center shadow-lg ${
                          step.highlight ? 'bg-yellow-400' : 'bg-gradient-to-br from-green-500 to-teal-600'
                        }`}>
                          <Icon className={`w-8 h-8 ${step.highlight ? 'text-gray-900' : 'text-white'}`} />
                        </div>
                      </div>
                      
                      <div className="flex-1">
                        <div className="flex items-center gap-3 mb-3">
                          <span className="text-4xl text-green-700 font-bold">{step.number}</span>
                          <h3 className="text-xl font-semibold">{step.title}</h3>
                        </div>
                        {step.highlight && (
                          <div className="bg-yellow-400 text-gray-900 text-xs font-bold py-1 px-3 rounded-full mb-3 inline-block">
                            {step.highlightText}
                          </div>
                        )}
                        <p className="text-gray-600 text-base leading-relaxed">{step.description}</p>
                      </div>
                    </div>
                  </div>
                  
                  {!isLast && (
                    <div className="flex justify-center my-4">
                      <ArrowDown className="w-6 h-6 text-green-500 animate-bounce" />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* REFORÇO FINAL DE SIMPLICIDADE */}
        <div className="mt-16 text-center space-y-6">
          <div className="inline-block bg-green-600 text-white px-8 py-4 rounded-2xl shadow-xl">
            <p className="text-lg">
              <strong>Tempo total:</strong> Menos de 5 minutos do cadastro até a primeira auditoria. 
              <strong> Ferramentas externas necessárias:</strong> ZERO.
            </p>
          </div>
          <Button size="lg" className="bg-white text-green-700 hover:bg-green-50 text-lg px-8 py-6 shadow-xl" asChild>
            <a href="#plano-personalizado">Começar em 5 minutos</a>
          </Button>
        </div>
      </div>
    </section>
  );
}
