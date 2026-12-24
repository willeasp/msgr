import { useNavigate } from 'react-router-dom';
import Button from '../../sacred/components/Button';
import { DialogPage, Notice } from './DialogPage';
import { COMPUTER } from './icons';
import { DialogButtons, MacDialog } from './MacDialog';

interface SpentLinkProps {
  /** The dialog's. */
  readonly title: string;
  /** "invite" or "link". */
  readonly what: string;
  /** What to do about it. */
  readonly children: string;
}

/** Where a single-use link that no longer works lands. Used, expired and made-up look the same. */
export function SpentLink({ title, what, children }: SpentLinkProps) {
  const navigate = useNavigate();
  return (
    <DialogPage>
      <MacDialog title={title}>
        <Notice
          icon={COMPUTER}
          title={`This ${what} has been used or has expired.`}
        >
          {children}
        </Notice>
        <DialogButtons>
          <Button autoFocus onClick={() => navigate('/login')}>
            Sign In
          </Button>
        </DialogButtons>
      </MacDialog>
    </DialogPage>
  );
}
