import '../../../core/ui/list-page.css';

import type { UmpireResponse } from '@baseball-tournaments/contracts/baseball';
import { DEFAULT_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';

import { apiClient } from '../../../app/session';
import { useLoad } from '../../../core/http/use-load';
import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { ActionButton } from '../../../core/ui/ActionButton';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { useLeague } from '../../leagues/league-context';
import { useCanManageLeague } from '../../leagues/use-can-manage-league';
import { UmpireForm } from '../components/UmpireForm';
import { UmpireItem } from '../components/UmpireItem';
import { createUmpire, fetchUmpirePage, updateUmpire, type UmpireFilter } from '../services/umpires-api';
import {
  EMPTY_UMPIRE_FORM,
  toCreateUmpireRequest,
  toUpdateUmpireRequest,
  type UmpireFormValues,
  umpireFormValuesOf,
} from '../umpire-form';

/** What the page shows besides the list: nothing, the create form or the edit form of one umpire. */
type Editor =
  { readonly mode: 'none' } | { readonly mode: 'create' } | { readonly mode: 'edit'; umpire: UmpireResponse };

type DoneKey = 'created' | 'updated' | 'deactivated' | 'reactivated';

/** The last completed change, announced above the list. */
interface Done {
  readonly key: DoneKey;
  readonly name: string;
}

const DONE_TEXTS: Readonly<Record<DoneKey, TranslationKey>> = {
  created: 'umpires.done.created',
  updated: 'umpires.done.updated',
  deactivated: 'umpires.done.deactivated',
  reactivated: 'umpires.done.reactivated',
};

const FILTERS: readonly UmpireFilter[] = ['all', 'active', 'inactive'];

const FILTER_TEXTS: Readonly<Record<UmpireFilter, TranslationKey>> = {
  all: 'umpires.filter.all',
  active: 'umpires.filter.active',
  inactive: 'umpires.filter.inactive',
};

function isUmpireFilter(value: string): value is UmpireFilter {
  return FILTERS.some((filter) => filter === value);
}

const NO_EDITOR: Editor = { mode: 'none' };

/**
 * The league's umpire catalog (`/admin/leagues/:leagueId/umpires`). Everybody in the league sees the
 * list, filtered by all / active / inactive and paged with "previous / next". An account that may
 * write (board, super admin) also creates, edits, deactivates and reactivates; umpires are never
 * deleted. After every change the current page is loaded again and the change is announced.
 */
export function UmpiresPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const canWrite = useCanManageLeague();
  const title = t('leagues.sections.umpires');
  useDocumentTitle(title, t('app.name'));

  const [filter, setFilter] = useState<UmpireFilter>('all');
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Editor>(NO_EDITOR);
  const [done, setDone] = useState<Done | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const filterId = useId();

  const load = useCallback(
    (signal: AbortSignal) => fetchUmpirePage(apiClient, league.id, { page, limit: DEFAULT_PAGE_LIMIT, filter }, signal),
    [league.id, page, filter],
  );
  const { state, retry } = useLoad(load);

  const pages = state.status === 'loaded' ? Math.max(1, Math.ceil(state.data.total / DEFAULT_PAGE_LIMIT)) : 1;
  useEffect(() => {
    if (done !== null) {
      doneRef.current?.focus();
    }
  }, [done]);

  /**
   * After a change: announce it, close the form and load the list again. When the change hid the
   * only item of a later page (by the filter), the previous page is loaded instead.
   */
  function finish(key: DoneKey, name: string, leavesList = false) {
    setEditor(NO_EDITOR);
    setDone({ key, name });
    const lastOnPage = state.status === 'loaded' && state.data.items.length === 1 && page > 1;
    if (leavesList && lastOnPage) {
      setPage(page - 1);
    } else {
      retry();
    }
  }

  async function handleCreate(values: UmpireFormValues) {
    const created = await createUmpire(apiClient, league.id, toCreateUmpireRequest(values));
    finish('created', created.name);
  }

  async function handleUpdate(umpire: UmpireResponse, values: UmpireFormValues) {
    const body = toUpdateUmpireRequest(umpire, values);
    if (body === undefined) {
      // Nothing changed: nothing to send.
      setEditor(NO_EDITOR);
      return;
    }
    const updated = await updateUmpire(apiClient, league.id, umpire.id, body);
    finish('updated', updated.name);
  }

  function itemActions(umpire: UmpireResponse) {
    return {
      onEdit: () => {
        setDone(null);
        setEditor({ mode: 'edit', umpire });
      },
      onSetActive: async (active: boolean) => {
        const updated = await updateUmpire(apiClient, league.id, umpire.id, { active });
        finish(active ? 'reactivated' : 'deactivated', updated.name, filter !== 'all');
      },
    };
  }

  return (
    <Container>
      <header className="list-page-header mb-4">
        <h1>{title}</h1>
        <p className="list-page-lead mb-0">{t('umpires.description')}</p>
        {canWrite ? null : <p className="text-body-secondary mt-2 mb-0">{t('umpires.readOnly')}</p>}
      </header>
      {/* Announces the last change; it receives the focus because the item or form that was used is gone. */}
      <div ref={doneRef} tabIndex={-1} role="status">
        {done === null || editor.mode !== 'none' ? null : (
          <div className="alert alert-success">{t(DONE_TEXTS[done.key], { name: done.name })}</div>
        )}
      </div>
      {editor.mode === 'create' && canWrite ? (
        <UmpireForm
          mode="create"
          initialValues={EMPTY_UMPIRE_FORM}
          onSubmit={handleCreate}
          onCancel={() => {
            setEditor(NO_EDITOR);
          }}
        />
      ) : null}
      {editor.mode === 'edit' && canWrite ? (
        <UmpireForm
          key={editor.umpire.id}
          mode="edit"
          initialValues={umpireFormValuesOf(editor.umpire)}
          onSubmit={(values) => handleUpdate(editor.umpire, values)}
          onCancel={() => {
            setEditor(NO_EDITOR);
          }}
        />
      ) : null}
      {editor.mode === 'none' ? (
        <>
          {canWrite ? (
            <ActionButton
              icon="plus"
              className="w-100 mb-3"
              onClick={() => {
                setDone(null);
                setEditor({ mode: 'create' });
              }}
            >
              {t('umpires.actions.create')}
            </ActionButton>
          ) : null}
          <Form.Group className="mb-3" controlId={filterId}>
            <Form.Label>{t('umpires.filter.label')}</Form.Label>
            <Form.Select
              size="lg"
              value={filter}
              onChange={(event) => {
                if (isUmpireFilter(event.target.value)) {
                  setFilter(event.target.value);
                  setPage(1);
                }
              }}
            >
              {FILTERS.map((option) => (
                <option key={option} value={option}>
                  {t(FILTER_TEXTS[option])}
                </option>
              ))}
            </Form.Select>
          </Form.Group>
          {state.status === 'loading' ? <LoadingStatus label={t('umpires.loading')} /> : null}
          {state.status === 'failed' ? (
            <>
              <ErrorAlert error={state.error} />
              <ActionButton icon="play" onClick={retry}>
                {t('umpires.retry')}
              </ActionButton>
            </>
          ) : null}
          {state.status === 'loaded' && state.data.items.length === 0 ? (
            <p className="list-empty">{t('umpires.empty')}</p>
          ) : null}
          {state.status === 'loaded' && state.data.items.length > 0 ? (
            <ul className="list-group mb-3" aria-label={title}>
              {state.data.items.map((umpire) => (
                <UmpireItem key={umpire.id} umpire={umpire} actions={canWrite ? itemActions(umpire) : undefined} />
              ))}
            </ul>
          ) : null}
          {/* Also on an empty later page (changed meanwhile by someone else), so there is a way back. */}
          {state.status === 'loaded' && (pages > 1 || page > 1) ? (
            <nav aria-label={t('umpires.pagination.label')} className="d-flex align-items-center gap-2">
              <ActionButton
                icon="previous"
                disabled={page <= 1}
                onClick={() => {
                  setPage(page - 1);
                }}
              >
                {t('umpires.pagination.previous')}
              </ActionButton>
              <span className="flex-grow-1 text-center">{t('umpires.pagination.status', { page, pages })}</span>
              <ActionButton
                icon="next"
                disabled={page >= pages}
                onClick={() => {
                  setPage(page + 1);
                }}
              >
                {t('umpires.pagination.next')}
              </ActionButton>
            </nav>
          ) : null}
        </>
      ) : null}
    </Container>
  );
}
