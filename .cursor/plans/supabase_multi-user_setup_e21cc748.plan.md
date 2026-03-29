---
name: Supabase Multi-User Setup
overview: Configurar o Supabase como backend de persistencia e autenticacao, criando tabelas para separar dados por usuario (instancias, sessoes, criterios) e removendo a dependencia do localStorage.
todos:
  - id: env-config
    content: Atualizar .env com credenciais do Supabase
    status: completed
  - id: sql-tables
    content: Criar SQL com tabelas prompts, instances, conversations, messages + RLS
    status: completed
  - id: execute-sql
    content: Executar SQL no Supabase via API
    status: completed
  - id: prompt-service
    content: Adaptar prompt-service.ts para supabase possivelmente null
    status: completed
  - id: app-persistence
    content: Substituir localStorage por Supabase no App.tsx para sessoes e criterios
    status: completed
  - id: remove-dev-user
    content: Remover DEV_USER do useAuth.ts e exigir login real
    status: completed
isProject: false
---

# Integracao Supabase Multi-Usuario

## Contexto

Atualmente o sistema usa localStorage para sessoes/criterios (sem separacao por usuario) e o backend nao vincula instancias a usuarios. O Supabase sera usado para autenticacao e persistencia, separando tudo por `user_id`.

## 1. Configurar credenciais no `.env`

Adicionar as variaveis do Supabase no `[.env](.env)`:

```
VITE_SUPABASE_URL=https://uatdvshccdkmyohbfqwe.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_TJ2gwuXtOZdSycVSw640TQ_qGSDD_bP
```

## 2. Criar tabelas no Supabase

Atualizar `[supabase-setup.sql](supabase-setup.sql)` e executar via API do Supabase. Tabelas necessarias:

- **prompts** (ja existe no SQL atual) -- criterios de avaliacao por usuario
- **instances** (nova) -- instancias WhatsApp vinculadas a um usuario
- **conversations** (nova) -- sessoes/conversas por usuario e instancia
- **messages** (nova) -- mensagens por conversa

Todas com RLS habilitado e politicas `auth.uid() = user_id`.

```mermaid
erDiagram
    auth_users ||--o{ prompts : "1:1"
    auth_users ||--o{ instances : "1:N"
    instances ||--o{ conversations : "1:N"
    conversations ||--o{ messages : "1:N"

    prompts {
        uuid id PK
        uuid user_id FK
        text estrutura
        text spiced
        text solucao
        text objecoes
        text rapport
        text generated_prompt
    }

    instances {
        uuid id PK
        uuid user_id FK
        text instance_id
        text name
        text status
        text phone_number
        timestamp connected_at
    }

    conversations {
        uuid id PK
        uuid user_id FK
        uuid instance_id FK
        text contact_jid
        text contact_name
        text last_message
        bigint last_message_timestamp
        text profile_picture
    }

    messages {
        uuid id PK
        uuid conversation_id FK
        text message_id
        text sender
        text body
        bigint timestamp
        text contact_name
    }
```



## 3. Adaptar `prompt-service.ts`

O `[src/services/prompt-service.ts](src/services/prompt-service.ts)` ja usa `supabase.from('prompts')` mas nao trata `supabase` como possivelmente `null`. Adicionar guards como no `auth-service.ts`.

## 4. Remover dependencia do localStorage no `App.tsx`

No `[App.tsx](App.tsx)`, substituir `loadSessionsFromStorage()` / `saveSessionsToStorage()` por chamadas ao Supabase para persistir conversations e messages. As chaves `STORAGE_KEY_SESSIONS` e `STORAGE_KEY_CRITERIA` deixam de ser usadas; localStorage passa a ser apenas cache local opcional.

## 5. Remover modo dev (DEV_USER)

No `[src/hooks/useAuth.ts](src/hooks/useAuth.ts)`, remover o `DEV_USER` fallback -- com o Supabase configurado, o login real sera obrigatorio.

## Observacoes

- O backend (`server/`) nao precisa de alteracoes nesta fase. As instancias WhatsApp continuam globais no backend; a separacao por usuario e feita no frontend via Supabase.
- A separacao completa no backend (rotas autenticadas, WebSocket por sala) e uma etapa futura.
- A chave fornecida (`sb_publishable_...`) sera usada como `VITE_SUPABASE_ANON_KEY`. Se o Supabase usar o formato novo de chaves, pode ser necessario verificar compatibilidade com `@supabase/supabase-js`.

