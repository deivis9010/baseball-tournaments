import '../league-roles.css';

import { USER_STATUSES, type UserResponse } from '@baseball-tournaments/contracts/core';
import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, SubmitEvent } from 'react';
import Form from 'react-bootstrap/Form';

import { leagueRoleLabel } from '../../../app/role-labels';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ActionButton } from '../../../core/ui/ActionButton';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { ADMIN_LEAGUE_ROLES, type AdminLeagueRole } from '../league-roles';
import { isStaleAccountError, LeagueRoleErrorAlert } from './LeagueRoleErrorAlert';

/** How many accounts a search shows: enough to choose, few enough for a phone. */
export const ACCOUNT_SEARCH_LIMIT = 10;

/** The longest email the API accepts (RFC 5321); a longer search cannot match. */
const EMAIL_SEARCH_MAX_LENGTH = 254;

/** One search of the accounts by the start of the email: the first accounts and how many match. */
export interface AccountSearchResult {
  readonly items: readonly UserResponse[];
  readonly total: number;
}

/** What the form sends: the chosen account (active) and the role. */
export interface RoleAssignment {
  readonly account: UserResponse;
  readonly role: AdminLeagueRole;
}

export interface AssignRoleFormProps {
  /** Searches the accounts whose email starts with `email`; it should stop when `signal` aborts. */
  onSearch: (email: string, signal: AbortSignal) => Promise<AccountSearchResult>;
  /** Gives the role. A rejection is shown above the form and the choices stay. */
  onSubmit: (assignment: RoleAssignment) => Promise<void>;
  onCancel: () => void;
  /** Disables "Assign" while another action of the page (a removal) is on its way. */
  submitDisabled?: boolean;
}

type SearchState =
  | { readonly status: 'idle' }
  | { readonly status: 'searching' }
  | { readonly status: 'done'; readonly result: AccountSearchResult }
  | { readonly status: 'failed'; readonly error: unknown };

interface Problems {
  readonly account: boolean;
  readonly role: boolean;
}

const NO_PROBLEMS: Problems = { account: false, role: false };

/** The name an account is shown by: its display name, else its email. */
export function accountName(account: UserResponse): string {
  return account.displayName ?? account.email;
}

function isActive(account: UserResponse): boolean {
  return account.status === USER_STATUSES.ACTIVE;
}

/**
 * Form to give an existing account the board or scorer role in the league. The account is found by the
 * start of its email (on the button or Enter, never while typing) and chosen from a list of radio
 * buttons; a deactivated account is listed but cannot be chosen. Then the role, from radio buttons.
 *
 * Only the latest search counts: a new one aborts the previous request, and an answer of an older search
 * is dropped even if it arrives later, so it never replaces the newer list. The heading receives the
 * focus when the form opens; a missing choice moves the focus to its group, and a rejection of the API
 * to the message above the form. A second fast click does not send twice (the ref lock is released in
 * `finally`). After a rejection that says the account is gone or deactivated, the last search runs
 * again, so the list shows the account as it is now.
 */
