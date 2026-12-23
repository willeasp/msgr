import { useQuery, useMutation } from '@apollo/client/react';
import { useNavigate } from 'react-router-dom';
import { gql } from '../../../lib/__generated__';
import Button from '../../../sacred/components/Button';
import OutsideElementEvent from '../../../sacred/components/detectors/OutsideElementEvent';
import { useModals } from '../../../sacred/components/page/ModalContext';
import { useHotkeys } from '../../../sacred/modules/hotkeys';
import { DialogButtons, MacDialog } from '../MacDialog';
import { PeopleSearch } from '../PeopleSearch';
import { GET_CHATS } from '../../data/chats';
import { ME } from '../../data/me';

const FIND_OR_CREATE_CHAT = gql(`
  mutation FindOrCreateChat($participantId: ID!) {
    findOrCreateChat(participantId: $participantId) {
      id
      title
      counterpart {
        id
        name
        avatar {
          width
          height
          url
        }
      }
      participants {
        id
        name
      }
    }
  }
`);

/** Opened through Sacred's modal stack: `useModals().open(NewChatModal, {})`. */
export function NewChatModal() {
  const { close } = useModals();
  const navigate = useNavigate();

  const { data: meData } = useQuery(ME);
  const viewer = meData?.me;

  const [findOrCreateChat] = useMutation(FIND_OR_CREATE_CHAT, {
    refetchQueries: [{ query: GET_CHATS }],
    onCompleted: (data) => {
      close();
      navigate(`/${data.findOrCreateChat.id}`);
    },
  });

  useHotkeys('Escape', () => close(), { enableOnFormTags: true });

  return (
    <OutsideElementEvent onOutsideEvent={() => close()}>
      <MacDialog title="New Chat" modal>
        <PeopleSearch
          label="Find someone to message"
          name="user_search"
          rowOf={({ id }) => (id === viewer?.id ? { suffix: ' (You)' } : {})}
          onChoose={({ id }) =>
            findOrCreateChat({ variables: { participantId: id } })
          }
        />
        <DialogButtons>
          <Button theme="SECONDARY" onClick={() => close()}>
            Cancel
          </Button>
        </DialogButtons>
      </MacDialog>
    </OutsideElementEvent>
  );
}
