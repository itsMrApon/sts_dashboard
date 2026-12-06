-- One assistant per service. 20261212110000_reset_assistants left every business with one main
-- assistant that ran Chat AI, Voice AI, Form and Tour at once. Each service that runs on a shared
-- (classic, service-less) assistant now gets its own assistant, made for that service only and
-- started from the shared one's prompt and engine. The main assistant stays as the business room
-- (its roomName is the business's public address for the SDK, Messages, WhatsApp and email) but no
-- longer runs a website service. Service behaviour (greeting, questions…) stays on the service row,
-- which getBusinessServices already falls back to, so nothing the creator set up changes.

CREATE TEMP TABLE "_Split" AS
SELECT
  sc."id" AS "serviceConfigId",
  gen_random_uuid() AS "agentId",
  CASE sc."kind"::text WHEN 'CHAT' THEN 'chat' WHEN 'SPEAK' THEN 'voice' WHEN 'FORM' THEN 'form' ELSE 'tour' END AS "service",
  CASE sc."kind"::text WHEN 'CHAT' THEN 'Chat AI' WHEN 'SPEAK' THEN 'Voice AI' WHEN 'FORM' THEN 'Form' ELSE 'Tour' END AS "label",
  CASE sc."kind"::text
    WHEN 'CHAT' THEN 'You answer visitors in the chat box on the website.'
    WHEN 'SPEAK' THEN 'You talk with callers in real time. Keep each turn short and easy to follow by ear.'
    WHEN 'FORM' THEN 'You run the lead form on the website: ask one question at a time and keep it friendly.'
    ELSE 'You guide visitors through a tour of the website, one step at a time.'
  END AS "role",
  t."name" AS "business",
  t."userId" AS "userId",
  a."systemPrompt", a."firstMessage", a."language",
  a."llmProvider", a."llmModel", a."voiceProvider", a."voiceModel"
FROM "ServiceConfig" sc
JOIN "Tenant" t ON t."id" = sc."workspaceId"
JOIN "LiveKitAgent" a ON a."id"::text = sc."config"::jsonb ->> 'agentId'
WHERE a."service" IS NULL;

INSERT INTO "LiveKitAgent" (
  "id", "name", "roomName", "firstMessage", "systemPrompt", "language",
  "voiceModel", "voiceProvider", "llmModel", "llmProvider",
  "service", "serviceSettings", "userId", "createdAt", "updatedAt"
)
SELECT
  s."agentId",
  left(s."business", 200) || ' ' || s."label",
  'room-' || s."service" || '-' || substr(md5(random()::text || s."agentId"::text), 1, 8),
  CASE s."service"
    WHEN 'form' THEN 'Hi! A few quick questions and ' || s."business" || ' will get back to you.'
    WHEN 'tour' THEN 'Hi! Let me show you around ' || s."business" || '.'
    ELSE s."firstMessage"
  END,
  trim(both chr(10) from coalesce(s."systemPrompt", '') || chr(10) || s."role"),
  s."language",
  s."voiceModel", s."voiceProvider", s."llmModel", s."llmProvider",
  s."service", '{}'::jsonb, s."userId", now(), now()
FROM "_Split" s;

UPDATE "ServiceConfig" sc
SET "config" = jsonb_set(sc."config"::jsonb, '{agentId}', to_jsonb(s."agentId"::text)),
    "updatedAt" = now()
FROM "_Split" s
WHERE sc."id" = s."serviceConfigId";

-- Projects never pick an assistant: chat is answered by the Chat AI assistant and calls by the
-- Voice AI assistant, in the business room, so every project chat lands in Messages.
UPDATE "Webinar" SET "livekitAgentId" = NULL WHERE "livekitAgentId" IS NOT NULL;

DROP TABLE "_Split";
