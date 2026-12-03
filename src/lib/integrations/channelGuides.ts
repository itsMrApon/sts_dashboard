import type { PromptTabId } from '@/components/ui/dev-tool-landing-page'

/**
 * Words for the channel pages (Integrations → Channels) in the same shape as the partner and lead
 * source pages: a three-step walkthrough, and for each step the steps to copy. Channels are hosted
 * accounts (Telegram, Twilio, Kapso, Instagram, an email service), so there is nothing to install
 * and each step is one "Steps" text. The step text names the cards on the page, so it stays in sync.
 */

export type ChannelKind = 'telegram' | 'phone' | 'whatsapp' | 'instagram' | 'email'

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
      'Click a walkthrough step, then copy the steps. Step 1 sets up your Kapso project. Step 2 pastes its keys into Your Kapso project. Step 3 adds the webhook so messages come in.',
    featuresDescription:
      'Customers message your own WhatsApp number and your Chat AI answers them. Businesses can reply freely for 24 hours after the customer writes; after that only approved templates. Kapso’s free plan covers 2,000 messages a month, and Meta may charge per message too.',
    steps: [
      {
        title: 'Set up Kapso',
        walkthrough: 'Make a Kapso project and connect your WhatsApp number to it.',
        steps: [
          'Sign up at https://kapso.ai and create a project.',
          'Connect your WhatsApp number (Kapso walks you through Meta).',
          'Copy the number’s Phone number ID, and make a project API key.',
        ],
      },
      {
        title: 'Connect',
        walkthrough: 'Paste the API key and Phone number ID into Your Kapso project, then Connect.',
        steps: [
          'Paste the Kapso API key and the Phone number ID into Your Kapso project.',
          'Make up a webhook secret key (any long random text) and paste it too.',
          'Press Connect. sts-ai checks the key with Kapso before it saves.',
        ],
      },
      {
        title: 'Add the webhook',
        walkthrough: 'Add the webhook in Kapso, then message your number to try it.',
        steps: [
          'Copy the address under Webhook address.',
          'In Kapso → Webhooks, add it with the event whatsapp.message.received and the same secret key.',
          'Send your number a WhatsApp message: your Chat AI answers, and the chat shows in Messages.',
        ],
      },
    ],
  },
  instagram: {
    label: 'Instagram',
    heroDescription:
      'Click a walkthrough step, then copy the steps. Step 1 makes your account a Business or Creator account. Step 2 connects it. Step 3 adds a keyword campaign and tries it with a comment.',
    featuresDescription:
      'When someone comments a keyword on your post, they get a DM from you and become a lead. One DM per comment, only on your own posts, within 7 days of the comment.',
    steps: [
      {
        title: 'Switch your account',
        walkthrough: 'Switch to a Business or Creator account in the Instagram app.',
        steps: [
          'In the Instagram app: Settings → Account type and tools → Switch to professional account.',
          'Pick Creator or Business. It’s free.',
          'If you used ManyChat on this account, disconnect it there first, or DMs fail.',
        ],
      },
      {
        title: 'Connect',
        walkthrough: 'Connect Instagram and allow comments and messages.',
        steps: [
          'Under Account, press Connect Instagram.',
          'Sign in to Instagram and allow comments and messages.',
          'You come back here with the account connected.',
        ],
      },
      {
        title: 'Add a campaign',
        walkthrough: 'Add a keyword campaign, then comment its keyword from another account.',
        steps: [
          'Under Campaigns, press New campaign.',
          'Pick a post (or Any post), add keywords such as PRICE or দাম, and write the DM.',
          'Comment the keyword from another account: the DM arrives and the commenter shows in Lead → List.',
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
