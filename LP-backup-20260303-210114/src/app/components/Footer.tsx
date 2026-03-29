import { MessageSquare } from "lucide-react";
import { Button } from "./ui/button";

export function Footer() {
  return (
    <footer className="bg-gray-900 text-gray-400 py-12">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col items-center text-center gap-6">
          <div className="flex items-center gap-2 text-white">
            <MessageSquare className="w-6 h-6 text-green-500" />
            <span className="text-lg">Coach Pro</span>
          </div>
          <p className="text-sm max-w-2xl">
            Auditoria e treinamento de atendimento comercial em tempo real com Inteligência Artificial.
          </p>
          <Button size="lg" className="bg-green-600 hover:bg-green-700 text-white px-8 py-6" asChild>
            <a href="#plano-personalizado">Começar agora</a>
          </Button>
          <div className="border-t border-gray-800 pt-6 w-full flex flex-col sm:flex-row justify-between items-center gap-4 text-sm">
            <p>&copy; 2026 Coach Pro. Todos os direitos reservados.</p>
            <div className="flex gap-6">
              <a href="#" className="hover:text-white transition-colors">Privacidade</a>
              <a href="#" className="hover:text-white transition-colors">Termos</a>
              <a href="#" className="hover:text-white transition-colors">Cookies</a>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}