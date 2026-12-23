import { useState } from 'react';
import { useMutation, useQuery } from '@apollo/client/react';
import { Navigate, useParams } from 'react-router-dom';
import { gql } from '../../lib/__generated__';
import { refusalOf } from '../../lib/refusal';
import Button from '../../sacred/components/Button';
import Input from '../../sacred/components/Input';
import { CodePage } from '../components/CodePage';
import { WelcomePage } from '../components/DialogPage';
import { EmailInput } from '../components/EmailInput';
import { LoadingState } from '../components/LoadingState';
import { DialogButtons } from '../components/MacDialog';
import { SpentLink } from '../components/SpentLink';
import { ME } from '../data/me';
import { forgetOutbox } from '../data/outbox';
import { useAttempt } from '../hooks/use-attempt';
import { useCodeRequest } from '../hooks/use-code-request';
import { useSessionChange } from '../hooks/use-session-change';

const JOIN = gql(`
  mutation Join($input: JoinInput!) {
    join(input: $input) {
      user {
        id
      }
      chat {
        id
      }
    }
  }
`);

const INVITE_REDEEMABLE = gql(`
  query InviteRedeemable($code: String!) {
    inviteRedeemable(code: $code)
  }
`);

const TITLE = 'Join Msgr';

/** Where an invite link lands: "/invite/:code". A name and an email, then the code sent to it. */
export function SignUpPage() {
  const { code: inviteCode = '' } = useParams<{ code: string }>();
  const { request, last, ask, goBack } = useCodeRequest(inviteCode);
  const changeSession = useSessionChange();
  const session = useQuery(ME);
  const invite = useQuery(INVITE_REDEEMABLE, {
    variables: { code: inviteCode },
  });
  const [join] = useMutation(JOIN);
  const [spent, setSpent] = useState(false);

  /** Notes an invite used up since the page opened, whatever else the caller does about it. */
  const watched = <T,>(answer: Promise<T>) =>
    answer.catch((error: unknown) => {
      if (refusalOf(error).code === 'NOT_FOUND') setSpent(true);
      throw error;
    });

  // An invite works once, so someone back on theirs has already joined.
  if (session.data?.me) return <Navigate to="/" replace />;
  // Only the first time: asked again on coming back from another app, the
  // form keeps what's typed.
  if ((session.loading && !session.data) || (invite.loading && !invite.data)) {
    return <LoadingState label="Connecting" fill />;
  }
  if (spent || invite.data?.inviteRedeemable === false) {
    return (
      <SpentLink title={TITLE} what="invite">
        Ask for a new one, or sign in if it was yours.
      </SpentLink>
    );
  }
  if (!request) {
    return (
      <AskPage
        before={last}
        onAsk={(email, name) => watched(ask(email, name))}
      />
    );
  }
  return (
    <CodePage
      title={TITLE}
      hint={<>A code is on its way to {request.email}.</>}
      action="Join"
      onCode={async (code) => {
        // Nothing the last person sent may go once the cookie is someone else's.
        forgetOutbox();
        // The session arrives as an httpOnly cookie.
        const { data } = await watched(
          join({
            variables: {
              input: {
                inviteCode,
                name: request.name,
                requestId: request.id,
                code,
              },
            },
          })
        );
        // Straight into the chat with whoever sent the invite.
        await changeSession(`/${data?.join.chat?.id ?? ''}`);
      }}
      onSendAgain={() => watched(ask(request.email, request.name))}
      onBack={goBack}
    />
  );
}

function AskPage({
  before,
  onAsk,
}: {
  /** What they asked with before, to put right. */
  before: { name: string; email: string } | null;
  onAsk: (email: string, name: string) => Promise<void>;
}) {
  const [name, setName] = useState(before?.name ?? '');
  const [email, setEmail] = useState(before?.email ?? '');
  const { attempt, busy, error } = useAttempt();

  return (
    <WelcomePage
      title={TITLE}
      headline="You’re invited."
      hint="Pick a name your friends will recognise."
      error={error?.message}
      busy={busy}
      onSubmit={() => void attempt(() => onAsk(email, name))}
    >
      <Input
        label="Name"
        name="name"
        autoComplete="name"
        autoFocus
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <EmailInput value={email} onChange={setEmail} />
      <DialogButtons>
        <Button type="submit" isDisabled={busy}>
          Email Me a Code
        </Button>
      </DialogButtons>
    </WelcomePage>
  );
}

export default SignUpPage;
