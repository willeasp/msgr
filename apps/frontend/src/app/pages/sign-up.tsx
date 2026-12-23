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
import { Muted } from '../components/Muted';
import { SpentLink } from '../components/SpentLink';
import { ME } from '../data/me';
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

const INVITE = gql(`
  query Invite($code: String!) {
    inviteRedeemable(code: $code)
    inviteEmail(code: $code)
  }
`);

const TITLE = 'Join Msgr';

/** Where an invite link lands: "/invite/:code". A name and an email, then the code sent to it. */
export function SignUpPage() {
  const { code: inviteCode = '' } = useParams<{ code: string }>();
  const { request, last, ask, error, goBack } = useCodeRequest(inviteCode);
  const changeSession = useSessionChange();
  const session = useQuery(ME);
  const invite = useQuery(INVITE, {
    variables: { code: inviteCode },
  });
  const [join, { error: joinError }] = useMutation(JOIN);

  // An invite works once, so someone back on theirs has already joined.
  if (session.data?.me) return <Navigate to="/" replace />;
  // Only the first time: asked again on coming back from another app, the
  // form keeps what's typed.
  if ((session.loading && !session.data) || (invite.loading && !invite.data)) {
    return <LoadingState label="Connecting" fill />;
  }
  // Used up since the page opened, too.
  const refused = [error, joinError].some(
    (why) => refusalOf(why).code === 'NOT_FOUND'
  );
  if (refused || invite.data?.inviteRedeemable === false) {
    return (
      <SpentLink title={TITLE} what="invite">
        Ask for a new one, or sign in if it was yours.
      </SpentLink>
    );
  }
  if (!request?.joining) {
    return (
      <AskPage
        invitedEmail={invite.data?.inviteEmail ?? undefined}
        email={last?.email}
        name={last?.joining?.name}
        onAsk={(email, name) => ask(email, { inviteCode, name })}
      />
    );
  }
  const { id: requestId, email, joining } = request;
  return (
    <CodePage
      title={TITLE}
      hint={<>A code is on its way to {email}.</>}
      action="Join"
      onCode={(code) =>
        changeSession(async () => {
          // The session arrives as an httpOnly cookie.
          const { data } = await join({
            variables: { input: { ...joining, requestId, code } },
          });
          // Straight into the chat with whoever sent the invite.
          return `/${data?.join.chat?.id ?? ''}`;
        })
      }
      onSendAgain={() => ask(email, joining)}
      onBack={goBack}
    />
  );
}

function AskPage({
  invitedEmail,
  email: emailBefore = '',
  name: nameBefore = '',
  onAsk,
}: {
  /** The one email the invite lets in, if it was sent there. */
  invitedEmail?: string;
  /** What they asked with before, to put right. */
  email?: string;
  name?: string;
  onAsk: (email: string, name: string) => Promise<void>;
}) {
  const [name, setName] = useState(nameBefore);
  const [email, setEmail] = useState(emailBefore);
  const { attempt, busy, error } = useAttempt();

  return (
    <WelcomePage
      title={TITLE}
      headline="You’re invited."
      hint="Pick a name your friends will recognise."
      error={error?.message}
      busy={busy}
      onSubmit={() => void attempt(() => onAsk(invitedEmail ?? email, name))}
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
      <EmailInput
        value={invitedEmail ?? email}
        onChange={setEmail}
        readOnly={invitedEmail !== undefined}
      />
      {invitedEmail && <Muted>Your invite is for this email only.</Muted>}
      <DialogButtons>
        <Button type="submit" isDisabled={busy}>
          Email Me a Code
        </Button>
      </DialogButtons>
    </WelcomePage>
  );
}

export default SignUpPage;
