import '../../players/players.css';

import {
  CURP_INPUT_MAX_LENGTH,
  leagueToday,
  PLAYER_LIMITS,
  type PlayerPosition,
  type PlayerResponse,
  type ProposeRosterEntryRequest,
} from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';

import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { playerProblemText } from '../../players/player-form';
import {
  checkProposeForm,
  EMPTY_PROPOSE_FORM,
  firstProposeProblem,
  type ProposeField,
  type ProposeFormProblems,
  type ProposeFormValues,
  type ProposeMode,
  toProposeRequest,
} from '../propose-form';
import { POSITION_OPTIONS, POSITION_TEXTS } from '../roster-labels';

/** How many players a search shows: enough to choose, few enough for a phone. */
export const PLAYER_SEARCH_LIMIT = 10;

/** One search of the league's players by name: the first players and how many match in total. */
export interface PlayerSearchResult {
  readonly items: readonly PlayerResponse[];
  readonly total: number;
}

export interface ProposePlayerFormProps {
  /** Searches the league's players by name (the player list of the API). */
  onSearch: (search: string) => Promise<PlayerSearchResult>;
  /** Sends the checked proposal. A rejection is shown above the form and the typed values stay. */
  onSubmit: (body: ProposeRosterEntryRequest) => Promise<void>;
  onCancel: () => void;
}

type SearchState =
  | { readonly status: 'idle' }
  | { readonly status: 'searching' }
  | { readonly status: 'done'; readonly result: PlayerSearchResult }
  | { readonly status: 'failed'; readonly error: unknown };

const NO_PROBLEMS: ProposeFormProblems = {};

/**
 * Form to propose one player for a team's roster: a player of the league, found by name (the search runs
 * on the button or Enter, never while typing) and chosen from a list of radio buttons, or a new player
 * with an optional CURP. With a CURP the privacy notice must be accepted; the typed CURP lives only in the
 * state of the form and its input has no `name`, so no native submit puts it in the address. Then the
 * number and the positions. The heading receives the focus when the form opens; a problem moves the focus
 * to its field, and a rejection of the API to the summary above the form. A second fast click does not
 * send twice.
 */
