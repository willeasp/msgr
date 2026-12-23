import { useNavigate } from 'react-router-dom';
import Button from '../../sacred/components/Button';
import { DialogPage, Notice } from '../components/DialogPage';
import { BOMB } from '../components/icons';
import { DialogButtons, MacDialog } from '../components/MacDialog';

export function NotFound() {
  const navigate = useNavigate();

  return (
    <DialogPage>
      <MacDialog title="System Error">
        <Notice icon={BOMB} title="Nothing lives at this address.">
          Error 404
        </Notice>
        <DialogButtons>
          <Button autoFocus onClick={() => navigate('/')}>
            Back to Chats
          </Button>
        </DialogButtons>
      </MacDialog>
    </DialogPage>
  );
}

export default NotFound;
