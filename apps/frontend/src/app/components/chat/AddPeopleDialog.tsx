import { useMutation, useQuery } from '@apollo/client/react';
import { gql } from '../../../lib/__generated__';
import Button from '../../../sacred/components/Button';
import OutsideElementEvent from '../../../sacred/components/detectors/OutsideElementEvent';
import { useModals } from '../../../sacred/components/page/ModalContext';
import { useHotkeys } from '../../../sacred/modules/hotkeys';
import { DialogButtons, MacDialog } from '../MacDialog';
import { PeopleSearch } from '../PeopleSearch';
import { GET_CHAT_DATA } from '../../data/chats';

const ADD_TO_CHANNEL = gql(`
  mutation AddToChannel($chatId: ID!, $userIds: [ID!]!) {
    addToChannel(chatId: $chatId, userIds: $userIds) {
      id
      participants {
        id
        name
        email
        avatar {
          width
          height
          url
        }
      }
    }
  }
`);

/** Puts people in a channel; each is told who added them. From File → Add People…. */
export function AddPeopleDialog({ chatId }: { chatId: string }) {
  const { close } = useModals();
  useHotkeys('Escape', () => close(), { enableOnFormTags: true });

  const { data: chatData } = useQuery(GET_CHAT_DATA, {
    variables: { chatId },
  });
  // The result updates the cached chat, so its window and the ✓ marks follow.
  const [addToChannel] = useMutation(ADD_TO_CHANNEL);

  const title = chatData?.chat?.title ?? 'the channel';
  const members = new Set(chatData?.chat?.participants.map(({ id }) => id));

  return (
    <OutsideElementEvent onOutsideEvent={() => close()}>
      <MacDialog title={`Add People to ${title}`} modal>
        <PeopleSearch
          label="Find someone to add"
          name="add_people_search"
          rowOf={({ id }) =>
            members.has(id) ? { icon: '✓', detail: 'In the channel' } : {}
          }
          onChoose={({ id }) => {
            if (!members.has(id)) {
              addToChannel({ variables: { chatId, userIds: [id] } });
            }
          }}
        />
        <DialogButtons>
          <Button onClick={() => close()}>Done</Button>
        </DialogButtons>
      </MacDialog>
    </OutsideElementEvent>
  );
}
