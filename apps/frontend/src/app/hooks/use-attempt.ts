import { useState } from 'react';
import { refusalOf, type Refusal } from '../../lib/refusal';

/**
 * A form's one thing at a time that the server may refuse: whether it's
 * under way, and why the last one didn't work. `attempt` answers why too;
 * null when it did.
 */
export function useAttempt() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Refusal | null>(null);

  const attempt = async (
    action: () => Promise<unknown>
  ): Promise<Refusal | null> => {
    setBusy(true);
    setError(null);
    const refusal = await action().then(() => null, refusalOf);
    setError(refusal);
    setBusy(false);
    return refusal;
  };

  return { attempt, busy, error };
}
