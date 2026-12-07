'use client'

import HoverTerminal from '@/components/ui/hover-terminal'
import { STS_CLI_INSTALL_COMMAND } from '@/lib/social/library/buildPrompt'

/**
 * "Install": the hover-terminal button on every page. It copies `init` from the newest release,
 * which asks what to connect (the AI agent, this website, or both).
 */
export function ConnectAgentButton() {
  return <HoverTerminal command={STS_CLI_INSTALL_COMMAND} />
}
