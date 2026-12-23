import { useState } from 'react';
import { useMutation } from '@apollo/client/react';
import { gql } from '../../lib/__generated__';
import Button from '../../sacred/components/Button';
import { CodePage } from '../components/CodePage';
import { WelcomePage } from '../components/DialogPage';
import { EmailInput } from '../components/EmailInput';
import { DialogButtons } from '../components/MacDialog';
import { Muted } from '../components/Muted';
import { forgetOutbox } from '../data/outbox';
import { useAttempt } from '../hooks/use-attempt';
import { useCodeRequest } from '../hooks/use-code-request';
import { useSessionChange } from '../hooks/use-session-change';

const SIGN_IN = gql(`
  mutation SignIn($input: SignInInput!) {
    signIn(input: $input) {
      user {
        id
      }
    }
  }
`);

const TITLE = 'Sign In';

/** "/login": an email, then the code sent to it. There are no passwords. */
export function LoginPage() {
  const { request, last, ask, goBack } = useCodeRequest();
  const changeSession = useSessionChange();
  const [signIn] = useMutation(SIGN_IN);

  if (!request) return <AskPage email={last?.email} onAsk={ask} />;
  return (
    <CodePage
      title={TITLE}
      // Never whether it has an account: that would tell anyone who's here.
      hint={<>If {request.email} has joined, a code is on its way.</>}
      action="Sign In"
      onCode={async (code) => {
        // Nothing the last person sent may go once the cookie is someone else's.
        forgetOutbox();
        // The session arrives as an httpOnly cookie.
        await signIn({
          variables: { input: { requestId: request.id, code } },
        });
        await changeSession('/');
      }}
      onSendAgain={() => ask(request.email)}
      onBack={goBack}
    />
  );
}

function AskPage({
  email: before = '',
  onAsk,
}: {
  /** What they asked with before, to put right. */
  email?: string;
  onAsk: (email: string) => Promise<void>;
}) {
  const [email, setEmail] = useState(before);
  const { attempt, busy, error } = useAttempt();

  return (
    <WelcomePage
      title={TITLE}
      headline="Welcome to Msgr."
      error={error?.message}
      busy={busy}
      onSubmit={() => void attempt(() => onAsk(email))}
    >
      <EmailInput autoFocus value={email} onChange={setEmail} />
      <DialogButtons>
        <Button type="submit" isDisabled={busy}>
          Email Me a Code
        </Button>
      </DialogButtons>
      <Muted>New here? Ask a friend for an invite link.</Muted>
      <Muted>
        Can’t get at your email? Ask whoever runs Msgr for a sign-in link.
      </Muted>
    </WelcomePage>
  );
}

export default LoginPage;
