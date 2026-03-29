import { 
  Zap, 
  Target, 
  Gauge, 
  Brain, 
  Lock, 
  Users 
} from "lucide-react";
import { Button } from "./ui/button";

export function Features() {
  const features = [
    {
      icon: Zap,
      title: "Tempo Real com WebSocket",
      description: "Mensagens aparecem instantaneamente no painel. Não precisa exportar ou importar conversas manualmente.",
      color: "bg-yellow-100 text-yellow-700"
    },
    {
      icon: Target,
      title: "Heatmap Score + 3 Camadas",
      description: "Avaliação em 5 pilares (Estrutura, SPICED, Solução, Objeções, Rapport) e em 3 dimensões: diagnóstico da dor (SPICED), qualificação da oportunidade (MEDDIC) e postura do vendedor (Challenger). Nota por pilar, probabilidade de fechamento e justificativas.",
      color: "bg-red-100 text-red-600"
    },
    {
      icon: Gauge,
      title: "Dashboard de Performance",
      description: "Visão consolidada de todos os atendimentos, conexões ativas, métricas e evolução histórica.",
      color: "bg-blue-100 text-blue-600"
    },
    {
      icon: Brain,
      title: "Script de Vendas Ideal",
      description: "Marque conversas como vendas fechadas e a IA identifica padrões para gerar um script ideal, com objeções previstas e respostas sugeridas.",
      color: "bg-purple-100 text-purple-600"
    },
    {
      icon: Lock,
      title: "Multi-Tenant Seguro",
      description: "Dados isolados por usuário com Row Level Security. Cada gestor acessa apenas suas informações.",
      color: "bg-green-100 text-green-700"
    },
    {
      icon: Users,
      title: "Múltiplas Instâncias",
      description: "Conecte vários números de WhatsApp simultaneamente. Ideal para equipes e múltiplos atendentes.",
      color: "bg-orange-100 text-orange-600"
    }
  ];

  return (
    <section className="py-20 bg-gradient-to-b from-gray-50 to-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-16">
          <span className="inline-block px-4 py-2 bg-blue-100 text-blue-700 rounded-full text-sm mb-4">
            FUNCIONALIDADES
          </span>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl mb-4">
            Tudo o Que Você Precisa Para Auditar e Melhorar Vendas
          </h2>
          <p className="text-lg text-gray-600 max-w-3xl mx-auto">
            Funcionalidades poderosas projetadas para gestores que querem 
            controle total sobre a qualidade do atendimento.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-8">
          {features.map((feature, index) => {
            const Icon = feature.icon;
            return (
              <div
                key={index}
                className="bg-white p-8 rounded-2xl border border-gray-200 hover:shadow-xl hover:border-green-200 transition-all"
              >
                <div className={`w-14 h-14 ${feature.color} rounded-xl flex items-center justify-center mb-4`}>
                  <Icon className="w-7 h-7" />
                </div>
                <h3 className="text-xl mb-3">{feature.title}</h3>
                <p className="text-gray-600">{feature.description}</p>
              </div>
            );
          })}
        </div>

        <div className="mt-16 bg-gradient-to-br from-green-600 to-teal-700 rounded-2xl p-8 sm:p-12 text-white text-center">
          <h3 className="text-2xl sm:text-3xl mb-4">
            🎯 Metodologia em 3 Camadas + Critérios Personalizáveis
          </h3>
          <p className="text-lg text-green-50 max-w-2xl mx-auto mb-6">
            Configure os critérios em um questionário <strong>rápido</strong> (8 perguntas) ou <strong>completo</strong> (24 perguntas em 5 blocos). 
            A IA analisa em três dimensões: <strong>diagnóstico</strong> da dor (SPICED/SPIN), <strong>qualificação</strong> da oportunidade (MEDDIC) e <strong>postura</strong> do vendedor (Challenger), além da nota por pilar e probabilidade de fechamento.
          </p>
          <div className="flex flex-wrap justify-center gap-3 text-sm mb-6">
            <span className="px-4 py-2 bg-white/20 backdrop-blur-sm rounded-full">Diagnóstico (SPICED)</span>
            <span className="px-4 py-2 bg-white/20 backdrop-blur-sm rounded-full">Qualificação (MEDDIC)</span>
            <span className="px-4 py-2 bg-white/20 backdrop-blur-sm rounded-full">Postura (Challenger)</span>
            <span className="px-4 py-2 bg-white/20 backdrop-blur-sm rounded-full">Prob. Fechamento</span>
            <span className="px-4 py-2 bg-white/20 backdrop-blur-sm rounded-full">5 Pilares</span>
          </div>
          <Button size="lg" className="bg-white text-green-700 hover:bg-green-50 text-lg px-8 py-6 shadow-xl" asChild>
            <a href="#plano-personalizado">Montar meu plano personalizado</a>
          </Button>
        </div>
      </div>
    </section>
  );
}
