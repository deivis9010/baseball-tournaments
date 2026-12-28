import '../../ui/list-page.css';

import {
  DEFAULT_PAGE_LIMIT,
  ERROR_CODES,
  type PasswordSetupLinkResponse,
  USER_STATUSES,
  type UserResponse,
  type UserStatus,
} from '@baseball-tournaments/contracts/core';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';

import { ApiError } from '../../http/api-error';
import type { HttpClient } from '../../http/http-client';
import { useLoad } from '../../http/use-load';
import type { TranslationKey } from '../../i18n/types';
import { useTranslation } from '../../i18n/use-translation';
import { useDocumentTitle } from '../../routing/use-document-title';
import { useSession } from '../../session/use-session';
import { ActionButton } from '../../ui/ActionButton';
import { ErrorAlert } from '../../ui/ErrorAlert';
import { ListPagination } from '../../ui/ListPagination';
import { LoadingStatus } from '../../ui/LoadingStatus';
import { Notice } from '../../ui/Notice';
import { type AccountFormValues, toCreateUserRequest } from '../account-form';
import { AccountItem, accountName } from '../components/AccountItem';
import { CreateAccountForm } from '../components/CreateAccountForm';
import { type SetupLinkKind, SetupLinkPanel } from '../components/SetupLinkPanel';
import { createPasswordSetupLink, createUser, fetchUsersPage, setUserStatus } from '../services/users-api';
import { buildSetupLink } from '../setup-link';

/**
 * Longest email the API accepts (`USER_EMAIL_MAX_LENGTH`, RFC 5321). `maxLength` counts UTF-16 units,
 * never fewer than the API's characters, so the API accepts any text the box lets through.
 */
const EMAIL_SEARCH_MAX_LENGTH = 254;

/** Fewest characters that start a search; a shorter text lists every account (fewer, noisier answers). */
const SEARCH_MIN_LENGTH = 3;

/** Pause after the last key before the list is searched while typing. Enter searches at once. */
const SEARCH_DELAY_MS = 300;

/** The search term of a box text: trimmed, or empty until it has enough characters. */
function searchTermOf(text: string): string {
  const term = text.trim();
  return term.length >= SEARCH_MIN_LENGTH ? term : '';
}

export interface AccountsPageProps {
  /** Translation key of the app name, used in the tab title. */
  appNameKey: TranslationKey;
  /** The client with the session; the app passes its own (core does not import the app). */
  client: HttpClient;
  /** Path of the reset password page, which the invitation links open (`#token=...`). */
  resetPasswordPath: string;
}

/**
 * The link shown once: the invitation of the account just created, or a new link for an existing one.
 * It carries the token.
 */
interface CreatedLink {
  /** Changes with every link, so a new one mounts a fresh panel (focus on its heading, copy state reset). */
  readonly key: number;
  readonly kind: SetupLinkKind;
  /** The account of the link, so `Done` gives the focus back to its "New link". */
  readonly userId: string;
  readonly accountName: string;
  readonly link: string;
  readonly expiresAt: string;
}

/** What the page announces above the list when the account of an action is gone or inactive. */
type PageNotice = 'accounts.newLink.notFound' | 'accounts.newLink.inactive' | 'accounts.status.notFound';

/** An account as the list shows it: the answer of a status change when it is newer than the page read. */
function shownAccount(account: UserResponse, changed: ReadonlyMap<string, UserResponse>): UserResponse {
  const latest = changed.get(account.id);
  return latest !== undefined && Date.parse(latest.updatedAt) > Date.parse(account.updatedAt) ? latest : account;
}

