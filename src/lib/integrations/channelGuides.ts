import type { PromptTabId } from '@/components/ui/dev-tool-landing-page'

/**
 * Words for the channel pages (Integrations → Channels) in the same shape as the partner and lead
 * source pages: a three-step walkthrough, and for each step the steps to copy. Channels are hosted
 * accounts (Telegram, Twilio, Kapso, an email service), so there is nothing to install
 * and each step is one "Steps" text. The step text names the cards on the page, so it stays in sync.
 */

export type ChannelKind = 'telegram' | 'phone' | 'whatsapp' | 'email'

type ChannelStep = {
  title: string
  /** One line beside the step number in the walkthrough. */
  walkthrough: string
  steps: string[]
}

export type ChannelGuide = {
  label: string
  heroDescription: string
  featuresDescription: string
  steps: [ChannelStep, ChannelStep, ChannelStep]
}

export const CHANNEL_GUIDES: Record<ChannelKind, ChannelGuide> = {
  telegram: {
    label: 'Telegram',
    heroDescription:
      'Click a walkthrough step, then copy the steps. Step 1 makes your own bot. Step 2 picks the chat alerts go to. Step 3 sends a test alert. It’s free: you use your own bot.',
    featuresDescription:
      'Buyer chats show up in Telegram, on your phone or in a team group. Reply to an alert and your answer goes straight into the buyer’s chat; the AI waits while you talk.',
    steps: [
      {
        title: 'Make a bot',
        walkthrough: 'Make a bot with @BotFather and paste its token into Your bot.',
        steps: [
          'Open Telegram and search for @BotFather (it has a blue tick).',
          'Send /newbot, pick a name, then a username that ends in "bot".',
          'BotFather replies with a token like 123456789:AA…. Copy it.',
          'Paste it into Your bot on this page and press Connect. Never share the token anywhere else.',
        ],
      },
      {
        title: 'Pick where alerts go',
        walkthrough: 'Add the bot to your team group, or use a private chat with it.',
        steps: [
          'Under Where alerts go, press Add to a group or Use a private chat.',
          'Telegram opens: pick the group (or press Start) and confirm.',
          'This page updates by itself once the chat is linked.',
        ],
      },
      {
        title: 'Send a test',
        walkthrough: 'Send a test alert, then reply to it from Telegram.',
        steps: [
          'Under What you’ll get, keep Alerts on and press Send a test.',
          'Check Telegram: the test arrives from your bot.',
          'From now on, reply to an alert (swipe it, or tap Reply) to answer the buyer.',
        ],
      },
    ],
  },
  phone: {
    label: 'Phone',
    heroDescription:
      'Click a walkthrough step, then copy the steps. Step 1 signs in to Twilio. Step 2 picks your number. Step 3 calls it to hear your Voice AI pick up. Twilio bills the call minutes to your account.',
    featuresDescription:
      'Calls to your own Twilio number reach your Voice AI, with the same assistant, voice and knowledge as on your website. Disconnect any time to put the number back.',
    steps: [
      {
        title: 'Sign in to Twilio',
        walkthrough: 'Copy your Account SID and Auth Token from the Twilio console.',
        steps: [
          'Open https://console.twilio.com and sign in (or sign up).',
          'On the home page, copy the Account SID (starts with AC) and the Auth Token.',
          'Paste both into Twilio account and press Find my numbers.',
        ],
      },
      {
        title: 'Pick the number',
        walkthrough: 'Pick the number your Voice AI answers, then connect it.',
        steps: [
          'Your Twilio numbers show under Your number.',
          'No number yet? Buy one in Twilio → Phone Numbers → Buy a number, then press Find my numbers again.',
          'Pick one and press Connect this number. Its old call settings come back when you disconnect.',
        ],
      },
      {
        title: 'Call it',
        walkthrough: 'Call your number from your phone to hear your assistant.',
        steps: [
          'Call your number from any phone.',
          'Your Voice AI picks up with the assistant set in Services → Voice AI.',
          'The transcript is saved with your other voice calls.',
        ],
      },
    ],
  },
  whatsapp: {
    label: 'WhatsApp',
    heroDescription:
      'Click a walkthrough step, then copy the steps, or paste them into Claude Code or your terminal: they hold the exact commands. Step 1 gets your Kapso key and Phone number ID. Step 2 connects them here and sets up the webhook for you. Step 3 tries it.',
    featuresDescription:
      'Customers message your own WhatsApp number and your Chat AI answers them. Businesses can reply freely for 24 hours after the customer writes; after that only approved templates. Kapso’s free plan covers 2,000 messages a month, and Meta may charge per message too.',
    steps: [
      {
        title: 'Set up Kapso',
        walkthrough: 'Connect your number in Kapso, make an API key, and find the Phone number ID.',
        steps: [
          'Sign up at https://kapso.ai, create a project and connect your WhatsApp number (Kapso walks you through Meta).',
          'In the Kapso project, make an API key and keep it private (never paste it into a chat).',
          'Find the Phone number ID (a long ID, not your phone number). In a terminal run: printf "Kapso API key: "; read -rs KAPSO_KEY; echo; curl -s https://api.kapso.ai/platform/v1/whatsapp/phone_numbers -H "X-API-Key: $KAPSO_KEY" | grep -oE \'"(phone_number_id|display_phone_number|kind)":"[^"]*"\'',
          'Use the phone_number_id next to your own number (kind "production"), not the Kapso sandbox number.',
        ],
      },
      {
        title: 'Connect',
        walkthrough: 'Make a webhook secret, then paste the key, ID and secret into Your Kapso project.',
        steps: [
          'Make a webhook secret in a terminal: openssl rand -hex 32',
          'Here in sts-ai, under Your Kapso project, paste the Kapso API key, the Phone number ID and the secret, then press Connect.',
          'Connect checks the key and puts the webhook on your number in Kapso for you. It says "Messages come in" when that worked.',
        ],
      },
      {
        title: 'Try it',
        walkthrough: 'Message your number from another phone; reply from your phone to take a chat over.',
        steps: [
          'From another phone, send your number a WhatsApp message: the AI answers, the chat shows in Messages, and Last message received updates here.',
          'Reply from the WhatsApp app on your phone: that chat is yours, and the AI stays quiet in it. After 30 minutes without a reply from you, the AI answers again when they write.',
          'To pause the AI everywhere for a while, use the dot at the top of the STS button.',
          'If Connect said the webhook was not set, press Test connection to try again.',
        ],
      },
    ],
  },
  email: {
    label: 'Email',
    heroDescription:
      'Click a walkthrough step, then copy the steps. Step 1 picks your email service and gets its details. Step 2 connects it. Step 3 sends a test and turns on replies by email.',
    featuresDescription:
      'Send from your own address. Emails to leads from Messages, form answers, callback requests, review requests, project welcomes and reminders all use this one account.',
    steps: [
      {
        title: 'Pick your service',
        walkthrough: 'Pick your email service under Your email service and get its details.',
        steps: [
          'Under Your email service, pick Gmail, Zoho Mail, Brevo, Resend or Other.',
          'Open the links under it to get an app password (Gmail, Zoho) or an API key (Brevo, Resend).',
          'Keep the password or key ready. Paste it only into this page.',
        ],
      },
      {
        title: 'Connect',
        walkthrough: 'Fill in the details and press Connect email.',
        steps: [
          'Paste the password or API key, and the address to send from.',
          'Add a sender name, such as your business name.',
          'Press Connect email. sts-ai checks the login before it saves; nothing is sent.',
        ],
      },
      {
        title: 'Test and replies',
        walkthrough: 'Send a test, then turn on replies by email (with Resend).',
        steps: [
          'Under Sending from, press Send test email and check your inbox.',
          'With Resend, turn on Receiving for your domain and add the webhook under Replies by email.',
          'People’s email replies are then answered by the project’s AI about two minutes later.',
        ],
      },
    ],
  },
}

export type ChannelPrompt = { id: PromptTabId; label: string; fileName: string; text: string }

/** The copyable text for each walkthrough step (1–3): one "Steps" tab each. */
export function channelPrompts(kind: ChannelKind): Record<number, ChannelPrompt[]> {
  const guide = CHANNEL_GUIDES[kind]
  return Object.fromEntries(
    guide.steps.map((step, index) => [
      index + 1,
      [
        {
          id: 'universal' as const,
          label: 'Steps',
          fileName: `${index + 1}-${kind}.md`,
          text: [`# ${guide.label} · Step ${index + 1}: ${step.title}`, '', ...step.steps.map((line, n) => `${n + 1}. ${line}`)].join('\n'),
        },
      ],
    ]),
  )
}
