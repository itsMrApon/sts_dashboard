import 'server-only'
import { getCreatorBusiness } from '@/lib/business/creatorBusiness'

/**
 * The room an offer's AI chats and calls run in: always the creator's business room, so every
 * project chat lands in Messages. Who answers is the project's own assistant (`livekitAgentId`,
 * see projectAssistant); it is the persona, not the room.
 */
export async function offerAgentRoomName(offer: { livekitAgentId: string | null; presenterId: string }): Promise<string | null> {
  return (await getCreatorBusiness(offer.presenterId))?.roomName ?? null
}