/**
 * Every account of the platform (`/admin/accounts`), super admin only (the route guard hides it from
 * anyone else; the API checks it again). The list is paged with "previous / next". It is searched by the
 * start of the email as the person types, once there are at least `SEARCH_MIN_LENGTH` characters and
 * after a short pause (`SEARCH_DELAY_MS`), so a fast typist sends one request, not one per key. Enter
 * searches at once. `useLoad` drops the answer of an older search, so a slow one never replaces a newer one.
 *
 * "New account" opens a form; on success the invitation link is shown once (`SetupLinkPanel`) and the
 * list is searched by the new email, so the account shows up wherever its page is. The link, with its
 * token, lives only in this component's state: never in the address, the router state, the storage or
 * the console. "Done" drops it, and so does leaving or reloading the page (the state is gone).
 *
 * "New link" on an active account issues a new one-use link to set the password (the earlier ones stop
 * working) and shows it in the same panel, which says the account it is for. Only one link is shown at
 * a time: a new link or a new account replaces it. An account that no longer exists is announced and
 * the list is read again; a deactivated one is announced the same way (the list was stale).
 *
 * "Deactivate" (after a confirmation) and "Reactivate" change the status of an account; the row is
 * updated in place with the answer (it wins over the list only while it is newer, by `updatedAt`). A
 * deactivation voids the account's links, so a link panel of that account is closed: the admin must
 * not send a dead link. Deactivating the signed-in account ends the session here (`signOut`, then the
 * route guard sends to sign in), since the API has already revoked it.
 *
 * One request at a time on the whole page: while a new link or a status change is on its way, every
 * other account's actions and "New account" are disabled (the item of the account in flight is busy
 * itself), so a status change and a new link of the same account never cross, and an answer never
 * opens a panel over the form. `issuingRef` / `changingRef` stop a second request before the next
 * render and are cleared in `finally`.
 */
