# CoachPro — New vulnerability findings (server route review)

Scope: `/workspace/server/src` routes listed in the audit brief.  
Skipped: the 17 already-reported issues (WhatsApp unauth, embed IDOR, OAuth revoke, CORS, widget analyze impersonation, createAccountMember password reset, Socket.IO broadcast, getKommoApiCredentials subdomain fallback, playbook RLS, dashboard insights unauth, kommo_oauth_installations RLS, billing RLS/RPCs, OAuth start user binding, messages global token, unmetered `/api/llm/*`, OAuth host injection, frameworks_infos RLS).

---

## 1. Authenticated Kommo lead sync dumps platform-wide CRM into attacker workspace

- **severity:** critical
- **location:** `server/src/kommo-leads-sync.ts`
- **description:** `POST /api/kommo/sync-leads` (JWT + attacker-controlled `webhooks_kommo` row) calls `syncKommoLeadsForUser`, which exclusively uses `getKommoConfig()` — the process-wide `KOMMO_BEARER_TOKEN` / `KOMMO_SUBDOMAIN` — and never resolves per-tenant OAuth. Every lead from that shared Kommo account is upserted into the caller’s `conversations` rows (`user_id` = attacker).
- **impact:** Any registered user can exfiltrate the full lead list (names, Kommo lead IDs, update timestamps) of the CRM account bound to the server env token into their own CoachPro workspace, then browse it in the app.
- **attack_path:**
  1. Attacker registers a CoachPro account and obtains a Supabase JWT.
  2. Attacker upserts `webhooks_kommo` with `status=active` for their `user_id` (RLS allows `auth.uid() = user_id`).
  3. Attacker calls `POST /api/kommo/sync-leads` with their Bearer token.
  4. Server paginates `GET {KOMMO_SUBDOMAIN}.kommo.com/api/v4/leads` with `KOMMO_BEARER_TOKEN` and upserts each lead as `conversations` for the attacker.
  5. Attacker repeats until `completed=true` and reads the imported CRM roster from their dashboard.
- **evidence:**
  - `server/src/index.ts:1452-1514` (route gate is only JWT + own webhook active)
  - `server/src/kommo-leads-sync.ts:196-241` (`getKommoConfig()` only; Bearer from env)
  - `server/src/kommo-api.ts:29-51` (`KOMMO_BEARER_TOKEN` / `KOMMO_SUBDOMAIN`)
- **remediation:** Resolve credentials with `getKommoApiCredentials` for the caller’s workspace OAuth installation. Refuse sync when no tenant OAuth exists. Remove env-token usage from multi-tenant sync paths.
- **why_not_duplicate:** Known #14 covers only `GET /api/kommo/leads/:leadId/messages`. This is a different route that **bulk-writes** CRM lead metadata into the attacker’s database rather than returning chat lines.

---

## 2. Lead notes routes fall back to platform `KOMMO_BEARER_TOKEN` for read/write

- **severity:** high
- **location:** `server/src/index.ts`
- **description:** `POST` and `GET` `/api/kommo/leads/:leadId/notes` require auth, try per-user OAuth, then call `createKommoLeadNote` / `listKommoLeadNotes` **without** `overrideConfig`, which uses `getKommoConfig()` (env token). Any authenticated user with no (or failing) OAuth still reads and injects notes on leads in the platform-wide Kommo account.
- **impact:** Cross-tenant CRM note disclosure and forgery on the shared env-bound Kommo account (customer PII in notes; attacker-controlled notes on real leads).
- **attack_path:**
  1. Attacker authenticates with any CoachPro account (no Kommo OAuth required).
  2. Attacker `POST /api/kommo/leads/{leadId}/notes` with `{ "note_text": "…" }` (omit subdomain or use one without their OAuth).
  3. Per-subdomain attempts fail or are skipped; handler falls back to `createKommoLeadNote({ leadId, noteText })` → env bearer.
  4. Attacker `GET` the same path to dump existing note bodies from that CRM lead.
