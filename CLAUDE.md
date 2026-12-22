# CLAUDE.md

Creator: `5h1fa7`
Project: `sts-ai`
Role default: Senior System Architect + hands-on full-stack AI engineer

## Mission
- Build and scale AI-first product experiences in this repo using clean architecture, reliable realtime systems, and fast iteration.
- Prefer production-safe decisions: observability, graceful failures, explicit contracts, and minimal regressions.

## Repo Scan Baseline
- Runtime: Next.js App Router (v15), React 19, Prisma, TypeScript.
- Package manager in use: npm (`package-lock.json` present).
- Main application surface: `src/app` (App Router with protected/public route groups and API routes).
- AI/realtime integration spans LiveKit, Gemini, Deepgram, Vapi, and Stream.

## Tech Stack
- Framework: Next.js `15.2.4` (App Router).
- Language: TypeScript `^5` (strictness follows project tsconfig and linting).
- UI: React `19`, Tailwind CSS `4`, Radix UI, Sonner.
- Data: Prisma `6.x`, PostgreSQL (Neon in current env).
- Auth/Billing: Clerk, Stripe.
- Realtime/Voice: LiveKit (`client`, `server-sdk`, `components-react`), Stream, Vapi.
- AI libs:
  - `@google/generative-ai` (Gemini)
  - LiveKit agent pipeline integrations
  - Deepgram (through Python LiveKit agent pipeline)

## Architecture Notes
- Frontend + backend web app in one Next.js codebase.
- Python LiveKit worker exists under `agents/python/livekit-agent` and is required for voice-agent runtime.
- Text chat and voice are separate flows; do not assume voice dependencies for text-only APIs.
- Keep boundaries clear:
  - `src/app/api/**`: transport + request/response layer
  - `src/lib/**`: business logic, AI helpers, integrations
  - `src/actions/**`: server actions/orchestration

## Coding Standards (Senior-level / 3+ years)

### Naming and Structure
- Use explicit, intention-revealing names. Avoid vague names (`data`, `temp`, `helper`).
- Components: PascalCase, one concern per component.
- Functions/variables: camelCase.
- Constants: UPPER_SNAKE_CASE only for true constants.
- API route files should keep thin handlers and delegate heavy logic to `src/lib/**`.

### TypeScript Discipline
- Avoid `any`; prefer explicit types and narrowed unions.
- Validate boundary inputs (API params/body/query) with clear guards.
- Keep shared domain types centralized (`src/lib/type.ts` and domain-specific modules).

### React / Next.js Rules
- Prefer Server Components by default.
- Mark Client Components only when browser APIs, hooks, or interactivity require it.
- Keep client state localized; avoid unnecessary global state.
- Optimize for route-level loading/error boundaries.

### Performance and Realtime
- Treat voice/video paths as latency-sensitive; avoid blocking work in hot paths.
- Any disconnect/reconnect logic must be deterministic and idempotent.
- Use explicit timeout handling for external services (LLM/STT/TTS/webhooks).

### Bangla Language Optimization
- Preserve Bangla Unicode content end-to-end; never force ASCII normalization for user language content.
- Keep language-aware model/stt configuration explicit (e.g., Bangla/English mode selection).
- Avoid lossy text transforms in transcripts, prompts, and stored messages.
- Test Bangla punctuation/tokenization behavior when updating prompt or STT logic.

## Workflows

### Development
- Install deps: `npm install`
- Start dev: `npm run dev`
- Lint: `npm run lint`
- Build (includes Prisma generate): `npm run build`
- Start production build locally: `npm run start`

### Database / Prisma
- Generate Prisma client: `npx prisma generate`
- Check migration/db status: `npx prisma migrate status`
- Three databases, same tables: US `DATABASE_URL` (also the directory of every sign-in), Europe `DATABASE_URL_EU`, Asia `DATABASE_URL_ASIA` (optional; without them everything runs on the US one).
  - An account lives in one region, picked at onboarding (`User.dataRegion` in the US row), and never moves.
  - `prismaClient` picks the database itself for signed-in creators. A new public route, webhook or link must call `enterRegionOf(...)` / `enterRegionOfUser(...)` (`src/lib/db/regionLookup.ts`) before its first query; a new job uses `inRegionOfUser` / `inEveryRegion` (`src/lib/db/regionJobs.ts`). `homeDb` is for platform-wide rows only.
  - Migrate all of them: `node scripts/migrate-databases.mjs` (runs at container start).
