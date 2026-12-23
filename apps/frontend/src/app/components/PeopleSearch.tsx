import { useState } from 'react';
import { useQuery } from '@apollo/client/react';
import { gql } from '../../lib/__generated__';
import type { SearchUsersQuery } from '../../lib/__generated__/graphql';
import ActionListItem from '../../sacred/components/ActionListItem';
import Input from '../../sacred/components/Input';
import RowSpaceBetween from '../../sacred/components/RowSpaceBetween';
import { LoadingState } from './LoadingState';
import { Muted } from './Muted';
import { PixelText } from './PixelText';
import styles from './PeopleSearch.module.css';

const SEARCH_USERS = gql(`
  query SearchUsers($query: String!) {
    users(query: $query) {
      id
      name
      email
    }
  }
`);

const MIN_QUERY_LENGTH = 2;

export type Person = SearchUsersQuery['users'][number];

interface PeopleSearchProps {
  readonly label: string;
  readonly name: string;
  /** What comes of typing enough letters. */
  readonly hint?: string;
  /** What someone's row says besides their name and, unless `detail` takes its place, their email. */
  readonly rowOf?: (person: Person) => {
    readonly icon?: string;
    readonly suffix?: string;
    readonly detail?: string;
  };
  readonly onChoose: (person: Person) => void;
}

/** Finds people by name or email, for a dialog to do something with the one chosen. */
export function PeopleSearch({
  label,
  name,
  hint = 'then press ↓ to choose',
  rowOf,
  onChoose,
}: PeopleSearchProps) {
  const [query, setQuery] = useState('');
  const isSearching = query.length >= MIN_QUERY_LENGTH;
  const { data, loading } = useQuery(SEARCH_USERS, {
    variables: { query },
    skip: !isSearching,
  });
  const people = data?.users ?? [];

  return (
    <>
      <Input
        label={label}
        name={name}
        placeholder="Name or email"
        autoComplete="off"
        autoFocus
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className={styles.results}>
        {!isSearching ? (
          <Muted>
            Type at least {MIN_QUERY_LENGTH} letters, {hint}.
          </Muted>
        ) : loading && !data ? (
          <LoadingState label="Searching" />
        ) : people.length > 0 ? (
          people.map((person) => {
            const row = rowOf?.(person);
            return (
              <ActionListItem
                key={person.id}
                icon={row?.icon}
                onClick={() => onChoose(person)}
              >
                <RowSpaceBetween style={{ width: '100%', gap: '2ch' }}>
                  <span className={styles.name}>
                    <PixelText text={person.name} />
                    {row?.suffix}
                  </span>
                  <Muted>{row?.detail ?? person.email}</Muted>
                </RowSpaceBetween>
              </ActionListItem>
            );
          })
        ) : (
          <Muted>No one matches “{query}”.</Muted>
        )}
      </div>
    </>
  );
}