export function AccountsPage({ appNameKey, client, resetPasswordPath }: AccountsPageProps) {
  const { t } = useTranslation();
  const { state: session, signOut } = useSession();
  const meId = session.status === 'authenticated' ? session.me.id : undefined;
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
  /**
   * Set when the form or the panel closes: the account whose "New link" receives the focus once it is
   * back, or `''` for "New account" (also when that account is no longer in the list).
   */
  const focusTargetRef = useRef<string | null>(null);
  /** The "New link" button of each account in the list, by account id. */
  const newLinkButtons = useRef(new Map<string, HTMLButtonElement>());
  const linkKeyRef = useRef(0);
  /**
   * The account whose new link is on its way. Meanwhile "New account" and the other "New link" are
   * disabled, so the answer never opens a panel over the form or replaces a link not copied yet.
   */
  const [issuingFor, setIssuingFor] = useState<string | null>(null);
  // State updates only show on the next render; the ref stops a second request at once.
  const issuingRef = useRef(false);
  /** The account whose status change is on its way; same lock as `issuingFor`. */
  const [changingFor, setChangingFor] = useState<string | null>(null);
  const changingRef = useRef(false);
  /** The answers of the status changes made here, by account id. */
  const [changed, setChanged] = useState<ReadonlyMap<string, UserResponse>>(() => new Map());
  const [notice, setNotice] = useState<PageNotice | null>(null);
  const noticeRef = useRef<HTMLDivElement>(null);
  const searchId = useId();
  const helpId = useId();

  const load = useCallback(
    (signal: AbortSignal) => fetchUsersPage(client, { page, limit: DEFAULT_PAGE_LIMIT, email: search }, signal),
    [client, page, search],
  );
  const { state, retry } = useLoad(load);

  useEffect(() => {
    const target = focusTargetRef.current;
    if (target !== null && !creating && created === null) {
      focusTargetRef.current = null;
      (newLinkButtons.current.get(target) ?? newAccountRef.current)?.focus();
    }
  }, [creating, created]);

  useEffect(() => {
    if (notice !== null) {
      noticeRef.current?.focus();
    }
  }, [notice]);

  // Search as the person types: once the term changes, wait a moment and then search it. A new key
  // within the pause cancels the timer, so only the last term is searched.
  useEffect(() => {
    const next = searchTermOf(text);
    if (next === search) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setSearch(next);
      setPage(1);
      setKnownPages(1);
    }, SEARCH_DELAY_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [text, search]);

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
    setNotice(null);
    linkKeyRef.current += 1;
    setCreated({
      key: linkKeyRef.current,
      kind: 'invitation',
      userId: user.id,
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

  /** Issues a new link for `account` and shows it; a rejection other than a gone account goes to the item. */
  async function handleNewLink(account: UserResponse) {
    if (issuingRef.current || changingRef.current) {
      return;
    }
    issuingRef.current = true;
    setIssuingFor(account.id);
    let setupLink: PasswordSetupLinkResponse;
    try {
      setupLink = await createPasswordSetupLink(client, account.id);
    } catch (error: unknown) {
      const gone = error instanceof ApiError && error.code === ERROR_CODES.USER_NOT_FOUND;
      const inactive = error instanceof ApiError && error.code === ERROR_CODES.USER_INACTIVE;
      if (!gone && !inactive) {
        throw error;
      }
      // Gone or deactivated meanwhile: say so and read the list again, so it shows the account as it is.
      setNotice(gone ? 'accounts.newLink.notFound' : 'accounts.newLink.inactive');
      retry();
      return;
    } finally {
      issuingRef.current = false;
      setIssuingFor(null);
    }
    setNotice(null);
    linkKeyRef.current += 1;
    setCreated({
      key: linkKeyRef.current,
      kind: 'reset',
      userId: account.id,
      accountName: accountName(account),
      link: buildSetupLink(window.location.origin, resetPasswordPath, setupLink.token),
      expiresAt: setupLink.expiresAt,
    });
  }

  /**
   * Sets the status of `account` and updates its row. Resolves `false` when nothing changed: another
   * request is on its way, or the account is gone (announced, and the list is read again). Any other
   * rejection goes to the item.
   */
  async function handleSetStatus(account: UserResponse, status: UserStatus): Promise<boolean> {
    if (issuingRef.current || changingRef.current) {
      return false;
    }
    changingRef.current = true;
    setChangingFor(account.id);
    let updated: UserResponse;
    try {
      updated = await setUserStatus(client, account.id, status);
    } catch (error: unknown) {
      if (!(error instanceof ApiError && error.code === ERROR_CODES.USER_NOT_FOUND)) {
        throw error;
      }
      setNotice('accounts.status.notFound');
      retry();
      return false;
    } finally {
      changingRef.current = false;
      setChangingFor(null);
    }
    setNotice(null);
    setChanged((current) => new Map(current).set(updated.id, updated));
    if (updated.status === USER_STATUSES.INACTIVE) {
      // The server voided the account's links: a panel still showing one would hand out a dead link.
      setCreated((current) => (current?.userId === updated.id ? null : current));
      if (updated.id === meId) {
        // The API revoked this session too; end it here like a sign out.
        void signOut();
      }
    }
    return true;
  }

  function closeCreation() {
    focusTargetRef.current = created?.kind === 'reset' ? created.userId : '';
    setCreating(false);
    setCreated(null);
  }

  function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    applySearch(searchTermOf(text));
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
      {/* Receives the focus when the account of a new link is gone, because its item may be gone too. */}
      <div ref={noticeRef} tabIndex={-1} role="status">
        {notice === null ? null : <Notice variant="warning">{t(notice)}</Notice>}
      </div>
      {created === null ? null : (
        <SetupLinkPanel
          key={created.key}
          kind={created.kind}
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
          disabled={issuingFor !== null || changingFor !== null}
          onClick={() => {
            setNotice(null);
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
          {state.data.items.map((listed) => {
            const account = shownAccount(listed, changed);
            const inFlight = issuingFor ?? changingFor;
            return (
              <AccountItem
                key={account.id}
                account={account}
                isSelf={account.id === meId}
                // One thing at a time: no new link or status change while the account form is open.
                onNewLink={creating ? undefined : () => handleNewLink(account)}
                onSetStatus={creating ? undefined : (status) => handleSetStatus(account, status)}
                actionsDisabled={inFlight !== null && inFlight !== account.id}
                newLinkRef={(element) => {
                  if (element === null) {
                    newLinkButtons.current.delete(account.id);
                  } else {
                    newLinkButtons.current.set(account.id, element);
                  }
                }}
              />
            );
          })}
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
