import { TrendingUp, Clock, Target, Eye, Users, Rocket } from "lucide-react";
import { Button } from "./ui/button";

export function Results() {
  const results = [
    {
      icon: TrendingUp,
      stat: "+38%",
      title: "Aumento na Taxa de Conversão",
      description: "Melhoria contínua do atendimento leva a mais vendas fechadas"
    },
    {
      icon: Clock,
      stat: "-60%",
      title: "Redução no Tempo de Treinamento",
      description: "Novos vendedores aprendem mais rápido com feedback estruturado"
    },
    {
      icon: Target,
      stat: "100%",
      title: "Visibilidade Total",
      description: "Identifique imediatamente atendentes que precisam de coaching"
    },
    {
      icon: Eye,
      stat: "Tempo Real",
      title: "Monitoramento Instantâneo",
      description: "Veja o que está acontecendo agora, não só depois que o cliente foi embora"
    },
    {
      icon: Users,
      stat: "Padronização",
      title: "Atendimento Uniforme",
      description: "Toda a equipe segue o mesmo padrão de excelência"
    },
    {
      icon: Rocket,
      stat: "Crescimento",
      title: "Escalabilidade Garantida",
      description: "Cresça sua equipe sem perder qualidade no atendimento"
    }
  ];

  return (
    <section className="py-20 bg-gradient-to-br from-green-600 via-emerald-600 to-teal-700 text-white relative overflow-hidden">
      <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGRlZnM+PHBhdHRlcm4gaWQ9ImdyaWQiIHdpZHRoPSI2MCIgaGVpZ2h0PSI2MCIgcGF0dGVyblVuaXRzPSJ1c2VyU3BhY2VPblVzZSI+PHBhdGggZD0iTSAxMCAwIEwgMCAwIDAgMTAiIGZpbGw9Im5vbmUiIHN0cm9rZT0id2hpdGUiIHN0cm9rZS1vcGFjaXR5PSIwLjA1IiBzdHJva2Utd2lkdGg9IjEiLz48L3BhdHRlcm4+PC9kZWZzPjxyZWN0IHdpZHRoPSIxMDAlIiBoZWlnaHQ9IjEwMCUiIGZpbGw9InVybCgjZ3JpZCkiLz48L3N2Zz4=')] opacity-30"></div>
      
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        <div className="text-center mb-16">
          <span className="inline-block px-4 py-2 bg-white/20 backdrop-blur-sm rounded-full text-sm mb-4">
            RESULTADOS ESPERADOS
          </span>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl mb-4">
            O Que Você Vai Conquistar
          </h2>
          <p className="text-lg text-green-50 max-w-3xl mx-auto">
            Resultados reais que impactam diretamente o seu negócio. 
            Mais vendas, equipe melhor treinada, e total controle sobre a qualidade.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-8">
          {results.map((result, index) => {
            const Icon = result.icon;
            return (
              <div
                key={index}
                className="bg-white/10 backdrop-blur-sm p-8 rounded-2xl border border-white/20 hover:bg-white/20 transition-all"
              >
                <div className="w-12 h-12 bg-white/20 rounded-lg flex items-center justify-center mb-4">
                  <Icon className="w-6 h-6 text-white" />
                </div>
                <div className="text-3xl mb-2">{result.stat}</div>
                <h3 className="text-xl mb-2">{result.title}</h3>
                <p className="text-green-50">{result.description}</p>
              </div>
            );
          })}
        </div>

        <div className="mt-16 text-center space-y-8">
          <div className="inline-block bg-white/10 backdrop-blur-sm border border-white/20 rounded-2xl p-8 max-w-4xl">
            <h3 className="text-2xl mb-4">💡 Proposta de Valor</h3>
            <p className="text-lg text-green-50">
              Com Coach Pro, você transforma atendimento em máquina de vendas. 
              Cada conversa é uma oportunidade de melhoria. Cada feedback é preciso. 
              Cada vendedor evolui continuamente. E você tem visibilidade total.
            </p>
          </div>
          <Button size="lg" className="bg-white text-green-700 hover:bg-green-50 text-lg px-8 py-6 shadow-2xl" asChild>
            <a href="#plano-personalizado">Quero vender mais — começar agora</a>
          </Button>
        </div>
      </div>
    </section>
  );
}
