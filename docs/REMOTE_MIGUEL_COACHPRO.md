# Remote `coachpro` (Miguelgbastos/coachpro)

- **URL HTTPS:** `https://github.com/Miguelgbastos/coachpro.git`
- **URL SSH:** `git@github.com:Miguelgbastos/coachpro.git`

## Estado na VPS

- Remote adicionado: `git remote add coachpro <url>` (já configurado se seguiste o deploy).
- Foi criada a branch local **`coachpro-publish`** com **um único commit** (histórico novo):
  - `feat(coachpro): importação inicial do Coach Pro AI` (`56fb18e`)
  - 302 ficheiros (sem `.env` / `server/.env` — `.gitignore`).

## Enviar para o GitHub (precisa de autenticação)

Na VPS, com PAT (Chat809 ou conta com push) ou SSH com chave autorizada:

```bash
cd /var/www/coach-pro-ai
git checkout coachpro-publish
git push -u coachpro coachpro-publish:main
```

Ou com token na URL (evita deixar no histórico do remote depois):

```bash
git push -u https://USUARIO:TOKEN@github.com/Miguelgbastos/coachpro.git coachpro-publish:main
```

Depois do push, no GitHub confirma que a branch default é **`main`**.

## Voltar ao trabalho no repo PhabloC

```bash
git checkout khalil
```

## Outra VPS — clonar só o repo novo

```bash
git clone https://github.com/Miguelgbastos/coachpro.git
cd coachpro
npm install && cd server && npm install
# Copiar .env e server/.env a partir de backup seguro
```
