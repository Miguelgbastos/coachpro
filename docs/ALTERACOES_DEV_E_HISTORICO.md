# Alterações: bypass paywall em dev e correção de histórico/conversas

Resumo objetivo do que foi implementado para testes em modo dev e para resolver atraso e limite de mensagens/conversas.

---

## 1. Bypass do paywall em modo desenvolvimento

**Objetivo:** Testar o app localmente sem assinatura ativa, pulando a tela de plano (paywall).

**O que foi feito:**

| Onde | Alteração |
|------|-----------|
| `src/hooks/usePlan.ts` | Se `import.meta.env.DEV === true` **e** `VITE_DEV_SKIP_PLAN_CHECK === 'true'`, o hook não chama a API `/api/me/plan` e retorna um plano mock (`hasPlan: true`, 5 canais, 1000 leads/mês). O paywall deixa de aparecer. |
| `.env.example` | Documentada a variável `VITE_DEV_SKIP_PLAN_CHECK` (comentada). |

**Uso em dev:** No `.env` (ou `.env.local`) na raiz do projeto, defina `VITE_DEV_SKIP_PLAN_CHECK=true` e rode `npm run dev`. O paywall não aparece.

**Produção:** No build, `import.meta.env.DEV` é `false`, então o bypass não é ativado. Nenhuma alteração necessária para deploy. Se quiser remover o código do bypass após testar, peça para reverter.

---

## 2. Histórico e conversas: limite de mensagens e renderização em chunks

**Problema original:** (a) Processamento pesado e único no backend (`messaging-history.set` → um único `historyBatch`), sem feedback de “carregando”; (b) limite de 200 conversas e só 20 mensagens por sessão no Supabase; (c) conversas não apareciam quando o cliente conectava depois do sync ou quando o `instanceId` ainda não estava em `connections`.

**O que foi feito:**

### Backend (`server/`)

| Arquivo / ponto | Alteração |
|-----------------|-----------|
| `types.ts` | Evento `historySyncStarted(instanceId)` adicionado em `WhatsAppEvents`. |
| `index.ts` | Listeners que repassam `historySyncStarted` e `historySyncComplete` via Socket.io; em `io.on("connection")`, para cada instância conectada com cache, envia `historyBatch` ao novo cliente (reenvio do histórico em cache). |
| `whatsapp-manager.ts` | Cache `lastHistoryBatchByInstance` e método `getCachedHistoryBatch(instanceId)`; em `deleteInstance` o cache da instância é removido. No handler de `messaging-history.set`: emite `historySyncStarted(instanceId)` no início do processamento de mensagens; após montar os batches, grava no cache e envia **envio progressivo** em chunks de 50 conversas (`this.emit("historyBatch", instanceId, chunk)`). |

### Frontend

| Arquivo / ponto | Alteração |
|-----------------|-----------|
| `whatsapp-api.ts` | Listeners para `historySyncStarted` e `historySyncComplete`; reemite para o App. |
| `App.tsx` | Estados `historyLoadingByInstance` e `instanceIdsWithSessions`. Em `handleHistoryBatch`: adiciona `instanceId` a `instanceIdsWithSessions`. Handlers para `historySyncStarted` / `historySyncComplete` que atualizam `historyLoadingByInstance`. `displayedSessions` usa `connections` **e** `instanceIdsWithSessions` (conversas aparecem mesmo antes da lista de conexões atualizar). `isHistoryLoading` repassado ao layout como `historyLoading`. |
| `MainLayout` + `Sidebar` | Nova prop `historyLoading`. Na Sidebar: quando `historyLoading && !searchFilter` e lista vazia, exibe “Carregando histórico…” com spinner. **MAX_DISPLAYED_CONVERSATIONS** aumentado de 200 para **500**. |

### Persistência

| Arquivo | Alteração |
|---------|-----------|
| `src/services/supabase-persistence.ts` | Constante `MESSAGES_PER_SESSION_SAVE = 500`; em `saveSessions` usa `session.messages.slice(-this.MESSAGES_PER_SESSION_SAVE)` em vez de 20 mensagens por sessão. |

### Resumo dos limites

- **Backend:** `MAX_HISTORY_CONVERSATIONS` continua configurável via env (padrão 200). Ex.: `MAX_HISTORY_CONVERSATIONS=500` no `.env` do servidor.
- **Sidebar:** até **500** conversas exibidas.
- **Supabase:** últimas **500** mensagens por sessão ao salvar.

**Produção:** Nenhuma dessas alterações precisa ser revertida; são melhorias de UX e de limites. Podem ir para produção como estão.

---

## Referência rápida

| Tema | Reverter antes de produção? | Onde reverter |
|------|-----------------------------|----------------|
| Bypass paywall em dev | Opcional (em prod o bypass não ativa). Se quiser remover o código | `usePlan.ts`: remover `skipPlanCheck` e o mock; `.env.example`: remover linha da variável. |
| Histórico / chunks / limites | Não | — |

Documentação detalhada do bypass em dev: `docs/DEV_SKIP_PLAN_CHECK.md`.
