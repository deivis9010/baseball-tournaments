import '../../../core/ui/list-page.css';

import { CURP_LENGTH, normalizeCurp, type PlayerResponse } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';

import { apiClient } from '../../../app/session';
import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ActionButton, ActionLink } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { useLeague } from '../../leagues/league-context';
import { leaguePath } from '../../leagues/league-paths';
import { PlayerItem } from '../components/PlayerItem';
import { checkTypedCurp } from '../curp-form';
import { playerPath } from '../player-labels';
import { searchPlayerByCurp } from '../services/player-identity-api';

/** The answer of the last search: the player, or `null` when nobody of the league has the CURP. */
interface SearchOutcome {
  readonly player: PlayerResponse | null;
}

/**
 * Finds the player of the league who has a CURP (`/admin/leagues/:leagueId/players/search-by-curp`, board
 * only: the route refuses anyone else). The CURP is typed, checked with the rules of the contracts and
 * sent in the body of a `POST`; it lives only in the state of this screen, so it is never in the address,
 * the history or storage, and leaving the screen forgets it and the result. The input has no `name`, so no
 * native submit could put it in the address either. Editing the CURP clears the last result. `pagehide`
 * clears both too, so a page kept in the back-forward cache comes back empty, and a search still on its
 * way when that happens is dropped. Autofill is off on the form and the field.
 */
export function CurpSearchPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const title = t('players.curpSearch.title');
  useDocumentTitle(title, t('app.name'));

  const [curp, setCurp] = useState('');
  const [problem, setProblem] = useState<TranslationKey | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null);
  const [searching, setSearching] = useState(false);
  // State updates only show on the next render; the ref stops a second fast click at once.
  const searchingRef = useRef(false);
  /** Grows with every search and every `pagehide`, so a late answer can tell it is no longer wanted. */
  const generationRef = useRef(0);
  const id = useId();
  const curpRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function forget() {
      generationRef.current += 1;
      setCurp('');
      setProblem(null);
      setError(null);
      setOutcome(null);
    }
    window.addEventListener('pagehide', forget);
    return () => {
      window.removeEventListener('pagehide', forget);
      generationRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (searchingRef.current) {
      return;
    }
    const checked = checkTypedCurp(curp);
    setProblem(checked ?? null);
    setError(null);
    setOutcome(null);
    if (checked !== undefined) {
      curpRef.current?.focus();
      return;
    }
    searchingRef.current = true;
    setSearching(true);
    generationRef.current += 1;
    const generation = generationRef.current;
    try {
      const player = await searchPlayerByCurp(apiClient, league.id, normalizeCurp(curp));
      if (generation === generationRef.current) {
        setOutcome({ player });
      }
    } catch (caught: unknown) {
      if (generation === generationRef.current) {
        setError(caught);
      }
    } finally {
      searchingRef.current = false;
      setSearching(false);
    }
  }

  const invalid = problem !== null;
  const found = outcome?.player ?? null;

  return (
    <Container>
      <ActionLink to={leaguePath(league.id, 'players')} icon="previous" className="mb-3">
        {t('players.curpSearch.back')}
      </ActionLink>
      <header className="list-page-header mb-4">
        <h1>{title}</h1>
        <p className="list-page-lead mb-0">{t('players.curpSearch.description')}</p>
      </header>
      {/* The summary receives the focus after a failed search; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      <Form role="search" noValidate autoComplete="off" className="mb-3" onSubmit={(event) => void handleSubmit(event)}>
        <Form.Group className="mb-3" controlId={`${id}-curp`}>
          <Form.Label>{t('players.curpSearch.curp')}</Form.Label>
          {/* Uppercase only to the eye: changing the value while typing would move the caret. */}
          <Form.Control
            ref={curpRef}
            className="text-uppercase"
            size="lg"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={curp}
            onChange={(event) => {
              setCurp(event.target.value);
              setOutcome(null);
            }}
            isInvalid={invalid}
            aria-invalid={invalid}
            aria-describedby={invalid ? `${id}-curp-error ${id}-curp-help` : `${id}-curp-help`}
          />
          <Form.Text id={`${id}-curp-help`}>{t('players.curpSearch.curpHelp', { length: CURP_LENGTH })}</Form.Text>
          <Form.Control.Feedback type="invalid" id={`${id}-curp-error`}>
            {problem === null ? null : t(problem)}
          </Form.Control.Feedback>
        </Form.Group>
        <div className="action-group">
          <ActionButton type="submit" variant="primary" icon="search" disabled={searching}>
            {searching ? t('players.curpSearch.searching') : t('players.curpSearch.submit')}
          </ActionButton>
        </div>
      </Form>
      {/* Always there, so screen readers announce the outcome of each search. */}
      <div role="status">
        {outcome !== null && outcome.player === null ? (
          <p className="list-empty">{t('players.curpSearch.notFound')}</p>
        ) : null}
        {found === null ? null : <p className="mb-2">{t('players.curpSearch.found')}</p>}
      </div>
      {found === null ? null : (
        <ul className="list-group mb-3" aria-label={t('players.curpSearch.found')}>
          <PlayerItem player={found} to={playerPath(league.id, found.id)} />
        </ul>
      )}
    </Container>
  );
}
