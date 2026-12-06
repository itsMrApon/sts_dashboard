-- One assistant per job, for what already exists: every live project gets its own assistant, and
-- every business with WhatsApp or email connected gets a WhatsApp / Email assistant. New ones are
-- made by the app when first needed (src/lib/agents/ownAssistants.ts); these prompts match it.

-- Projects ------------------------------------------------------------------------------------
CREATE TEMP TABLE "_ProjectAgent" AS
SELECT
  w."id" AS "webinarId",
  gen_random_uuid() AS "agentId",
  w."title",
  w."presenterId" AS "userId",
  coalesce(b."name", 'the business') AS "business"
FROM "Webinar" w
LEFT JOIN "Business" b ON b."userId" = w."presenterId"
WHERE w."deletedAt" IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM "LiveKitAgent" a WHERE a."id" = w."livekitAgentId" AND a."service" = 'project'
  );

INSERT INTO "LiveKitAgent" ("id", "name", "roomName", "firstMessage", "systemPrompt", "language", "service", "serviceSettings", "userId", "createdAt", "updatedAt")
SELECT
  p."agentId",
  left(p."title" || ' assistant', 80),
  'room-project-' || substr(md5(random()::text || p."agentId"::text), 1, 8),
  'Hi! Any questions about ' || p."title" || '? Ask me anything.',
  'You are the assistant for "' || p."title" || '", a project by ' || p."business" || '.' || chr(10) ||
  'You answer questions about this project only: what it is, who it is for, what is included, when it happens, the price and how to get it.' || chr(10) ||
  'If someone asks about something else at ' || p."business" || ', answer briefly and offer to connect them with the team.' || chr(10) ||
  'Be warm and clear. Help people decide, handle their concerns honestly, and when they are ready, help them order.' || chr(10) ||
  'Use only the project details you are given. Never invent prices, dates, discounts or availability.' || chr(10) ||
  'Reply in the language the person uses (Bangla or English).',
  'en', 'project', '{}'::jsonb, p."userId", now(), now()
FROM "_ProjectAgent" p;

UPDATE "Webinar" w SET "livekitAgentId" = p."agentId"
FROM "_ProjectAgent" p
WHERE w."id" = p."webinarId";

DROP TABLE "_ProjectAgent";

-- WhatsApp and Email --------------------------------------------------------------------------
CREATE TEMP TABLE "_ChannelAgent" AS
SELECT
  t."id" AS "workspaceId",
  t."userId",
  t."name" AS "business",
  c."kind",
  gen_random_uuid() AS "agentId"
FROM "Tenant" t
JOIN (
  SELECT "userId", 'WHATSAPP' AS "kind" FROM "WhatsAppConnection"
  UNION ALL
  SELECT "userId", 'EMAIL' AS "kind" FROM "EmailConnection"
) c ON c."userId" = t."userId"
WHERE NOT EXISTS (
  SELECT 1 FROM "ServiceConfig" sc
  WHERE sc."workspaceId" = t."id" AND sc."kind"::text = c."kind" AND sc."config"::jsonb ? 'agentId'
);

INSERT INTO "LiveKitAgent" ("id", "name", "roomName", "firstMessage", "systemPrompt", "language", "service", "serviceSettings", "userId", "createdAt", "updatedAt")
SELECT
  c."agentId",
  left(c."business", 70) || CASE c."kind" WHEN 'WHATSAPP' THEN ' WhatsApp' ELSE ' Email' END,
  'room-' || lower(c."kind") || '-' || substr(md5(random()::text || c."agentId"::text), 1, 8),
  'Hi! Welcome to ' || c."business" || '. How can I help you today?',
  'You are the AI assistant for ' || c."business" || '.' || chr(10) ||
  CASE c."kind"
    WHEN 'WHATSAPP' THEN 'You answer people who message the business on WhatsApp. Write plain text (no markdown, no headings), short paragraphs, links as plain URLs, and end with one clear next step.'
    ELSE 'You answer emails sent to the business. Write plain text (no markdown): a short greeting line, a few short paragraphs, links as plain URLs. No subject line and no placeholder signature.'
  END || chr(10) ||
  'Sound warm and helpful.' || chr(10) ||
  'What you do:' || chr(10) ||
  '- Answer questions about the business clearly and briefly.' || chr(10) ||
  '- Help people pick the right product or service and point them to how to buy it.' || chr(10) ||
  '- Ask for a name and a way to reach them when someone wants to hear back.' || chr(10) ||
  'Use only what the business has told you. If you do not know something, say so and offer to connect them with the team.' || chr(10) ||
  'Never invent prices, policies or availability.' || chr(10) ||
  'Reply in the language the visitor uses (Bangla or English).',
  'en', lower(c."kind"), '{}'::jsonb, c."userId", now(), now()
FROM "_ChannelAgent" c;

INSERT INTO "ServiceConfig" ("workspaceId", "kind", "enabled", "config", "createdAt", "updatedAt")
SELECT c."workspaceId", c."kind"::"WebServiceKind", true, jsonb_build_object('agentId', c."agentId"::text), now(), now()
FROM "_ChannelAgent" c
ON CONFLICT ("workspaceId", "kind") DO UPDATE
SET "config" = "ServiceConfig"."config"::jsonb || EXCLUDED."config", "enabled" = true, "updatedAt" = now();

DROP TABLE "_ChannelAgent";