export function AssignRoleForm({ onSearch, onSubmit, onCancel, submitDisabled = false }: AssignRoleFormProps) {
  const { t } = useTranslation();
  const [search, setSearch] = useState('');
  const [searchState, setSearchState] = useState<SearchState>({ status: 'idle' });
  const [accountId, setAccountId] = useState('');
  const [role, setRole] = useState<AdminLeagueRole | null>(null);
  const [problems, setProblems] = useState<Problems>(NO_PROBLEMS);
  const [error, setError] = useState<unknown>(null);
  const [submitting, setSubmitting] = useState(false);
  // State updates only show on the next render; the ref stops a second fast click at once.
  const submittingRef = useRef(false);
  /** Number of the latest search: an answer of any other one is dropped. */
  const searchSeqRef = useRef(0);
  const searchControllerRef = useRef<AbortController | null>(null);
  /** The text of the last search, to run it again after a rejection. */
  const lastQueryRef = useRef<string | null>(null);

  const id = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
    return () => {
      // No answer is applied after the form closes.
      searchSeqRef.current += 1;
      searchControllerRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (error !== null) {
      errorRef.current?.focus();
    }
  }, [error]);

  async function runSearch(query: string) {
    searchSeqRef.current += 1;
    const seq = searchSeqRef.current;
    searchControllerRef.current?.abort();
    const controller = new AbortController();
    searchControllerRef.current = controller;
    lastQueryRef.current = query;
    setSearchState({ status: 'searching' });
    setAccountId('');
    try {
      const result = await onSearch(query, controller.signal);
      if (seq === searchSeqRef.current) {
        setSearchState({ status: 'done', result });
      }
    } catch (caught: unknown) {
      if (seq === searchSeqRef.current) {
        setSearchState({ status: 'failed', error: caught });
      }
    }
  }

  function handleSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    // Enter searches instead of sending the assignment.
    if (event.key === 'Enter') {
      event.preventDefault();
      void runSearch(search.trim());
    }
  }

  const accounts = searchState.status === 'done' ? searchState.result.items : [];
  const chosen = accounts.find((account) => account.id === accountId && isActive(account));

  function focusFirstProblem(found: Problems) {
    if (found.account) {
      const firstActive = accounts.findIndex(isActive);
      const target =
        firstActive === -1 ? searchRef.current : document.getElementById(`${id}-account-${String(firstActive)}`);
      target?.focus();
      return;
    }
    if (found.role) {
      document.getElementById(`${id}-role-0`)?.focus();
    }
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current || submitDisabled) {
      return;
    }
    const found: Problems = { account: chosen === undefined, role: role === null };
    setProblems(found);
    setError(null);
    if (chosen === undefined || role === null) {
      focusFirstProblem(found);
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSubmit({ account: chosen, role });
    } catch (caught: unknown) {
      setError(caught);
      const query = lastQueryRef.current;
      if (query !== null && isStaleAccountError(caught)) {
        void runSearch(query);
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const accountErrorId = `${id}-account-error`;
  const roleErrorId = `${id}-role-error`;
  const helpId = `${id}-search-help`;

  return (
    <section aria-labelledby={`${id}-title`} className="mb-4">
      <h2 id={`${id}-title`} ref={headingRef} tabIndex={-1}>
        {t('leagueRoles.form.title')}
      </h2>
      {/* The message receives the focus after a failed save; -1 keeps it out of the Tab order. */}
      <div ref={errorRef} tabIndex={-1}>
        {error !== null ? <LeagueRoleErrorAlert error={error} /> : null}
      </div>
      <Form noValidate onSubmit={(event) => void handleSubmit(event)}>
        <div className="mb-3">
          <Form.Group className="mb-2" controlId={`${id}-search`}>
            <Form.Label>{t('leagueRoles.form.search')}</Form.Label>
            <Form.Control
              ref={searchRef}
              type="search"
              size="lg"
              autoComplete="off"
              inputMode="email"
              spellCheck={false}
              maxLength={EMAIL_SEARCH_MAX_LENGTH}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
              }}
              onKeyDown={handleSearchKey}
              aria-describedby={problems.account && accounts.length === 0 ? `${accountErrorId} ${helpId}` : helpId}
            />
            <Form.Text id={helpId}>{t('leagueRoles.form.searchHelp')}</Form.Text>
          </Form.Group>
          <ActionButton
            type="button"
            icon="search"
            className="mb-2"
            disabled={submitting}
            onClick={() => void runSearch(search.trim())}
          >
            {t('leagueRoles.form.searchSubmit')}
          </ActionButton>
          {/* Announces the result of each search; the list itself is below. */}
          <div role="status" className="mb-2">
            {searchState.status === 'searching' ? t('leagueRoles.form.searching') : null}
            {searchState.status === 'done' && accounts.length === 0 ? (
              <span className="list-empty">{t('leagueRoles.form.noResults')}</span>
            ) : null}
            {searchState.status === 'done' && accounts.length > 0
              ? t('leagueRoles.form.found', { count: searchState.result.total })
              : null}
          </div>
          {searchState.status === 'failed' ? <ErrorAlert error={searchState.error} /> : null}
          {accounts.length > 0 ? (
            <fieldset className="mb-2" aria-describedby={problems.account ? accountErrorId : undefined}>
              <legend className="h6">{t('leagueRoles.form.accounts')}</legend>
              {accounts.map((account, index) => (
                <Form.Check
                  key={account.id}
                  type="radio"
                  id={`${id}-account-${String(index)}`}
                  name={`${id}-account`}
                  className="choice-check"
                  disabled={!isActive(account)}
                  checked={accountId === account.id}
                  onChange={() => {
                    setAccountId(account.id);
                    setProblems((current) => ({ ...current, account: false }));
                  }}
                  label={
                    <>
                      <span className="d-block fw-semibold text-break">{accountName(account)}</span>
                      {account.displayName === undefined ? null : (
                        <span className="d-block small text-body-secondary text-break">{account.email}</span>
                      )}
                      {isActive(account) ? null : (
                        <span className="d-block small fw-semibold">{t('leagueRoles.inactiveAccount')}</span>
                      )}
                    </>
                  }
                />
              ))}
              {searchState.status === 'done' && searchState.result.total > accounts.length ? (
                <p className="small text-body-secondary mb-0">
                  {t('leagueRoles.form.moreResults', { count: accounts.length })}
                </p>
              ) : null}
            </fieldset>
          ) : null}
          <div id={accountErrorId} className="invalid-feedback d-block">
            {problems.account ? t('leagueRoles.form.accountRequired') : null}
          </div>
        </div>

        <fieldset className="mb-3" aria-describedby={problems.role ? roleErrorId : undefined}>
          <legend className="h6">{t('leagueRoles.form.role')}</legend>
          {ADMIN_LEAGUE_ROLES.map((option, index) => {
            const labelKey = leagueRoleLabel(option);
            return (
              <Form.Check
                key={option}
                type="radio"
                id={`${id}-role-${String(index)}`}
                name={`${id}-role`}
                className="choice-check"
                label={labelKey === undefined ? option : t(labelKey)}
                checked={role === option}
                onChange={() => {
                  setRole(option);
                  setProblems((current) => ({ ...current, role: false }));
                }}
              />
            );
          })}
          <div id={roleErrorId} className="invalid-feedback d-block">
            {problems.role ? t('leagueRoles.form.roleRequired') : null}
          </div>
        </fieldset>

        <div className="action-group">
          <ActionButton type="submit" variant="primary" icon="check" disabled={submitting || submitDisabled}>
            {submitting ? t('leagueRoles.form.submitting') : t('leagueRoles.form.submit')}
          </ActionButton>
          <ActionButton icon="close" type="button" onClick={onCancel} disabled={submitting}>
            {t('leagueRoles.form.cancel')}
          </ActionButton>
        </div>
      </Form>
    </section>
  );
}