- **evidence:**
  - `server/src/index.ts:977-984` (POST global fallback)
  - `server/src/index.ts:1093-1107` (GET global fallback)
  - `server/src/kommo-api.ts:54-66` / `166+` (`overrideConfig || getKommoConfig()`)
- **remediation:** Delete the global fallback. If OAuth credentials for the caller’s installation cannot be resolved, return 403. Never call Kommo with env bearer in multi-tenant note handlers.
- **why_not_duplicate:** Known #14 is messages-only; known #8 is subdomain OAuth token fallback for *another tenant’s* installation. This path uses the **server env** token after OAuth fails, enabling access even with zero OAuth rows.

---

## 3. Team managers can mass-assign full admin/billing permissions (privilege escalation)

- **severity:** high
- **location:** `server/src/account-members-service.ts`
- **description:** `createAccountMember` / `updateAccountMember` pass client `permissions` through `normalizePermissions`, which copies **every** `ACCOUNT_PERMISSION_KEYS` boolean, including `can_manage_billing`, `can_manage_team`, `can_manage_kommo`, and `can_manage_connections`. A member granted only `can_manage_team` can PATCH their own membership (or create a sockpuppet) to grant themselves billing and full admin capabilities.
- **impact:** Horizontal privilege escalation inside a workspace: limited team manager → billing/admin control (plan/usage surfaces gated by those flags, Kommo management, connection management).
- **attack_path:**
  1. Owner invites attacker as member with `can_manage_team: true` and `can_manage_billing: false`.
  2. Attacker `PATCH /api/account-members/{theirMemberId}` with  
     `permissions: { can_manage_billing: true, can_manage_team: true, can_manage_kommo: true, can_manage_connections: true, … }`.
  3. `normalizePermissions` persists the elevated flags on their `account_members` row.
  4. Attacker’s subsequent `getAccountContext` returns the escalated permissions.
- **evidence:**
  - `server/src/types/account-members.ts:41-51` (all keys writable)
  - `server/src/account-members-service.ts:235-238` (create trusts body)
  - `server/src/account-members-service.ts:326-337` (update trusts body)
  - `server/src/account-members-routes.ts:107-120` (PATCH passes `req.body.permissions`)
- **remediation:** Allow only owners (or a fixed allowlist) to grant `can_manage_*` flags. Ignore privilege keys from non-owners. Prefer server-side role templates over raw boolean maps from the client.
- **why_not_duplicate:** Known #6 is unauthenticated-style account takeover via **password reset** on `createAccountMember`. This is a separate authZ bug: an already-legitimate team manager escalating privileges without resetting passwords.

---

## 4. Unauthenticated Kommo OAuth status enables tenant recon (and unfiltered latest install)

- **severity:** medium
- **location:** `server/src/index.ts`
- **description:** `GET /api/integrations/kommo/oauth/status` and `/integrations/kommo/oauth/status` have no `requireAuth`. Callers may probe by `subdomain` / `account_id` / `coachpro_user_id`. If all filters are empty, `getKommoOAuthStatus` runs an unfiltered `kommo_oauth_installations` query ordered by `updated_at` and returns the newest installation’s `connected`, `status`, `subdomain`, `accountId`, and `expiresAt`.
- **impact:** Unauthenticated discovery of which public Kommo subdomains are linked to CoachPro, account IDs, and token expiry — useful targeting data for revoke DoS and widget abuse. Empty query leaks a live tenant subdomain/account_id.
- **attack_path:**
  1. Attacker `GET /api/integrations/kommo/oauth/status` with no query → observe a real `subdomain` / `account_id`.
  2. Attacker enumerates likely company subdomains via `?subdomain=acme` and records `connected: true`.
  3. Use results to aim known revoke / widget attacks at confirmed tenants.
- **evidence:**
  - `server/src/index.ts:383-397` / `553-567` (unauthenticated handlers)
  - `server/src/kommo-oauth-service.ts:273-281` (filters applied only when present; else global latest row)
- **remediation:** Require JWT; bind status to the caller’s workspace installations only. Never run an unfiltered installations query.
- **why_not_duplicate:** Known #3 is unauthenticated **revoke**. This is read-only recon on a different endpoint (status), including an unfiltered “latest installation” leak.

