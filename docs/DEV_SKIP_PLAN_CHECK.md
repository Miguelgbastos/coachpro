# Bypass do paywall em modo desenvolvimento

## Alterações na VPS (histórico e conversas)

Documentação das alterações feitas na VPS para carregamento de mensagens, conversas e histórico:

### Backend
- **historySyncStarted** e **historySyncComplete** repassados pelo Socket.io; frontend usa para exibir "Carregando histórico…".
- **Envio progressivo** de `historyBatch` em chunks de 50 conversas (em vez de um único evento).
- **Cache** `lastHistoryBatchByInstance` + `getCachedHistoryBatch`; ao conectar um novo cliente (`io.on("connection")`), o servidor reenvia o histórico em cache para instâncias já conectadas.
- **deleteInstance** limpa o cache da instância removida.

### Frontend
- Estados **historyLoadingByInstance** e **instanceIdsWithSessions**; handlers para `historySyncStarted` e `historySyncComplete`.
- **displayedSessions** considera `connections` e `instanceIdsWithSessions` (conversas aparecem mesmo antes da lista de conexões atualizar).
- **Sidebar**: quando `historyLoading && !searchFilter` e lista vazia, exibe "Carregando histórico…"; **MAX_DISPLAYED_CONVERSATIONS** aumentado para 500.

### Supabase
- **saveSessions**: últimas **500** mensagens por sessão (`MESSAGES_PER_SESSION_SAVE`) em vez de 20.

### Reverter antes de produção
- Nenhuma dessas alterações precisa ser revertida para produção; são melhorias de UX e limites. O bypass de paywall (abaixo) sim: em produção o build já não usa `DEV`, então o bypass não ativa; se quiser remover o código do bypass após testar, peça para reverter.

---

## O que foi feito (bypass paywall)

Foi implementado um bypass **apenas em modo desenvolvimento** para pular a tela de plano ativo (paywall), permitindo testar o app localmente sem assinatura.

### Alterações no código

1. **`src/hooks/usePlan.ts`**
   - Verificação no início do hook: se `import.meta.env.DEV` é `true` **e** `VITE_DEV_SKIP_PLAN_CHECK === 'true'`, o hook **não chama** a API `/api/me/plan` e retorna um plano mock com:
     - `hasPlan: true`
     - `channelsLimit: 5`
     - `leadsPerMonth: 1000`
     - `leadsAuditedThisMonth: 0`
     - `periodEnd: null`
   - Com isso, a condição em `App.tsx` que exibe o paywall (`plan && !plan.hasPlan`) fica falsa e o usuário acessa a tela principal (conexões, conversas, etc.).

2. **`.env.example`**
   - Adicionada a variável comentada `VITE_DEV_SKIP_PLAN_CHECK` para documentar o uso em dev.

### Comportamento

- **Desenvolvimento (localhost)**  
  Com `VITE_DEV_SKIP_PLAN_CHECK=true` no `.env` (ou `.env.local`), o app em `npm run dev` pula o paywall e você entra direto no app, consumindo a API de produção (`VITE_API_URL=https://app.coachpro.ia.br`) normalmente.

- **Produção (build)**  
  No build de produção (`npm run build`), `import.meta.env.DEV` é `false`, então o bypass **nunca** é ativado, mesmo que a variável exista no ambiente de build. Ou seja, em produção o paywall continua funcionando como antes.

---

## Como usar em desenvolvimento

1. No **`.env`** (ou **`.env.local`**) na raiz do projeto, adicione:
   ```env
   VITE_DEV_SKIP_PLAN_CHECK=true
   ```
2. Mantenha a API apontando para produção (para testar com dados reais):
   ```env
   VITE_API_URL=https://app.coachpro.ia.br
   ```
3. Rode o frontend em dev:
   ```bash
   npm run dev
   ```
4. Acesse o link que o Vite mostrar (ex.: `http://localhost:3000/app/` ou `http://localhost:3002/app/`), faça login e você deve entrar direto no app, sem a tela “Você precisa de um plano ativo”.

---

## Como reverter / subir para produção

### Não é necessário reverter código

O bypass **só atua em modo dev** (`import.meta.env.DEV === true`). No build de produção, `import.meta.env.DEV` é `false`, então o código de bypass não é executado. O deploy do build para produção já mantém o paywall ativo.

### Checklist antes do deploy

1. **Variável de ambiente em produção**  
   No servidor/plataforma de produção (Vercel, Netlify, etc.):
   - **Não** defina `VITE_DEV_SKIP_PLAN_CHECK` para o build de produção, ou
   - Defina `VITE_DEV_SKIP_PLAN_CHECK=false`.  
   Em ambos os casos, como o build é de produção, `import.meta.env.DEV` será `false` e o bypass não roda.

2. **Seu `.env` local**  
   Se no seu `.env` você tiver `VITE_DEV_SKIP_PLAN_CHECK=true`, isso **não** é enviado para o servidor de produção (o `.env` fica apenas na sua máquina). O que importa é o que está configurado no ambiente da plataforma de deploy.

3. **Reverter apenas para não usar o bypass em dev**  
   Para voltar a ver o paywall no seu ambiente de desenvolvimento:
   - Remova a linha `VITE_DEV_SKIP_PLAN_CHECK=true` do `.env` (ou `.env.local`), ou
   - Altere para `VITE_DEV_SKIP_PLAN_CHECK=false`.  
   Depois, reinicie o `npm run dev`.

### Resumo

| Ambiente        | Ação                                                                 | Resultado                    |
|----------------|----------------------------------------------------------------------|-----------------------------|
| Dev local      | Adicionar `VITE_DEV_SKIP_PLAN_CHECK=true` no `.env`                 | Pula paywall                |
| Dev local      | Remover ou `VITE_DEV_SKIP_PLAN_CHECK=false`                         | Paywall volta a aparecer   |
| Build/deploy   | Não definir a variável ou definir `false`; fazer deploy do build     | Paywall ativo em produção  |

Nenhuma alteração de código é necessária para “reverter” em produção; basta não ativar a variável no ambiente de build e fazer o deploy normalmente.
