'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { WifiOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ConnectionLostToast } from '@/components/ReusableComponent/ConnectionLostToast'

type AccountUnavailableStateProps = {
  message: string
}

/**
 * Shown when the signed-in user's account could not be loaded (DB down, timeout).
 * Toasts the reason and offers a retry that re-runs the server component in place,
 * so query params such as `?next=` survive.
 */
export function AccountUnavailableState({ message }: AccountUnavailableStateProps) {
  const router = useRouter()
  const [isRetrying, startRetry] = useTransition()

  return (
    <div className="flex max-w-md flex-col items-center gap-4 p-8 text-center">
      <ConnectionLostToast message={message} />
      <WifiOff className="h-6 w-6 text-muted-foreground" aria-hidden />
      <h1 className="text-lg font-semibold">Connection lost</h1>
      <p className="text-sm text-muted-foreground">{message}</p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isRetrying}
        onClick={() => startRetry(() => router.refresh())}
      >
        {isRetrying ? 'Retrying…' : 'Try again'}
      </Button>
    </div>
  )
}
