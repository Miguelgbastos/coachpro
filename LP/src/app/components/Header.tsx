import { MessageSquare, Menu } from "lucide-react";
import { Button } from "./ui/button";
import { useState } from "react";
import { trackEvent } from "../utils/analytics";

export function Header() {
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const handleMenuClick = (menuItem: string) => {
    trackEvent("menu_click", { menu_item: menuItem });
    setIsMenuOpen(false);
  };

  return (
    <header className="bg-white border-b border-gray-200 sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex justify-between items-center h-16">
          <div className="flex items-center gap-2">
            <MessageSquare className="w-8 h-8 text-green-700" />
            <span className="text-xl">Coach Pro</span>
          </div>

          <nav className="hidden md:flex items-center gap-8">
            <a href="#funcionalidades" className="text-gray-700 hover:text-green-700 transition-colors" onClick={() => trackEvent("menu_click", { menu_item: "funcionalidades" })}>
              Funcionalidades
            </a>
            <a href="#como-funciona" className="text-gray-700 hover:text-green-700 transition-colors" onClick={() => trackEvent("menu_click", { menu_item: "como_funciona" })}>
              Como funciona
            </a>
            <a href="#diferenciais" className="text-gray-700 hover:text-green-700 transition-colors" onClick={() => trackEvent("menu_click", { menu_item: "diferenciais" })}>
              Diferenciais
            </a>
            <a href="#precos" className="text-gray-700 hover:text-green-700 transition-colors" onClick={() => trackEvent("menu_click", { menu_item: "precos" })}>
              Preços
            </a>
            <div className="flex items-center gap-3">
              <Button variant="outline" className="border-green-700 text-green-700 hover:bg-green-50" asChild>
                <a href="https://app.coachpro.ia.br/" onClick={() => trackEvent("cta_click", { location: "header", cta_text: "Entrar" })}>Entrar</a>
              </Button>
              <Button className="bg-green-600 hover:bg-green-700" asChild>
                <a href="#precos" onClick={() => trackEvent("cta_click", { location: "header", cta_text: "Começar agora" })}>Começar agora</a>
              </Button>
            </div>
          </nav>

          <button
            type="button"
            className="md:hidden p-2"
            onClick={() => setIsMenuOpen(!isMenuOpen)}
            aria-label="Abrir menu de navegação"
            aria-expanded={isMenuOpen}
          >
            <Menu className="w-6 h-6" />
          </button>
        </div>

        {isMenuOpen && (
          <nav className="md:hidden pb-4 space-y-3">
            <a href="#funcionalidades" className="block text-gray-700 hover:text-green-700 transition-colors" onClick={() => handleMenuClick("funcionalidades")}>
              Funcionalidades
            </a>
            <a href="#como-funciona" className="block text-gray-700 hover:text-green-700 transition-colors" onClick={() => handleMenuClick("como_funciona")}>
              Como funciona
            </a>
            <a href="#diferenciais" className="block text-gray-700 hover:text-green-700 transition-colors" onClick={() => handleMenuClick("diferenciais")}>
              Diferenciais
            </a>
            <a href="#precos" className="block text-gray-700 hover:text-green-700 transition-colors" onClick={() => handleMenuClick("precos")}>
              Preços
            </a>
            <div className="flex flex-col gap-2 pt-2">
              <Button variant="outline" className="w-full border-green-700 text-green-700 hover:bg-green-50" asChild>
                <a href="https://app.coachpro.ia.br/" onClick={() => { trackEvent("cta_click", { location: "header", cta_text: "Entrar" }); setIsMenuOpen(false); }}>Entrar</a>
              </Button>
              <Button className="w-full bg-green-600 hover:bg-green-700" asChild>
                <a href="#precos" onClick={() => { trackEvent("cta_click", { location: "header", cta_text: "Começar agora" }); setIsMenuOpen(false); }}>Começar agora</a>
              </Button>
            </div>
          </nav>
        )}
      </div>
    </header>
  );
}
