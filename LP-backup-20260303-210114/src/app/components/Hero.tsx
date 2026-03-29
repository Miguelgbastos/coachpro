import { MessageSquare, TrendingUp, Zap, QrCode, Sparkles } from "lucide-react";
import { Button } from "./ui/button";
import { trackEvent } from "../utils/analytics";

export function Hero() {
  // 🎯 ESCOLHA UMA DAS 3 OPÇÕES DE H1 ABAIXO:
  // OPÇÃO 1 (IMPLEMENTADA): "Venda +38% Mais com um Coach de IA Auditando Seu WhatsApp 24/7"
  // OPÇÃO 2: "IA Audita 100% dos Seus Atendimentos no WhatsApp. Você Só Vende Mais."
  // OPÇÃO 3: "Coach de IA Trabalhando 24/7 no Seu WhatsApp = Mais Vendas. Simples Assim."

  return (
    <section className="relative bg-gradient-to-br from-green-600 via-emerald-600 to-teal-700 text-white overflow-hidden">
      <div className="absolute inset-0 bg-[url('data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNjAiIGhlaWdodD0iNjAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PGRlZnM+PHBhdHRlcm4gaWQ9ImdyaWQiIHdpZHRoPSI2MCIgaGVpZ2h0PSI2MCIgcGF0dGVyblVuaXRzPSJ1c2VyU3BhY2VPblVzZSI+PHBhdGggZD0iTSAxMCAwIEwgMCAwIDAgMTAiIGZpbGw9Im5vbmUiIHN0cm9rZT0id2hpdGUiIHN0cm9rZS1vcGFjaXR5PSIwLjA1IiBzdHJva2Utd2lkdGg9IjEiLz48L3BhdHRlcm4+PC9kZWZzPjxyZWN0IHdpZHRoPSIxMDAlIiBoZWlnaHQ9IjEwMCUiIGZpbGw9InVybCgjZ3JpZCkiLz48L3N2Zz4=')] opacity-30"></div>
      
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 lg:py-28 relative z-10">
        <div className="grid lg:grid-cols-2 gap-12 items-center">
          <div>
            <div className="inline-flex items-center gap-2 bg-white/10 backdrop-blur-sm px-4 py-2 rounded-full mb-6">
              <MessageSquare className="w-4 h-4" />
              <span className="text-sm">Coach Pro</span>
            </div>
            
            {/* H1 OPÇÃO 1 - IMPLEMENTADA */}
            <h1 className="text-4xl sm:text-5xl lg:text-6xl mb-6 leading-tight">
              Venda <span className="text-yellow-300">+38% Mais</span> com um Coach de IA Auditando Seu WhatsApp{" "}
              <span className="text-yellow-300">24/7</span>
            </h1>
            
            <p className="text-lg sm:text-xl text-green-50 mb-6 leading-relaxed">
              <strong className="text-white">Conecte seu WhatsApp em 30 segundos</strong> (só escanear QR Code) 
              e a IA já começa a auditar e treinar sua equipe automaticamente. 
              <strong className="text-white"> Sem ferramentas externas. Sem complicação.</strong>
            </p>

            {/* DESTAQUE VISUAL DE SIMPLICIDADE */}
            <div className="bg-yellow-400 text-gray-900 p-4 rounded-xl mb-8 border-2 border-yellow-300">
              <div className="flex items-center gap-3">
                <Zap className="w-6 h-6 flex-shrink-0" />
                <p className="text-sm sm:text-base">
                  <strong>Zero configuração técnica.</strong> Escaneou o QR Code? Já está funcionando. Simples assim.
                </p>
              </div>
            </div>
            
            <div className="flex flex-col sm:flex-row gap-4 mb-8">
              <Button 
                size="lg" 
                className="bg-white text-green-700 hover:bg-green-50 text-lg px-8 py-6 shadow-2xl"
                asChild
              >
                <a href="#plano-personalizado" onClick={() => trackEvent("cta_click", { location: "hero", cta_text: "Começar agora em 30 segundos" })}>
                  Começar agora em 30 segundos
                </a>
              </Button>
            </div>
            
            {/* BULLETS REFORMULADOS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm text-green-50">
              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-lg bg-green-500 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <QrCode className="w-4 h-4" />
                </div>
                <div>
                  <strong className="text-white block">Conexão instantânea</strong>
                  <span>Só escanear QR Code. Zero burocracia.</span>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-lg bg-green-500 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <strong className="text-white block">IA personalizada</strong>
                  <span>Treinada para o SEU negócio</span>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-lg bg-green-500 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <TrendingUp className="w-4 h-4" />
                </div>
                <div>
                  <strong className="text-white block">Resultados imediatos</strong>
                  <span>Auditoria em tempo real 24/7</span>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <div className="w-6 h-6 rounded-lg bg-green-500 flex items-center justify-center flex-shrink-0 mt-0.5">
                  <MessageSquare className="w-4 h-4" />
                </div>
                <div>
                  <strong className="text-white block">Sem API paga</strong>
                  <span>Economia total no WhatsApp</span>
                </div>
              </div>
            </div>
          </div>
          
          <div className="relative">
            <div className="absolute -inset-4 bg-gradient-to-r from-yellow-400 to-orange-500 rounded-2xl blur-2xl opacity-20"></div>
            <img
              src="https://images.unsplash.com/photo-1758876202980-0a28b744fb24?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=75&w=720&utm_source=figma&utm_medium=referral"
              srcSet="https://images.unsplash.com/photo-1758876202980-0a28b744fb24?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=75&w=600&utm_source=figma&utm_medium=referral 600w, https://images.unsplash.com/photo-1758876202980-0a28b744fb24?crop=entropy&cs=tinysrgb&fit=max&fm=jpg&q=75&w=720&utm_source=figma&utm_medium=referral 720w"
              sizes="(max-width: 768px) 100vw, 720px"
              alt="Dashboard de análise"
              className="relative rounded-2xl shadow-2xl w-full"
              width={720}
              height={480}
              fetchPriority="high"
              decoding="async"
            />
            
            <div className="absolute -bottom-6 -left-6 bg-white text-gray-900 p-4 rounded-xl shadow-xl">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 bg-green-100 rounded-full flex items-center justify-center">
                  <TrendingUp className="w-6 h-6 text-green-700" />
                </div>
                <div>
                  <div className="text-2xl">+38%</div>
                  <div className="text-sm text-gray-600">Taxa de conversão</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
