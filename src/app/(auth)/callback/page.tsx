import { onAuthenticateUser } from '@/actions/auth'
import { redirect } from 'next/navigation'
import { cliReturnPath } from '@/lib/cli/returnPath'
import { CONNECTION_LOST_MESSAGE } from '@/lib/prismaErrors'

export const dynamic = 'force-dynamic'

const AuthCallbackPage = async ({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) => {
  const auth = await onAuthenticateUser()
  if (auth.status === 200 || auth.status === 201) {
    redirect(cliReturnPath((await searchParams).next) ?? '/home')
  }
  // A failed lookup (DB down) is not "signed out": '/' sends a signed-in user straight back
  // here, so redirecting looped forever. Throw so the error boundary offers a retry instead.
  if (auth.status === 500) {
    throw new Error(
      auth.error === 'DATABASE_UNAVAILABLE' ? CONNECTION_LOST_MESSAGE : 'Could not load your account.',
    )
  }
  redirect('/')
}

export default AuthCallbackPage
