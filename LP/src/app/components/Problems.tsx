import { AlertCircle, TrendingDown, Users, DollarSign } from "lucide-react";
import { Button } from "./ui/button";

export function Problems() {
  const problems = [
    {
      icon: AlertCircle,
      title: "Falta de Visibilidade",
      description: "Você não consegue monitorar centenas de atendimentos diários no WhatsApp. Como saber se sua equipe está vendendo bem?"
    },
    {
      icon: TrendingDown,
      title: "Treinamento Caro e Lento",
      description: "Treinar vendedores é caro, demorado e subjetivo. Não existe forma prática de medir resultados reais."
    },
    {
      icon: Users,
      title: "Atendimentos Sem Padrão",
      description: "Cada vendedor atende de um jeito. Objeções mal tratadas, scripts ignorados, oportunidades perdidas."
    },
    {
      icon: DollarSign,
      title: "Perda de Receita Invisível",
      description: "Atendimentos ruins causam perda de vendas e você nem sabe que isso está acontecendo."
    }
  ];

  return (
    <section className="py-20 bg-gray-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-16">
          <span className="inline-block px-4 py-2 bg-red-100 text-red-700 rounded-full text-sm font-semibold mb-4">
            O PROBLEMA
          </span>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl mb-4">
            Sua Equipe Está Perdendo Vendas. <span className="text-red-600">Você Nem Sabe Onde.</span>
          </h2>
          <p className="text-lg text-gray-600 max-w-3xl mx-auto">
            <strong>Impossível auditar centenas de conversas manualmente.</strong> Sem visibilidade, 
            você deixa dinheiro na mesa todos os dias.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
          {problems.map((problem, index) => {
            const Icon = problem.icon;
            return (
              <div
                key={index}
                className="bg-white p-6 rounded-xl border-2 border-gray-200 hover:border-red-300 hover:shadow-lg transition-all"
              >
                <div className="w-12 h-12 bg-red-100 rounded-lg flex items-center justify-center mb-4">
                  <Icon className="w-6 h-6 text-red-600" />
                </div>
                <h3 className="text-lg mb-2">{problem.title}</h3>
                <p className="text-gray-600 text-sm">{problem.description}</p>
              </div>
            );
          })}
        </div>
        <div className="mt-12 text-center">
          <Button size="lg" className="bg-green-600 hover:bg-green-700 text-lg px-8 py-6" asChild>
            <a href="#plano-personalizado">Resolva isso agora — Monte seu plano</a>
          </Button>
        </div>
      </div>
    </section>
  );
}
