import { z } from 'zod/v3'
import { ActionSchema, CommonSchemas, type ComponentApi } from '@a2ui/web_core/v1_0'

/**
 * The STS components an AI can put in a Messages chat with A2UI, on top of the A2UI basic
 * catalog (Text, Row, Column, Card, Button…). This file is only their API: names and props,
 * shared by the server (which checks what the AI drew) and the browser (which renders it with the
 * app's own React components in a2uiCatalog.tsx). A2UI is built on zod 3, so these schemas use
 * zod's v3 API.
 */

export const STS_CATALOG_ID = 'https://sts-ai.app/a2ui/catalogs/messages/v1.json'

// Widened: A2UI's schema types are deep enough to stall the TypeScript checker when composed.
const dynamicString = CommonSchemas.DynamicString as unknown as z.ZodTypeAny
const actionSchema = ActionSchema as unknown as z.ZodTypeAny
// A2UI's binder knows a prop's kind by its "REF:#/$defs/<kind>|" description: keep it in front.
const text = (description: string) => dynamicString.describe(`REF:#/$defs/DynamicString|${description}`)
const optionalText = (description: string) => text(description).optional()
const action = (description: string) => actionSchema.describe(`REF:#/$defs/Action|${description}`)
/** Our zod v3 types and A2UI's own zod 3 copy are separate declarations: cast across once, here. */
const asApiSchema = (schema: z.ZodTypeAny) => schema as unknown as ComponentApi['schema']

/** One number that matters, e.g. "Leads waiting · 4". */
export const StatApi: ComponentApi = {
  name: 'Stat',
  schema: asApiSchema(
    z.object({
      label: text('What is counted, e.g. "Waiting for a reply".'),
      value: text('The number or amount, as text, e.g. "4" or "$1,250".'),
      hint: optionalText('One short line under it, e.g. "2 since yesterday".'),
      tone: z.enum(['neutral', 'good', 'warn', 'bad']).optional().describe('Colour of the value.'),
    })
    .strict()),
}

/** A person (a lead or a customer) with what is going on with them. */
export const PersonApi: ComponentApi = {
  name: 'Person',
  schema: asApiSchema(
    z.object({
      name: text('Their name.'),
      detail: optionalText('One line: what they asked, where, when. E.g. "Asked about the price · WhatsApp · 2h".'),
      status: optionalText('A short tag, e.g. "waiting", "new", "paid".'),
      action: action('What a click does, e.g. {"event":{"name":"ask","context":{"text":"/ai draft a reply to Rahim"}}}.').optional(),
    })
    .strict()),
}

/** A project, offer or product with its link. */
export const OfferApi: ComponentApi = {
  name: 'Offer',
  schema: asApiSchema(
    z.object({
      title: text('The project or offer title.'),
      subtitle: optionalText('When it is and what it costs, e.g. "Nov 27 · 6:42 PM UTC · $150".'),
      url: optionalText('Its public page (https).'),
    })
    .strict()),
}

/** An Instagram comment-to-DM campaign (OpenReply) and how it is doing. */
export const CampaignApi: ComponentApi = {
  name: 'Campaign',
  schema: asApiSchema(
    z.object({
      name: text('Campaign name.'),
      keyword: optionalText('The comment keyword, e.g. "WEBINAR".'),
      status: optionalText('"on" or "off".'),
      sends: optionalText('DMs sent: the number only, e.g. "12".'),
      clicks: optionalText('Link clicks: the number only, e.g. "3".'),
      action: action('What a click on the card does, e.g. {"event":{"name":"ask","context":{"text":"/openreply stats for WEBINAR"}}}.').optional(),
    })
    .strict()),
}

export const STS_COMPONENT_APIS: ComponentApi[] = [StatApi, PersonApi, OfferApi, CampaignApi]

/**
 * What the AI is told about drawing UI. Short on purpose: the components, their props, and the
 * two actions a button can take.
 */
export const SHOW_UI_GUIDE = [
  'show_ui draws UI in the chat with A2UI v1.0. Use it when a picture beats text: several people, numbers side by side, offers, campaigns, or choices to click. Still write a short text answer.',
  'components: a flat JSON array. Each item has a unique "id" and a "component" name; one item has id "root". Children are referenced by id, and every item must be reached from root through "children" or "child" (a Button and its Text too), or it is not drawn.',
  'Put Stats side by side in a Row. To give an item a button, wrap them: Column {children:[item, button]}.',
  'Layout: Column {children:[ids]}, Row {children:[ids], justify?, align?}, Card {child:id}, List {children:[ids]}, Divider {}.',
  'Content: Text {text, variant?: "caption"|"body"} (simple Markdown allowed), Image {url}.',
  'Button {child: id of a Text, variant?: "primary"|"default"|"borderless", action}. action is {"event":{"name":"ask","context":{"text":"what to send next, e.g. /ai draft a reply to Rahim"}}} to send a message for the owner, or {"event":{"name":"open","context":{"url":"/lead or https://…"}}} to open a page.',
  'STS components: Stat {label, value, hint?, tone?: "neutral"|"good"|"warn"|"bad"}; Person {name, detail?, status?, action?}; Offer {title, subtitle?, url?}; Campaign {name, keyword?, status?, sends?, clicks?, action?}. Person is only for people; a campaign is always a Campaign.',
  'All text values are plain strings. Use only real data from tools or the context; never invent people, numbers or links.',
  'Example: [{"id":"root","component":"Column","children":["s","p1"]},{"id":"s","component":"Stat","label":"Waiting for a reply","value":"2"},{"id":"p1","component":"Person","name":"Rahim","detail":"Asked about the price · WhatsApp · 2h","status":"waiting"}]',
].join('\n')
