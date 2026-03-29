# 📋 REVISÃO DE COPY E DIAGRAMAÇÃO - COACH PRO

## ✅ MUDANÇAS IMPLEMENTADAS

### 1. HERO SECTION - 3 OPÇÕES DE H1 (OPÇÃO 1 IMPLEMENTADA)

**OPÇÃO 1 (IMPLEMENTADA):**
> "Venda +38% Mais com um Coach de IA Auditando Seu WhatsApp 24/7"

**OPÇÃO 2 (DISPONÍVEL NO CÓDIGO):**
> "IA Audita 100% dos Seus Atendimentos no WhatsApp. Você Só Vende Mais."

**OPÇÃO 3 (DISPONÍVEL NO CÓDIGO):**
> "Coach de IA Trabalhando 24/7 no Seu WhatsApp = Mais Vendas. Simples Assim."

**Para trocar:** Abra `/src/app/components/Hero.tsx` e substitua o H1 pela opção desejada.

---

### 2. REFORÇO DE SIMPLICIDADE - HERO

✅ **Subtítulo reformulado com ênfase:**
- "Conecte seu WhatsApp em 30 segundos (só escanear QR Code)"
- "Sem ferramentas externas. Sem complicação."

✅ **Box amarelo de destaque adicionado:**
- Cor: Amarelo vibrante (quebra visual)
- Mensagem: "Zero configuração técnica. Escaneou o QR Code? Já está funcionando."
- Ícone: Raio (Zap) para reforçar rapidez

✅ **Bullets reformulados:**
- Antes: Ícones simples + texto
- Agora: Cards com ícones em verde + título em negrito + descrição
- Destaque: "Conexão instantânea - Só escanear QR Code. Zero burocracia."

✅ **CTA mais direto:**
- Antes: "Comece a auditar seus atendimentos agora"
- Agora: "Começar agora em 30 segundos"

---

### 3. SEÇÃO "COMO FUNCIONA" - DIAGRAMAÇÃO REFORMULADA

#### 📐 SUGESTÃO DE DIAGRAMAÇÃO IMPLEMENTADA:

**DESKTOP (telas grandes):**
- Layout HORIZONTAL em grid de 5 colunas
- Ícones grandes (20x20) centralizados
- Passo 02 (Conectar WhatsApp) com destaque AMARELO e badge "⚡ Passo mais simples de todos"
- Descrições curtas e objetivas embaixo de cada ícone
- Visual mais "infográfico" e menos texto pesado

**MOBILE:**
- Layout VERTICAL mantido (melhor leitura)
- Cards com sombra e hover
- Setas animadas entre passos
- Passo 02 com borda amarela grossa de 4px (destaque visual máximo)

✅ **Textos reformulados para objetividade:**
- Passo 01: "30 segundos. Email e senha. Pronto."
- Passo 02: "Escaneie o QR Code e pronto. Nada de API, webhooks ou configuração técnica."
- Passo 03: "Defina os 5 pilares e nossa IA gera o prompt automaticamente."
- Passo 04: "Todas as conversas sincronizam automaticamente."
- Passo 05: "Um clique e a IA analisa: nota, heatmap, análise e script."

✅ **Título reformulado:**
- Antes: "De Zero a Auditoria em 5 Passos Simples"
- Agora: "De Zero a Auditoria em Menos de 5 Minutos"

✅ **Box final de reforço:**
- Fundo verde
- Texto: "Tempo total: Menos de 5 minutos. Ferramentas externas: ZERO."

---

### 4. SEÇÃO "PROBLEMAS" - TÍTULO MAIS AGRESSIVO

✅ **Título reformulado:**
- Antes: "Sua Equipe Está Perdendo Vendas e Você Nem Sabe"
- Agora: "Sua Equipe Está Perdendo Vendas. **Você Nem Sabe Onde.**"

✅ **Subtítulo mais direto:**
- Ênfase: "Impossível auditar centenas de conversas manualmente."
- Resultado: "Sem visibilidade, você deixa dinheiro na mesa todos os dias."

---

## 🎨 ORIENTAÇÕES DE DIAGRAMAÇÃO VISUAL

### HIERARQUIA VISUAL ATUAL:

1. **HERO (Verde + Amarelo)**
   - Gradiente verde do WhatsApp
   - Box amarelo de destaque (quebra padrão)
   - Cards verdes para bullets
   - CTA branco gigante

2. **PROBLEMAS (Cinza + Vermelho)**
   - Fundo cinza claro
   - Cards brancos com ícones vermelhos
   - Reforça a "dor"

3. **COMO FUNCIONA (Gradiente cinza-branco + Verde + Amarelo)**
   - Fundo gradiente sutil
   - Desktop: Layout horizontal (infográfico)
   - Mobile: Layout vertical (cards)
   - Passo 02 em amarelo (destaque máximo)
   - Box verde no final

4. **FUNCIONALIDADES / DIFERENCIAIS / RESULTADOS**
   - Mantidos conforme originais (não alterados nesta revisão)

---

## 🎯 PRÓXIMAS SUGESTÕES (NÃO IMPLEMENTADAS)

### 1. ADICIONAR SEÇÃO DE "PROVA SOCIAL" LOGO APÓS HERO
- Logos de clientes (se houver)
- Ou estatística: "Auditando +10.000 conversas por mês"

### 2. REFORMULAR SEÇÃO DE FAQ
- Destacar pergunta: "Preciso de API do WhatsApp?"
- Resposta: "NÃO. Zero custo de API."

### 3. ADICIONAR MICROCOPY DE REFORÇO
- Ao lado do CTA: "Sem cartão de crédito | Teste 7 dias grátis"
- No rodapé: "Sem complicação. Sem ferramentas externas. Só resultados."

---

## 📱 RESPONSIVIDADE

✅ Todos os componentes revisados são 100% responsivos:
- Hero: Grid 2 colunas → 1 coluna em mobile
- Como Funciona: Grid 5 colunas → Cards verticais em mobile
- Problemas: Grid 4 colunas → 2 → 1 em mobile

---

## 🔥 COPYWRITING - RESUMO DAS TÉCNICAS APLICADAS

1. **Números específicos:** "+38%", "24/7", "30 segundos", "5 minutos"
2. **Quebra de objeção:** "Sem ferramentas externas", "Zero configuração", "Só escanear QR Code"
3. **Benefício final claro:** "Venda mais", "Você só vende mais"
4. **Contraste visual:** Amarelo + Verde para destacar simplicidade
5. **Urgência implícita:** "Você está perdendo vendas AGORA"
6. **Prova imediata:** Estatística "+38%" logo no H1

---

## 📞 PRÓXIMOS PASSOS SUGERIDOS

1. Escolher entre as 3 opções de H1
2. Testar a landing page com usuários reais
3. Adicionar seção de depoimentos/casos de sucesso
4. Implementar tracking de conversão nos CTAs
5. Criar variações A/B do H1 para teste

---

**Arquivo gerado em:** 2026-02-27
**Componentes alterados:**
- `/src/app/components/Hero.tsx`
- `/src/app/components/HowItWorks.tsx`
- `/src/app/components/Problems.tsx`