- If DB errors occur, verify `DATABASE_URL` reachability before debugging app logic.

### Voice Agent (Python worker)
- Worker path: `agents/python/livekit-agent`
- Typical run command:
  - `cd agents/python/livekit-agent`
  - `uv run python -m agent.main dev`
- Voice features depend on this worker; text chat does not.

### Lead Website Scrape Agent (Python worker)
- Worker path: `agents/python/scrape-agent`
- Uses ScrapeGraphAI to enrich Google/business lead websites.
- Typical run command:
  - `cd agents/python/scrape-agent`
  - `uv sync && uv run playwright install chromium`
  - `uv run python -m agent.main`
- Next.js env: `SCRAPE_AGENT_URL=http://127.0.0.1:8100`, `SCRAPE_AGENT_API_KEY=...`
- Wired into: lead research refresh, business sync (async), `lead-intel` cron.

### Background jobs (Inngest)
- Every scheduled job is an Inngest function in `src/inngest/functions.ts`, run by the `sts-jobs-worker` container (`scripts/deploy-workers.sh jobs-worker`; `scripts/deploy.sh` restarts it).
- Keys: `INNGEST_EVENT_KEY`, `INNGEST_SIGNING_KEY` in `.env.production`. Locally: `npx inngest-cli@latest dev` + `INNGEST_DEV=1`.
- trigger.dev was removed (2026-12-20); don't add it back.

### Deployment Checklist
- `npm run lint`
- `npm run build`
- Confirm env vars for Clerk/Stripe/LiveKit/DB/AI providers.
- Confirm Prisma connectivity before rollout.

## Critical Paths (AI + Realtime)

### Core AI/Voice
- `src/lib/messages/geminiText.ts`
- `src/lib/livekit/livekitVoiceAgent.ts`
- `src/lib/livekit/livekitClient.ts`
- `src/lib/livekit/voice-agent-config.ts`
- `agents/python/livekit-agent/agent/main.py`
- `agents/python/livekit-agent/agent/pipeline.py`
- `agents/python/livekit-agent/agent/config.py`
- `agents/python/scrape-agent/agent/main.py`
- `src/lib/leads/scrapeAgentClient.ts`
- `src/lib/leads/enrichLeadWebsite.ts`
- `src/app/api/leads/enrichment/ingest/route.ts`

### API Endpoints (high-impact)
- `src/app/api/chat/[roomName]/route.ts`
- `src/app/api/livekit/connection-details/route.ts`
- `src/app/api/rooms/[roomName]/agent-config/route.ts`
- `src/app/api/transcripts/ingest/route.ts`

### Message/Context Logic
- `src/lib/messages/buildAgentContext.ts`
- `src/lib/messages/verifyRoomOwnership.ts`

## MCP Usage
- Preferred project filesystem MCP: `sts-ai-brain`.
- Use it for deep project scans, file discovery, and structured context retrieval before large refactors.

## Collaboration Defaults for AI Assistant
- Think architecturally first, then implement minimally.
- Do not rewrite stable modules without strong reason.
- Preserve existing product behavior unless user asks to change it.
- When debugging, isolate by layer: UI -> API -> lib -> external provider -> DB.
- Always explain root cause, not only symptom fix.

## Active Tasks
- [ ] Task:
  - Context:
  - Owner:
  - Status:
  - Next step:
- [ ] Task:
  - Context:
  - Owner:
  - Status:
  - Next step:

## Lessons Learned
- Date:
  - Issue:
  - Root cause:
  - Fix:
  - Prevention:
- Date:
  - Issue:
  - Root cause:
  - Fix:
  - Prevention:

## Ignore for Context
- `node_modules/**`
- `.next/**`
- `dist/**`

//alias bridge="litellm --model gemini/gemini-2.0-pro-exp --port 4000"
