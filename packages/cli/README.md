# @sts-ai/cli

One command connects **your AI agent** (Claude Code, Antigravity, Codex or Cursor) and **your
website** to sts-ai. Run it inside your website's folder:

```bash
npx @sts-ai/cli init
```

It asks what to connect (your AI agent, this website, or both), opens sts-ai in your browser once
to approve, and does the rest.

## Your AI agent

The agent gets an MCP server called `sts-ai`:

- **Claude Code**: `claude mcp add --scope user` (your private `~/.claude.json`, all projects).
- **Codex**: `[mcp_servers.sts-ai]` in `~/.codex/config.toml`.
- **Cursor**: `"sts-ai"` in `~/.cursor/mcp.json`.
- **Antigravity**: `"sts-ai"` in `~/.gemini/config/mcp_config.json` (app, IDE and CLI).

Run inside your website folder, Claude Code and Antigravity also get a short `sts-ai` skill in the
project (`.claude/skills/sts-ai/` or `.agents/skills/sts-ai/`, no secrets) so *"Set up my sts-ai
website tour"* just works.

Restart the agent and ask: *"Read my sts-ai business brain and summarise my business."* Then copy
any prompt from **sts-ai → Social** into it.

What it can do from there:

- **Business**: read your business brain, offers, reviews, answers and open questions; add
  answers and update your business description.
- **Social**: search the library and get any card's full brief.
- **Integrations**: see your connections and use your partner apps (n8n, Medusa, ERPNext, OpenSEO,
  OpenReply, custom MCP). New connections and n8n imports wait for your OK in **Lead → Approval**.
- **Services**: see your website services and turn Chat AI, Voice AI or the Form on or off.
- **Leads and Messages**: list leads, read conversations and write drafts. You always click Send.

It never sees payments or customers' contact details.

## Your website

In a Next.js, Nuxt or Vite + React project, `init`:

1. Makes your website's key in sts-ai and allows your address (and `localhost` for development).
   Nothing to copy. If your business already has a key on another site, it asks before making a
   new one.
2. Installs [`@sts-ai/sdk`](https://www.npmjs.com/package/@sts-ai/sdk) with your package manager.
3. Wires it in: Next.js `.env.local` + `<StsProvider>` in your layout, Nuxt
   `plugins/sts-ai.client.ts`, Vite `.env.local` + `<StsProvider>` in `src/main.tsx`.

Then your designer builds your own chat box, voice orb, form or scroll tour with the SDK; which
services are on is switched in **sts-ai → Services**.

## Your website tour

```bash
npx @sts-ai/cli website
```

Run it in your website folder. It asks:

1. **Your website addresses**: one or more (the live domain, www, a staging copy). New ones are added
   to your website key; none are removed.
2. **Where to read your pages**: your running dev server (reads exactly what visitors see) or your
   GitHub repo (reads the words written in the code; a private repo is read from this folder).
3. **Which pages**: you pick from your routes. Nothing is picked for you.

For each page it finds the tour sections (`data-sts-step="<name>"`). A page with none gets them
added to its `<section>` elements in your code, after you say yes (files are backed up once as
`*.bak-sts-ai`). Your Tour assistant then writes a greeting, a line for each section and a "welcome
back" line, and prints them. New pages start **off**; it asks before turning them on (that also
records the voice).

Every question has an option, so an AI agent or a script can run it without questions:

```bash
npx --yes @sts-ai/cli@1 website --site https://you.com,https://www.you.com --from local --pages /,/pricing --write
```

| Option | |
|---|---|
| `--site <a,b>` | Website addresses to add. |
| `--from <local\|github>` | Read pages from the dev server (default) or the repo. |
| `--dev-url <url>` | Dev server address (default `http://localhost:<your dev port>`). |
| `--repo <url>` / `--branch <name>` | The GitHub repo (default: this folder's git remote). |
| `--pages </,/pricing>` | Pages to write. Required with `--write`. |
| `--no-tag` | Never add `data-sts-step` to your code. |
| `--replace` | Rewrite pages already in the tour. |
| `--on` | Turn the written pages on (records the voice). |
| `--write` | No questions at all. |

The same steps are tools for your AI agent (`list_tour_pages`, `build_tour_page`,
`set_tour_page_on`, `add_website_addresses`), so Claude Code or Antigravity can do it with you in chat.

## Your assistants

```bash
npx @sts-ai/cli assistant          # pick one
npx @sts-ai/cli assistant <id>     # the id is in sts-ai → AI Agents → Connect → Terminal
```

Edit the prompt (in your `$EDITOR`), first message or language. Changes wait for your OK in sts-ai →
Notifications, like your agent's (**Always allow** there skips it next time).

## Instagram comment-to-DM (OpenReply)

[OpenReply](https://github.com/diwennee/openreply) is open-source comment-to-DM for Instagram
(someone comments `PRICE`, they get a DM with your link). It runs on your own Docker:

```bash
npx @sts-ai/cli openreply
```

It checks Docker, downloads OpenReply into `./openreply` (or reuses it there), serves it on port
3040, writes its `.env` (your public https address, the one email allowed to sign in, how it emails
sign-in links, and new secrets only where none are set, so a re-run never breaks saved Instagram
logins), connects your AI agent to your business brain, and starts it with Docker Compose.

Then:

1. Point your public https address (a Cloudflare Tunnel or a domain) at `http://localhost:3040`
   and sign in.
2. In OpenReply → Settings, connect Instagram (Zernio, or your own Meta app).
3. In OpenReply → API & MCP, make a service key and paste the MCP address
   (`https://<your address>/api/mcp`) and the key in sts-ai → Integrations → Partner apps →
   OpenReply. `/openreply` in chat then shows your campaigns and their stats.
4. Ask your agent to write a campaign for each offer from your business brain. OpenReply's API is
   read-only, so the campaigns are made in its dashboard.

Without questions: `npx --yes @sts-ai/cli@1 openreply --public-url https://openreply.you.com
--email you@you.com --write`, with `OPENREPLY_RESEND_API_KEY` (or `OPENREPLY_EMAIL_SERVER`) and
`OPENREPLY_EMAIL_FROM` set in the environment.

## Without questions

For prompts an agent runs, or a copied command:

```bash
npx --yes @sts-ai/cli@1 init --client claude --write                            # AI agent
npx --yes @sts-ai/cli@1 init --client claude --site https://your-site.com --write  # agent + website
npx --yes @sts-ai/cli@1 init --no-agent --site https://your-site.com --write       # website only
```

| Option | |
|---|---|
| `--client <claude\|antigravity\|codex\|cursor>` | Which agent (default claude). |
| `--site [url]` | Also set up the website in this folder; the url is where it runs. |
| `--no-agent` | Only the website. |
| `--write` | Do it without asking. Without it, a terminal asks; elsewhere it only shows the plan. |
| `--replace-key` | Make a new website key even if one is in use (the old site stops until updated). |
| `--relogin` | Approve again even if this computer is already connected. |
| `--no-browser` | Print the approval link instead of opening it. |
| `--url <url>` | Another sts-ai server (default `https://sudotechserve.com`, or `$STS_AI_URL`). |

`whoami` shows which business this computer is connected to; `logout` revokes the token.

The login token is saved in `~/.config/sts-ai/credentials.json` (readable only by you) and in the
agent's own user config. Files the CLI changes are backed up once as `*.bak-sts-ai`.
