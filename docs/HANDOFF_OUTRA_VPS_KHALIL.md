# Handoff: continuar noutra VPS — repo `coach-pro-ai`, branch `khalil`

Este ficheiro resume o contexto da sessão anterior para continuares noutro ambiente (outra VPS / outro chat com o assistente).

---

## Repositório correto

- **Organização / dono:** `PhabloC`
- **Repo:** `coach-pro-ai` (privado)
- **URL HTTPS:** `https://github.com/PhabloC/coach-pro-ai.git`
- **URL SSH:** `git@github.com:PhabloC/coach-pro-ai.git`

**Nota:** O URL antigo `whatsapp-ai-service-coach` pode dar 404; o projeto vive em **`coach-pro-ai`**.

---

## Branch de trabalho

- **`khalil`** — foi alinhada com o estado que estava na VPS de referência (`/var/www/coach-pro-ai`) via **force push**.
- Último commit conhecido na narrativa: `0e93508` — mensagem: `chore(lp): ajustes Header e Pricing; atualiza package.json`.
- **`main` no GitHub** tem histórico **divergente** da `khalil`: o GitHub pode mostrar *"main and khalil are entirely different commit histories"*. Um PR normal pode falhar; para integrar na `main` costuma ser preciso **merge com estratégia** ou **cherry-pick** dos commits desejados, ou rebase (decisão da equipa).

---

## O que foi feito nesta sessão (resumo)

1. **`origin`** apontado para `https://github.com/PhabloC/coach-pro-ai.git`.
2. Ficheiros críticos do `server/` que estavam apagados no working tree foram restaurados a partir de `miguel-repo/main` antes de commits (quando aplicável).
3. Commit na branch **`khalil`** com alterações em LP (`Header.tsx`, `Pricing.tsx`) e `package.json`.
4. **`git push --force origin khalil`** — a `khalil` remota passou a refletir o histórico local da VPS (substituiu commits que só existiam no remoto).
5. **`origin` sem token na URL** — por segurança, a URL do remote deve ser só `https://github.com/PhabloC/coach-pro-ai.git`; autenticação via PAT na hora do push/pull, `credential.helper`, ou SSH.

---

## Utilizador GitHub (conta com acesso ao repo)

- **Username:** `Chat809`
- **Token:** Personal Access Token (classic) com scope **`repo`** (e o que o Git/Cursor pedir, ex. `read:user`, `user:email`, `workflow`).
- **Importante:** o token **não** é enviado por e-mail/SMS. Cria-se em **Settings → Developer settings → Personal access tokens**. Só aparece na criação; se perderes, gera um novo e **revoga** o antigo se tiver sido exposto.
- A página **Authorize your device** (`github.com/login/device`) pede um **código que aparece na app/terminal**, não um código por email.

---

## Estrutura esperada do projeto (alto nível)

- Raiz: Vite/React (`index.tsx`, `App.tsx`, `vite.config.ts` com `base: '/app/'`), `components/`, `src/`, `LP/`.
- Backend: `server/` (Express + Baileys + Socket.io), `server/.env` (não commitado — está no `.gitignore`).
- Deploy típico: `npm run deploy` ou `npm run build:all && pm2 restart coach-backend`; Nginx serve LP e `/app/` conforme configuração.

---

## Variáveis e ficheiros sensíveis

- **Não commitar:** `.env` na raiz, `server/.env` (chaves Supabase, Mercado Pago, tokens).
- Em **outra VPS**, depois do clone/checkout, copiar/configurar `.env` e `server/.env` manualmente ou a partir de backup seguro.

---

## CORS / produção (referência)

- Backend: `ALLOWED_ORIGINS` no `server/.env` com origens do front (ex. `https://coachpro.ia.br`, `http://localhost:5173`, IP da VPS se aplicável).
- Domínio alvo documentado no projeto: `coachpro.ia.br` — se DNS falhar (`NXDOMAIN`), o problema é DNS, não CORS.

---

## Objetivo na nova VPS

1. Ter o código **igual à branch `khalil` do GitHub** (clone fresco ou `fetch` + `reset --hard origin/khalil` num repo já existente).
2. **Vincular** `origin` a `https://github.com/PhabloC/coach-pro-ai.git` (ou SSH).
3. **Autenticar** como `Chat809` (PAT ou SSH).
4. **Substituir** ficheiros locais pelo conteúdo de `khalil` (cuidado para não apagar `.env` sem backup).

---

## Comandos de referência (na nova VPS)

```bash
# Opção A — pasta nova
cd /caminho/desejado
git clone -b khalil https://github.com/PhabloC/coach-pro-ai.git coach-pro-ai
cd coach-pro-ai

# Opção B — já existe pasta git
cd /caminho/coach-pro-ai
git remote set-url origin https://github.com/PhabloC/coach-pro-ai.git
git fetch origin
git checkout khalil
git reset --hard origin/khalil
```

Depois: `npm install`, `cd server && npm install`, configurar `.env`, `pm2`/Nginx conforme o ambiente.

---

*Documento gerado para continuidade entre VPS / conversas. Atualiza datas e hashes de commit se o remoto mudar.*