---

## 5. Kanban AI stage suggestion is an unmetered LLM spend path

- **severity:** medium
- **location:** `server/src/kanban/ai-stage-suggestion-service.ts`
- **description:** `POST /api/kanban/ai/stage-suggestions/analyze` (authenticated) calls `generateAnalysisJson` with attacker-controlled `messages` / `criteriaContext` and never calls `getPlanAndUsage` or `incrementAnalysisUsage`.
- **impact:** Any registered user with a lead can burn platform OpenAI/Gemini quota without plan or analysis credits.
- **attack_path:**
  1. Attacker registers, ensures a kanban pipeline/lead (`POST /api/kanban/pipeline/ensure`, create lead).
  2. Attacker repeatedly `POST /api/kanban/ai/stage-suggestions/analyze` with large `messages` arrays.
  3. Each call invokes `generateAnalysisJson` on server API keys with no usage decrement.
- **evidence:**
  - `server/src/kanban/kanban-routes.ts:215-247`
  - `server/src/kanban/ai-stage-suggestion-service.ts:105-109` (LLM call, no metering)
- **remediation:** Gate on active plan / remaining credits; call `incrementAnalysisUsage` (or a dedicated LLM quota); rate-limit.
- **why_not_duplicate:** Known #15 names only `/api/llm/generate-json` and `/api/llm/generate-text`. This is a separate product route with the same billing-bypass class of impact.

---

## 6. Kanban automation-policy upsert allows `user_id` overwrite via mass assignment

- **severity:** medium
- **location:** `server/src/kanban/kanban-routes.ts`
- **description:** `PATCH /api/kanban/ai/automation-policies` spreads `req.body` (minus stage IDs) into `upsertPolicy`. On insert, `...params.updates` is applied **after** `user_id: params.userId`, so a client-supplied `user_id` overwrites the policy owner. An authenticated user can create `automation_policies` rows attributed to another UUID (and set `mode: "fully_auto"`).
- **impact:** Cross-tenant (or cross-user) policy injection. If the attacker also knows victim stage UUIDs, victim AI transitions can auto-apply without the victim configuring automation — pipeline sabotage.
- **attack_path:**
  1. Attacker authenticates and learns or guesses victim `user_id` and stage UUIDs (e.g. prior membership, logs, or other leaks).
  2. Attacker `PATCH /api/kanban/ai/automation-policies` with  
     `{ fromStageId, toStageId, user_id: "<victim>", mode: "fully_auto", min_confidence_threshold: 0 }`.
  3. Insert persists `user_id=<victim>`; later victim suggestions for that transition may auto-move leads.
- **evidence:**
  - `server/src/kanban/kanban-routes.ts:413-422` (unvalidated `...updates` from body)
  - `server/src/kanban/stage-transition-policy-service.ts:185-192` (`user_id` then `...params.updates`)
- **remediation:** Pass an allowlisted updates object only (`mode`, thresholds, flags). Never spread raw `req.body`. Set `user_id` only from the authenticated workspace owner and never from the client.
- **why_not_duplicate:** Not among the 17 known items; kanban policy authZ was not previously reported.

---

## Checked clean (no new MEDIUM+ chain in scope)

| Area | Notes |
|------|--------|
| Stripe webhook | Requires `stripe-signature` + raw body; secrets mandatory (`stripe-webhook.ts:149-177`) |
| Widget session refresh | Needs a valid Supabase refresh token; no tenant override |
| Widget team bootstrap / mappings | JWT required; mappings filtered to workspace members (still inherits known #6/#8 when those paths are used) |
| Instance CRUD (`instance-routes`) | Auth + workspace permission checks |
| Dashboard share generate/revoke/stats | Auth OK; public embed IDOR already known (#2) |
| OAuth `return_url` | Stored in signed state but unused in callback (no open redirect) |
| Media storage helpers | Path segments partially sanitized; unauth media route already known (#1) |
| Health | Non-sensitive |
| `claim-pending` / checkout | Prices server-side; pending claim bound to JWT email |
