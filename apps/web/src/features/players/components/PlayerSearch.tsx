import { PLAYER_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';

export interface PlayerSearchProps {
  /** The search the list shows now; empty when it shows every player. */
  applied: string;
  /** Called with the trimmed text on submit, and with an empty one to show every player again. */
  onSearch: (search: string) => void;
}

/**
 * Search box of the player list. It searches on submit (the button or Enter), not on every key: fewer
 * requests on a phone connection and no list that moves while typing. While a search is applied, a
 * second button shows every player again.
 */
export function PlayerSearch({ applied, onSearch }: PlayerSearchProps) {
  const { t } = useTranslation();
  const [text, setText] = useState(applied);
  const inputRef = useRef<HTMLInputElement>(null);
  const id = useId();

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    onSearch(text.trim());
  }

  function clear() {
    setText('');
    onSearch('');
    // The button disappears, so the focus goes back to the box.
    inputRef.current?.focus();
  }

  return (
    <Form role="search" className="mb-3" onSubmit={handleSubmit}>
      <Form.Group className="mb-2" controlId={id}>
        <Form.Label>{t('players.search.label')}</Form.Label>
        {/* `maxLength` counts UTF-16 units, never fewer than the API's characters, so the API accepts the text. */}
        <Form.Control
          ref={inputRef}
          type="search"
          size="lg"
          autoComplete="off"
          maxLength={PLAYER_LIMITS.search.maxLength}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
        />
      </Form.Group>
      <div className="action-group">
        <ActionButton type="submit" icon="search">
          {t('players.search.submit')}
        </ActionButton>
        {applied === '' ? null : (
          <ActionButton type="button" icon="close" onClick={clear}>
            {t('players.search.clear')}
          </ActionButton>
        )}
      </div>
    </Form>
  );
}
