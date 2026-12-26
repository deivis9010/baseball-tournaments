import '../../ui/list-page.css';

import { DEFAULT_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';

import type { HttpClient } from '../../http/http-client';
import { useLoad } from '../../http/use-load';
import type { TranslationKey } from '../../i18n/types';
import { useTranslation } from '../../i18n/use-translation';
import { useDocumentTitle } from '../../routing/use-document-title';
import { ActionButton } from '../../ui/ActionButton';
import { ErrorAlert } from '../../ui/ErrorAlert';
import { ListPagination } from '../../ui/ListPagination';
import { LoadingStatus } from '../../ui/LoadingStatus';
import { type AccountFormValues, toCreateUserRequest } from '../account-form';
import { AccountItem, accountName } from '../components/AccountItem';
import { CreateAccountForm } from '../components/CreateAccountForm';
import { SetupLinkPanel } from '../components/SetupLinkPanel';
import { createUser, fetchUsersPage } from '../services/users-api';
import { buildSetupLink } from '../setup-link';

/**
 * Longest email the API accepts (`USER_EMAIL_MAX_LENGTH`, RFC 5321). `maxLength` counts UTF-16 units,
 * never fewer than the API's characters, so the API accepts any text the box lets through.
 */
const EMAIL_SEARCH_MAX_LENGTH = 254;

export interface AccountsPageProps {
  /** Translation key of the app name, used in the tab title. */
  appNameKey: TranslationKey;
  /** The client with the session; the app passes its own (core does not import the app). */
  client: HttpClient;
  /** Path of the reset password page, which the invitation links open (`#token=...`). */
  resetPasswordPath: string;
}

/** The invitation link of the account just created, shown once. It carries the token. */
interface CreatedLink {
  readonly accountName: string;
  readonly link: string;
  readonly expiresAt: string;
}

/**
 * Every account of the platform (`/admin/accounts`), super admin only (the route guard hides it from
 * anyone else; the API checks it again). The list is paged with "previous / next" and searched by the
 * start of the email on submit, not on every key: fewer requests on a phone connection and no list
 * that moves while typing. `useLoad` drops the answer of an older search, so a slow one never replaces
 * a newer one.
 *
 * "New account" opens a form; on success the invitation link is shown once (`SetupLinkPanel`) and the
 * list is searched by the new email, so the account shows up wherever its page is. The link, with its
 * token, lives only in this component's state: never in the address, the router state, the storage or
 * the console. "Done" drops it, and so does leaving or reloading the page (the state is gone).
 */
export function AccountsPage({ appNameKey, client, resetPasswordPath }: AccountsPageProps) {
  const { t } = useTranslation();
  const title = t('accounts.title');
  useDocumentTitle(title, t(appNameKey));

  const [search, setSearch] = useState('');
  const [text, setText] = useState('');
  const [page, setPage] = useState(1);
  /** Pages of the last list shown, so the pagination stays in place while the next page loads. */
  const [knownPages, setKnownPages] = useState(1);
  const inputRef = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedLink | null>(null);
  const newAccountRef = useRef<HTMLButtonElement>(null);
  /** Set when the form or the panel closes, so "New account" receives the focus once it is back. */
  const focusNewAccountRef = useRef(false);
  const searchId = useId();
  const helpId = useId();

  const load = useCallback(
    (signal: AbortSignal) => fetchUsersPage(client, { page, limit: DEFAULT_PAGE_LIMIT, email: search }, signal),
    [client, page, search],
  );
  const { state, retry } = useLoad(load);

  useEffect(() => {
    if (focusNewAccountRef.current && !creating && created === null) {
      focusNewAccountRef.current = false;
      newAccountRef.current?.focus();
    }
  }, [creating, created]);

  const pages = state.status === 'loaded' ? Math.max(1, Math.ceil(state.data.total / DEFAULT_PAGE_LIMIT)) : knownPages;
  const isEmpty = state.status === 'loaded' && state.data.total === 0;

  function applySearch(next: string) {
    setSearch(next);
    setPage(1);
    setKnownPages(1);
  }

  async function handleCreate(values: AccountFormValues) {
    const { user, setupLink } = await createUser(client, toCreateUserRequest(values));
    setCreating(false);
    setCreated({
      accountName: accountName(user),
      link: buildSetupLink(window.location.origin, resetPasswordPath, setupLink.token),
      expiresAt: setupLink.expiresAt,
    });
    setText(user.email);
    if (search === user.email && page === 1) {
      retry();
    } else {
      applySearch(user.email);
    }
  }

  function closeCreation() {
    focusNewAccountRef.current = true;
    setCreating(false);
    setCreated(null);
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    applySearch(text.trim());
  }

  function clear() {
    setText('');
    applySearch('');
    // The button disappears, so the focus goes back to the box.
    inputRef.current?.focus();
  }

  return (
    <Container>
      <header className="list-page-header mb-4">
        <h1>{title}</h1>
        <p className="list-page-lead mb-0">{t('accounts.description')}</p>
      </header>
      {created === null ? null : (
        <SetupLinkPanel
          accountName={created.accountName}
          link={created.link}
          expiresAt={created.expiresAt}
          onDone={closeCreation}
        />
      )}
      {creating ? <CreateAccountForm onSubmit={handleCreate} onCancel={closeCreation} /> : null}
      {creating || created !== null ? null : (
        <ActionButton
          ref={newAccountRef}
          icon="plus"
          className="w-100 mb-4"
          onClick={() => {
            setCreating(true);
          }}
        >
          {t('accounts.create.open')}
        </ActionButton>
      )}
      <Form role="search" className="mb-3" onSubmit={handleSubmit}>
        <Form.Group className="mb-2" controlId={searchId}>
          <Form.Label>{t('accounts.search.label')}</Form.Label>
          <Form.Control
            ref={inputRef}
            type="search"
            size="lg"
            autoComplete="off"
            spellCheck={false}
            maxLength={EMAIL_SEARCH_MAX_LENGTH}
            aria-describedby={helpId}
            value={text}
            onChange={(event) => {
              setText(event.target.value);
            }}
          />
          <Form.Text id={helpId}>{t('accounts.search.help')}</Form.Text>
        </Form.Group>
        <div className="action-group">
          <ActionButton type="submit" icon="search">
            {t('accounts.search.submit')}
          </ActionButton>
          {search === '' ? null : (
            <ActionButton type="button" icon="close" onClick={clear}>
              {t('accounts.search.clear')}
            </ActionButton>
          )}
        </div>
      </Form>
      {state.status === 'loading' ? <LoadingStatus label={t('accounts.loading')} /> : null}
      {state.status === 'failed' ? (
        <>
          <ErrorAlert error={state.error} />
          <ActionButton icon="refresh" className="mb-3" onClick={retry}>
            {t('accounts.retry')}
          </ActionButton>
        </>
      ) : null}
      {/* Always there, so screen readers announce the outcome of each search. */}
      <div role="status">
        {state.status === 'loaded' && search !== '' ? (
          <p className={isEmpty ? 'list-empty text-break' : 'text-break'}>
            {isEmpty
              ? t('accounts.search.noResults', { query: search })
              : t('accounts.search.results', { query: search, total: state.data.total })}
          </p>
        ) : null}
      </div>
      {isEmpty && search === '' ? <p className="list-empty">{t('accounts.empty')}</p> : null}
      {state.status === 'loaded' && state.data.items.length > 0 ? (
        <ul className="list-group mb-3" aria-label={title}>
          {state.data.items.map((account) => (
            <AccountItem key={account.id} account={account} />
          ))}
        </ul>
      ) : null}
      <ListPagination
        page={page}
        pages={pages}
        busy={state.status === 'loading'}
        onPageChange={(next) => {
          setKnownPages(pages);
          setPage(next);
        }}
        label={t('accounts.pagination.label')}
        status={t('accounts.pagination.status', { page, pages })}
        previousLabel={t('accounts.pagination.previous')}
        nextLabel={t('accounts.pagination.next')}
      />
    </Container>
  );
}
