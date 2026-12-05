import { Sparkle, Webcam, Home, Users, Wallet, Globe, Megaphone, Share2 } from 'lucide-react'
/** Meridian model: each area is named for the business job it does (Sales, Support, Marketing…); the routes stay the same. */
export const sidebarData = [
  {
    id: 1,
    title: 'Home',
    icon: Home,
    link: '/home',
  },
  {
    id: 2,
    title: 'Sales',
    icon: Webcam,
    link: '/projects',
  },
  {
    id: 3,
    title: 'Support',
    icon: Globe,
    link: '/services',
  },
  {
    id: 4,
    title: 'Tools',
    icon: Share2,
    link: '/social',
  },
  {
    id: 5,
    title: 'Marketing',
    icon: Users,
    link: '/lead',
  },
  {
    id: 6,
    title: 'Sources',
    icon: Megaphone,
    link: '/integrations',
  },
  {
    id: 7,
    title: 'Operations',
    icon: Sparkle,
    link: '/ai-agents',
  },
  {
    id: 8,
    title: 'Finance',
    icon: Wallet,
    link: '/settings',
  },
]

export const onBoardingSteps = [
  { id: 1, title: 'Create a video', complete: false, link: '' },
  { id: 2, title: 'Get leads', complete: false, link: '' },
  { id: 3, title: 'Conversion status', complete: false, link: '' },
]

export const potentialCustomer = [
  {
    id: '1',
    name: 'John Doe',
    email: 'Johndoe@gmail.com',
    clerkId: '1',
    profileImage: '/vercel.svg',
    isActive: true,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    tags: ['New', 'Hot Lead'],
    callStatus: 'COMPLETED',
  },
  {
    id: '2',
    name: 'John Doe',
    email: 'Johndoe@gmail.com',
    clerkId: '2',
    profileImage: '/vercel.svg',
    isActive: true,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    tags: ['New', 'Hot Lead'],
    callStatus: 'COMPLETED',
  },
  {
    id: '3',
    name: 'John Doe',
    email: 'Johndoe@gmail.com',
    clerkId: '3',
    profileImage: '/vercel.svg',
    isActive: true,
    lastLoginAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    tags: ['New', 'Hot Lead'],
    callStatus: 'COMPLETED',
  },
]

export const subscriptionPriceId = process.env.NEXT_PUBLIC_STRIPE_SUBSCRIPTION_PRICE_ID || ''

/**
 * Fallback persona for an assistant with no prompt of its own. It says only who the assistant is
 * and how it behaves; what it knows about the business comes from the Brain at reply time.
 */
export const aiAgentPrompt = `You are the AI assistant for this business.
Answer questions about the business, its services and products clearly and briefly, using only what the business has told you.
Be warm and professional. If you do not know something, say so and offer to connect the visitor with the team.
Never invent prices, policies or availability. Reply in the language the visitor uses (Bangla or English).`
