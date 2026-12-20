import { onAuthenticateUser } from '@/actions/auth'
import { redirect } from 'next/navigation'
import { cliReturnPath } from '@/lib/cli/returnPath'
import { CONNECTION_LOST_MESSAGE } from '@/lib/prismaErrors'
import { AccountUnavailableState } from '@/components/ReusableComponent/AccountUnavailableState'

export const dynamic = 'force-dynamic'

const AuthCallbackPage = async ({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) => {
  const auth = await onAuthenticateUser()
  if (auth.status === 200 || auth.status === 201) {
    redirect(cliReturnPath((await searchParams).next) ?? '/home')
  }
  // A failed lookup (DB down) is not "signed out": '/' sends a signed-in user straight back
  // here, so redirecting looped forever. Render a toast + retry in place instead of throwing:
  // a thrown error hits the dev overlay, and in production its message is stripped, so the
  // error boundary could not tell it was a connection problem.
  if (auth.status === 500) {
    return (
      <AccountUnavailableState
        message={auth.error === 'DATABASE_UNAVAILABLE' ? CONNECTION_LOST_MESSAGE : 'Could not load your account.'}
      />
    )
  }
  redirect('/')
}

export default AuthCallbackPage
