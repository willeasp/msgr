import { useMutation } from '@apollo/client/react';
import { useState } from 'react';
import { gql } from '../../lib/__generated__';
import {
  requestFor,
  type CodeRequest,
  type Joining,
} from '../../lib/code-request';
import { forget, keep, kept } from '../browser/storage';

const SEND_CODE = gql(`
  mutation SendCode($input: SendCodeInput!) {
    sendCode(input: $input)
  }
`);

/** What this browser asked for and is waiting on, on the page for `inviteCode` or, without one, for signing in. */
const waitingRequest = (inviteCode: string | null) =>
  requestFor(kept('codeRequest'), inviteCode, Date.now());

/**
 * The code this browser asked to have emailed. Kept on the device, since a
 * phone may well start the app again once its person is back from reading
 * their mail; a session change forgets it (`useSessionChange`).
 */
export function useCodeRequest(inviteCode: string | null = null) {
  const [last, setLast] = useState(() => waitingRequest(inviteCode));
  const [waiting, setWaiting] = useState(last !== null);
  const [sendCode, { error }] = useMutation(SEND_CODE);

  /** Has a code emailed, in place of any before; rejects if it's refused. */
  const ask = async (email: string, joining: Joining | null = null) => {
    const { data } = await sendCode({
      variables: { input: { email, joining } },
    });
    if (!data) return;
    const asked: CodeRequest = {
      id: data.sendCode,
      email: email.trim(),
      joining,
      askedAt: Date.now(),
    };
    keep('codeRequest', JSON.stringify(asked));
    setLast(asked);
    setWaiting(true);
  };

  /** Back to asking, to put right what was asked with. */
  const goBack = () => {
    forget('codeRequest');
    setWaiting(false);
  };

  return {
    /** Null until a code is asked for. */
    request: waiting ? last : null,
    /** The last one asked for, waited for or not. */
    last,
    ask,
    /** Why the last one wasn't sent. */
    error,
    goBack,
  };
}
