import { useState, type ReactNode } from 'react';
import { CODE_LENGTH, codeIn } from '../../lib/code-request';
import Button from '../../sacred/components/Button';
import Input from '../../sacred/components/Input';
import { useAttempt } from '../hooks/use-attempt';
import { WelcomePage } from './DialogPage';
import { DialogButtons } from './MacDialog';
import { Muted } from './Muted';

interface CodePageProps {
  readonly title: string;
  /** Where the code went. */
  readonly hint: ReactNode;
  /** What typing the code does: "Sign In". */
  readonly action: string;
  /** Gives the code to the server; rejects if it's refused. */
  readonly onCode: (code: string) => Promise<unknown>;
  /** Sends another; rejects if that's refused. */
  readonly onSendAgain: () => Promise<unknown>;
  /** To another email. */
  readonly onBack: () => void;
}

/**
 * Where someone types the code they were emailed. The last digit sends it,
 * typed, pasted or filled in by the phone, with nothing to press.
 */
export function CodePage({
  title,
  hint,
  action,
  onCode,
  onSendAgain,
  onBack,
}: CodePageProps) {
  const [typed, setTyped] = useState('');
  const [sentAgain, setSentAgain] = useState(false);
  const { attempt, busy, error } = useAttempt();

  const give = async (code: string) => {
    const refusal = await attempt(() => onCode(code));
    // Cleared for the right one to be typed, or filled in, afresh; one that
    // never reached the server may well be right, and stays.
    if (refusal?.code) setTyped('');
  };
  const sendAgain = async () => {
    setTyped('');
    setSentAgain((await attempt(onSendAgain)) === null);
  };

  return (
    <WelcomePage
      title={title}
      headline="Check your email."
      hint={hint}
      error={error?.message}
      busy={busy}
      onSubmit={() => void give(codeIn(typed) ?? typed)}
    >
      <Input
        label="Code"
        name="code"
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder={`${CODE_LENGTH} digits`}
        autoFocus
        required
        // Not disabled while it's checked, which would put the keyboard away.
        readOnly={busy}
        value={typed}
        onChange={(e) => {
          setTyped(e.target.value);
          const code = codeIn(e.target.value);
          if (code) void give(code);
        }}
      />
      <DialogButtons>
        <Button theme="SECONDARY" type="button" onClick={onBack}>
          Back
        </Button>
        <Button
          theme="SECONDARY"
          type="button"
          isDisabled={busy}
          onClick={() => void sendAgain()}
        >
          New Code
        </Button>
        <Button type="submit" isDisabled={busy}>
          {action}
        </Button>
      </DialogButtons>
      <div role="status">
        <Muted>
          {sentAgain
            ? 'A new code is on its way. Only the newest one works.'
            : 'It can take a minute. If it doesn’t come, check your spam.'}
        </Muted>
      </div>
    </WelcomePage>
  );
}
