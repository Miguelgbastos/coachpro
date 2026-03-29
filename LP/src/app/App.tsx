import { lazy, Suspense } from "react";
import { BrowserRouter, Routes, Route } from "react-router";
import { Header } from "./components/Header";
import { Hero } from "./components/Hero";
import { Problems } from "./components/Problems";
import { HowItWorks } from "./components/HowItWorks";
import { Features } from "./components/Features";
import { Differentials } from "./components/Differentials";
import { Results } from "./components/Results";
import { Pricing } from "./components/Pricing";
import { FAQ } from "./components/FAQ";
import { Footer } from "./components/Footer";

const CheckoutPage = lazy(() => import("./pages/CheckoutPage").then((m) => ({ default: m.CheckoutPage })));

function MainPage() {
  return (
    <div className="min-h-screen bg-white">
      <Header />
      <main>
        <Hero />
        <Problems />
        <div id="como-funciona" className="scroll-mt-24 [content-visibility:auto]">
          <HowItWorks />
        </div>
        <div id="funcionalidades" className="scroll-mt-24 [content-visibility:auto]">
          <Features />
        </div>
        <div id="diferenciais" className="scroll-mt-24 [content-visibility:auto]">
          <Differentials />
        </div>
        <div id="resultados" className="scroll-mt-24 [content-visibility:auto]">
          <Results />
        </div>
        <div id="precos" className="scroll-mt-24 [content-visibility:auto]">
          <Pricing />
        </div>
        <div className="[content-visibility:auto]">
          <FAQ />
        </div>
      </main>
      <Footer />
    </div>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/checkout" element={<Suspense fallback={<div className="min-h-screen flex items-center justify-center bg-gray-50">Carregando...</div>}><CheckoutPage /></Suspense>} />
        <Route path="*" element={<MainPage />} />
      </Routes>
    </BrowserRouter>
  );
}