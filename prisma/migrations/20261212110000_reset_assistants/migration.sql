-- Fresh start for assistants (Meridian plan). Every business keeps one assistant: its main one,
-- which is also its business room (the website SDK, Messages and Chat find the business through
-- its roomName). Its old prompt, first message and settings go back to a short default; what it
-- knows comes from the Brain at reply time. Every other assistant is deleted, and whatever pointed
-- at one now uses the main assistant (website services) or the business room (projects).

-- The main assistant of each business: the primary link of its publish profile.
CREATE TEMP TABLE "_MainAgent" AS
SELECT DISTINCT ON (t."id")
  t."id" AS "workspaceId",
  t."userId" AS "userId",
  t."name" AS "business",
  ba."agentId" AS "agentId"
FROM "Tenant" t
JOIN "BusinessAgent" ba ON ba."businessId" = t."businessId" AND ba."isPrimary" = true
JOIN "LiveKitAgent" a ON a."id" = ba."agentId"
ORDER BY t."id", ba."createdAt" ASC;

-- Website services that had an assistant now run on the main one (their switch is unchanged).
UPDATE "ServiceConfig" sc
SET "config" = jsonb_set(sc."config"::jsonb, '{agentId}', to_jsonb(m."agentId"::text)),
    "updatedAt" = now()
FROM "_MainAgent" m
WHERE sc."workspaceId" = m."workspaceId"
  AND sc."config"::jsonb ? 'agentId';

UPDATE "ServiceConfig" sc
SET "config" = sc."config"::jsonb - 'agentId',
    "updatedAt" = now()
WHERE sc."config"::jsonb ? 'agentId'
  AND sc."workspaceId" NOT IN (SELECT "workspaceId" FROM "_MainAgent");

-- Projects: no own assistant, so their AI room runs in the business room.
UPDATE "Webinar" SET "livekitAgentId" = NULL WHERE "livekitAgentId" IS NOT NULL;

-- Lead calling: drop picks of assistants that are going away.
UPDATE "CallIntelLead" SET "selectedAgentId" = NULL
WHERE "selectedAgentId" IS NOT NULL AND "selectedAgentId" NOT IN (SELECT "agentId" FROM "_MainAgent");
UPDATE "CallIntelSettings" SET "defaultAgentId" = NULL
WHERE "defaultAgentId" IS NOT NULL AND "defaultAgentId" NOT IN (SELECT "agentId" FROM "_MainAgent");

-- Every other assistant goes (their BusinessAgent links cascade).
DELETE FROM "LiveKitAgent" WHERE "id" NOT IN (SELECT "agentId" FROM "_MainAgent");

-- The main assistant starts over: a short persona; the Brain supplies the facts.
UPDATE "LiveKitAgent" a
SET "name" = left(m."business", 240) || ' AI',
    "systemPrompt" = 'You are the AI assistant for ' || m."business" || '.' || chr(10) ||
      'Answer questions about the business, its services and products clearly and briefly, using only what the business has told you.' || chr(10) ||
      'Be warm and professional. If you do not know something, say so and offer to connect the visitor with the team.' || chr(10) ||
      'Never invent prices, policies or availability. Reply in the language the visitor uses (Bangla or English).',
    "firstMessage" = 'Hi! Welcome to ' || m."business" || '. How can I help you today?',
    "language" = 'en',
    "service" = NULL,
    "serviceSettings" = '{}'::jsonb,
    "userId" = m."userId",
    "updatedAt" = now()
FROM "_MainAgent" m
WHERE a."id" = m."agentId";

DROP TABLE "_MainAgent";