export function ProposePlayerForm({ onSearch, onSubmit, onCancel }: ProposePlayerFormProps) {
  const { t } = useTranslation();
  const [values, setValues] = useState<ProposeFormValues>(EMPTY_PROPOSE_FORM);
  const [problems, setProblems] = useState(NO_PROBLEMS);
  const [search, setSearch] = useState('');
  const [searchState, setSearchState] = useState<SearchState>({ status: 'idle' });
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);

  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const firstNameRef = useRef<HTMLInputElement>(null);
  const lastNameRef = useRef<HTMLInputElement>(null);
  const curpRef = useRef<HTMLInputElement>(null);
  const noticeRef = useRef<HTMLInputElement>(null);
  const numberRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  function update(changes: Partial<ProposeFormValues>) {
    setValues((current) => ({ ...current, ...changes }));
  }

  async function runSearch() {
    const text = search.trim();
    if (text === '' || searchState.status === 'searching') {
      return;
    }
    setSearchState({ status: 'searching' });
    update({ playerId: '' });
    try {
      setSearchState({ status: 'done', result: await onSearch(text) });
    } catch (caught: unknown) {
      setSearchState({ status: 'failed', error: caught });
    }
  }

  function handleSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    // Enter searches instead of sending the proposal.
    if (event.key === 'Enter') {
      event.preventDefault();
      void runSearch();
    }
  }

  function focusField(field: ProposeField) {
    const refs: Readonly<Record<ProposeField, { current: HTMLInputElement | null }>> = {
      player: searchRef,
      firstName: firstNameRef,
      lastName: lastNameRef,
      curp: curpRef,
      notice: noticeRef,
      number: numberRef,
    };
    if (field === 'player' && searchState.status === 'done' && searchState.result.items.length > 0) {
      document.getElementById(`${id}-player-0`)?.focus();
      return;
    }
    refs[field].current?.focus();
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }
    const checked = checkProposeForm(values, leagueToday(new Date()));
    setProblems(checked);
    setError(null);
    const first = firstProposeProblem(checked);
    if (first !== undefined) {
      focusField(first);
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit(toProposeRequest(values));
    } catch (caught: unknown) {
      setError(caught);
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  function togglePosition(position: PlayerPosition, checked: boolean) {
    setValues((current) => ({
      ...current,
      positions: checked
        ? POSITION_OPTIONS.filter((option) => option === position || current.positions.includes(option))
        : current.positions.filter((option) => option !== position),
    }));
  }

  const describedBy = (invalid: boolean, help: string): string => (invalid ? `${help}-error ${help}` : help);
  const firstNameProblem = problems.names === undefined ? undefined : playerProblemText('firstName', problems.names, t);
  const lastNameProblem = problems.names === undefined ? undefined : playerProblemText('lastName', problems.names, t);
  const hasCurp = values.curp.trim() !== '';

  return (
    <section aria-labelledby={`${id}-title`} className="mb-4">
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {t('rosters.form.title')}
      </h2>
      {/* The summary receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <ErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <fieldset className="mb-3">
          <legend className="h6">{t('rosters.form.who')}</legend>
          {(['existing', 'new'] as const satisfies readonly ProposeMode[]).map((mode) => (
            <Form.Check
              key={mode}
              type="radio"
              id={`${id}-mode-${mode}`}
              name={`${id}-mode`}
              className="py-1"
              label={t(mode === 'existing' ? 'rosters.form.existing' : 'rosters.form.new')}
              checked={values.mode === mode}
              onChange={() => {
                update({ mode });
                setProblems(NO_PROBLEMS);
              }}
            />
          ))}
        </fieldset>

        {values.mode === 'existing' ? (
          <div className="mb-3">
            <Form.Group className="mb-2" controlId={`${id}-search`}>
              <Form.Label>{t('rosters.form.search')}</Form.Label>
              <Form.Control
                ref={searchRef}
                type="search"
                size="lg"
                autoComplete="off"
                maxLength={PLAYER_LIMITS.search.maxLength}
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                }}
                onKeyDown={handleSearchKey}
                aria-invalid={problems.player !== undefined && searchState.status !== 'done'}
                aria-describedby={describedBy(problems.player !== undefined, `${id}-player-help`)}
              />
              <Form.Text id={`${id}-player-help`}>{t('rosters.form.searchHelp')}</Form.Text>
            </Form.Group>
            <ActionButton
              type="button"
              icon="search"
              className="mb-2"
              disabled={searchState.status === 'searching'}
              onClick={() => void runSearch()}
            >
              {t('rosters.form.searchSubmit')}
            </ActionButton>
            {/* Announces the result of each search; the list itself is below. */}
            <div role="status" className="mb-2">
              {searchState.status === 'searching' ? t('rosters.form.searching') : null}
              {searchState.status === 'done' && searchState.result.items.length === 0
                ? t('rosters.form.noResults')
                : null}
              {searchState.status === 'done' && searchState.result.items.length > 0
                ? t('rosters.form.found', { count: searchState.result.total })
                : null}
            </div>
            {searchState.status === 'failed' ? <ErrorAlert error={searchState.error} /> : null}
            {searchState.status === 'done' && searchState.result.items.length > 0 ? (
              <fieldset aria-describedby={problems.player === undefined ? undefined : `${id}-player-help-error`}>
                <legend className="h6">{t('rosters.form.results')}</legend>
                {searchState.result.items.map((player, index) => (
                  <Form.Check
                    key={player.id}
                    type="radio"
                    id={`${id}-player-${String(index)}`}
                    name={`${id}-player`}
                    className="py-1"
                    label={`${player.firstName} ${player.lastName}`}
                    checked={values.playerId === player.id}
                    onChange={() => {
                      update({ playerId: player.id });
                    }}
                  />
                ))}
                {searchState.result.total > searchState.result.items.length ? (
                  <p className="small text-body-secondary mb-0">
                    {t('rosters.form.moreResults', { count: searchState.result.items.length })}
                  </p>
                ) : null}
              </fieldset>
            ) : null}
            <div id={`${id}-player-help-error`} className="invalid-feedback d-block">
              {problems.player === undefined ? null : t(problems.player)}
            </div>
          </div>
        ) : (
          <>
            <Form.Group className="mb-3" controlId={`${id}-firstName`}>
              <Form.Label>{t('rosters.form.firstName')}</Form.Label>
              <Form.Control
                ref={firstNameRef}
                size="lg"
                autoComplete="off"
                value={values.firstName}
                onChange={(event) => {
                  update({ firstName: event.target.value });
                }}
                isInvalid={firstNameProblem !== undefined}
                aria-invalid={firstNameProblem !== undefined}
                aria-describedby={firstNameProblem === undefined ? undefined : `${id}-firstName-error`}
              />
              <Form.Control.Feedback type="invalid" id={`${id}-firstName-error`}>
                {firstNameProblem}
              </Form.Control.Feedback>
            </Form.Group>
            <Form.Group className="mb-3" controlId={`${id}-lastName`}>
              <Form.Label>{t('rosters.form.lastName')}</Form.Label>
              <Form.Control
                ref={lastNameRef}
                size="lg"
                autoComplete="off"
                value={values.lastName}
                onChange={(event) => {
                  update({ lastName: event.target.value });
                }}
                isInvalid={lastNameProblem !== undefined}
                aria-invalid={lastNameProblem !== undefined}
                aria-describedby={lastNameProblem === undefined ? undefined : `${id}-lastName-error`}
              />
              <Form.Control.Feedback type="invalid" id={`${id}-lastName-error`}>
                {lastNameProblem}
              </Form.Control.Feedback>
            </Form.Group>
            <Form.Group className="mb-3" controlId={`${id}-curp`}>
              <Form.Label>{t('rosters.form.curp')}</Form.Label>
              {/* Uppercase only to the eye: changing the value while typing would move the caret. */}
              <Form.Control
                ref={curpRef}
                className="text-uppercase"
                size="lg"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={CURP_INPUT_MAX_LENGTH}
                value={values.curp}
                onChange={(event) => {
                  update({ curp: event.target.value });
                }}
                isInvalid={problems.curp !== undefined}
                aria-invalid={problems.curp !== undefined}
                aria-describedby={describedBy(problems.curp !== undefined, `${id}-curp-help`)}
              />
              <Form.Text id={`${id}-curp-help`}>{t('rosters.form.curpHelp')}</Form.Text>
              <Form.Control.Feedback type="invalid" id={`${id}-curp-help-error`}>
                {problems.curp === undefined ? null : t(problems.curp)}
              </Form.Control.Feedback>
            </Form.Group>
            {hasCurp ? (
              <fieldset className="mb-3">
                <legend className="h6">{t('players.identity.notice.title')}</legend>
                <p id={`${id}-notice`}>{t('players.identity.notice.text')}</p>
                <Form.Check className="curp-notice-check" id={`${id}-accept`}>
                  <Form.Check.Input
                    ref={noticeRef}
                    type="checkbox"
                    checked={values.noticeAccepted}
                    onChange={(event) => {
                      update({ noticeAccepted: event.target.checked });
                    }}
                    isInvalid={problems.notice !== undefined}
                    aria-invalid={problems.notice !== undefined}
                    aria-describedby={
                      problems.notice === undefined ? `${id}-notice` : `${id}-accept-error ${id}-notice`
                    }
                  />
                  <Form.Check.Label>{t('players.identity.notice.accept')}</Form.Check.Label>
                </Form.Check>
                <Form.Control.Feedback
                  type="invalid"
                  id={`${id}-accept-error`}
                  className={problems.notice === undefined ? '' : 'd-block'}
                >
                  {problems.notice === undefined ? null : t(problems.notice)}
                </Form.Control.Feedback>
              </fieldset>
            ) : null}
          </>
        )}

        <Form.Group className="mb-3" controlId={`${id}-number`}>
          <Form.Label>{t('rosters.form.number')}</Form.Label>
          <Form.Control
            ref={numberRef}
            size="lg"
            inputMode="numeric"
            autoComplete="off"
            maxLength={2}
            value={values.number}
            onChange={(event) => {
              update({ number: event.target.value });
            }}
            isInvalid={problems.number !== undefined}
            aria-invalid={problems.number !== undefined}
            aria-describedby={describedBy(problems.number !== undefined, `${id}-number-help`)}
          />
          <Form.Text id={`${id}-number-help`}>{t('rosters.form.numberHelp')}</Form.Text>
          <Form.Control.Feedback type="invalid" id={`${id}-number-help-error`}>
            {problems.number === undefined ? null : t(problems.number)}
          </Form.Control.Feedback>
        </Form.Group>

        <fieldset className="mb-3">
          <legend className="h6">{t('rosters.form.positions')}</legend>
          {POSITION_OPTIONS.map((position) => (
            <Form.Check
              key={position}
              type="checkbox"
              id={`${id}-position-${position}`}
              className="py-1"
              label={t(POSITION_TEXTS[position])}
              checked={values.positions.includes(position)}
              onChange={(event) => {
                togglePosition(position, event.target.checked);
              }}
            />
          ))}
        </fieldset>

        <div className="action-group">
          <ActionButton type="submit" variant="primary" icon="check" disabled={submitting}>
            {submitting ? t('rosters.form.submitting') : t('rosters.form.submit')}
          </ActionButton>
          <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
            {t('rosters.form.cancel')}
          </ActionButton>
        </div>
      </Form>
    </section>
  );
}
