import { Shield, DollarSign, Users, Globe } from "lucide-react";
import { Button } from "./ui/button";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "./ui/accordion";

export function FAQ() {
  const faqs = [
    {
      icon: Shield,
      question: "É seguro conectar meu WhatsApp?",
      answer: "Sim, totalmente seguro. Usamos o sistema de dispositivos vinculados do próprio WhatsApp (mesmo método do WhatsApp Web). Suas credenciais são armazenadas localmente de forma criptografada. Não temos acesso às suas conversas sem autorização."
    },
    {
      icon: DollarSign,
      question: "Preciso pagar pela API oficial do WhatsApp?",
      answer: "Não! Nossa solução funciona com qualquer número pessoal ou WhatsApp Business (app). Você não precisa contratar a API oficial paga. Conectamos via WhatsApp Web Protocol (Baileys), sem custos adicionais."
    },
    {
      icon: Users,
      question: "Funciona com múltiplos atendentes?",
      answer: "Sim, perfeitamente. Cada número conectado é uma instância separada. Você pode ter vários atendentes conectando seus próprios números ou usar um número central com múltiplos dispositivos vinculados."
    },
    {
      icon: Globe,
      question: "A IA entende português?",
      answer: "Sim! Utilizamos o Google Gemini, que é fluente em português brasileiro e capaz de entender contexto, gírias e nuances da comunicação comercial brasileira."
    }
  ];

  return (
    <section className="py-20 bg-gray-50">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-16">
          <span className="inline-block px-4 py-2 bg-orange-100 text-orange-700 rounded-full text-sm mb-4">
            DÚVIDAS FREQUENTES
          </span>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl mb-4">
            Perguntas Que Você Pode Ter
          </h2>
          <p className="text-lg text-gray-600">
            Esclarecemos as principais dúvidas sobre segurança, 
            funcionamento e compatibilidade.
          </p>
        </div>

        <Accordion type="single" collapsible className="space-y-4">
          {faqs.map((faq, index) => {
            const Icon = faq.icon;
            return (
              <AccordionItem 
                key={index} 
                value={`item-${index}`}
                className="bg-white border border-gray-200 rounded-xl px-6 data-[state=open]:border-green-300"
              >
                <AccordionTrigger className="hover:no-underline py-6">
                  <div className="flex items-center gap-4 text-left">
                    <div className="w-10 h-10 bg-green-100 rounded-lg flex items-center justify-center flex-shrink-0">
                      <Icon className="w-5 h-5 text-green-700" />
                    </div>
                    <span className="text-lg">{faq.question}</span>
                  </div>
                </AccordionTrigger>
                <AccordionContent className="pt-2 pb-6 pl-14 text-gray-600">
                  {faq.answer}
                </AccordionContent>
              </AccordionItem>
            );
          })}
        </Accordion>

        <div className="mt-12 text-center space-y-4">
          <Button size="lg" className="bg-green-600 hover:bg-green-700 text-lg px-8 py-6" asChild>
            <a href="#plano-personalizado">Ver planos e preços</a>
          </Button>
          <p className="text-gray-600 text-sm">
            Ainda tem dúvidas?{" "}
            <a href="#plano-personalizado" className="text-green-700 hover:underline font-semibold">
              Fale com nosso time
            </a>
          </p>
        </div>
      </div>
    </section>
  );
}
