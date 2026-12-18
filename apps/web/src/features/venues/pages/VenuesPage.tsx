import '../../../core/ui/list-page.css';

import type { VenueResponse } from '@baseball-tournaments/contracts/baseball';
import { DEFAULT_PAGE_LIMIT } from '@baseball-tournaments/contracts/core';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Button from 'react-bootstrap/Button';
import Container from 'react-bootstrap/Container';
import Form from 'react-bootstrap/Form';

import { apiClient } from '../../../app/session';
import { useLoad } from '../../../core/http/use-load';
import type { TranslationKey } from '../../../core/i18n/types';
import { useTranslation } from '../../../core/i18n/use-translation';
import { useDocumentTitle } from '../../../core/routing/use-document-title';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';
import { LoadingStatus } from '../../../core/ui/LoadingStatus';
import { useLeague } from '../../leagues/league-context';
import { useCanManageLeague } from '../../leagues/use-can-manage-league';
import { VenueForm } from '../components/VenueForm';
import { VenueItem } from '../components/VenueItem';
import { createVenue, fetchVenuePage, updateVenue, type VenueFilter } from '../services/venues-api';
import {
  EMPTY_VENUE_FORM,
  toCreateVenueRequest,
  toUpdateVenueRequest,
  type VenueFormValues,
  venueFormValuesOf,
} from '../venue-form';

/** What the page shows besides the list: nothing, the create form or the edit form of one venue. */
type Editor = { readonly mode: 'none' } | { readonly mode: 'create' } | { readonly mode: 'edit'; venue: VenueResponse };

type DoneKey = 'created' | 'updated' | 'deactivated' | 'reactivated';

/** The last completed change, announced above the list. */
interface Done {
  readonly key: DoneKey;
  readonly name: string;
}

const DONE_TEXTS: Readonly<Record<DoneKey, TranslationKey>> = {
  created: 'venues.done.created',
  updated: 'venues.done.updated',
  deactivated: 'venues.done.deactivated',
  reactivated: 'venues.done.reactivated',
};

const FILTERS: readonly VenueFilter[] = ['all', 'active', 'inactive'];

const FILTER_TEXTS: Readonly<Record<VenueFilter, TranslationKey>> = {
  all: 'venues.filter.all',
  active: 'venues.filter.active',
  inactive: 'venues.filter.inactive',
};

function isVenueFilter(value: string): value is VenueFilter {
  return FILTERS.some((filter) => filter === value);
}

const NO_EDITOR: Editor = { mode: 'none' };

/**
 * The league's venues (`/admin/leagues/:leagueId/venues`). Everybody in the league sees the list,
 * filtered by all / active / inactive and paged with "previous / next", with a map link for a venue
 * with a location. An account that may write (board, super admin) also creates, edits, deactivates
 * and reactivates; venues are never deleted. After every change the current page is loaded again and
 * the change is announced.
 */
export function VenuesPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const canWrite = useCanManageLeague();
  const title = t('leagues.sections.venues');
  useDocumentTitle(title, t('app.name'));

  const [filter, setFilter] = useState<VenueFilter>('all');
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Editor>(NO_EDITOR);
  const [done, setDone] = useState<Done | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const filterId = useId();

  const load = useCallback(
    (signal: AbortSignal) => fetchVenuePage(apiClient, league.id, { page, limit: DEFAULT_PAGE_LIMIT, filter }, signal),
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

  async function handleCreate(values: VenueFormValues) {
    const created = await createVenue(apiClient, league.id, toCreateVenueRequest(values));
    finish('created', created.name);
  }

  async function handleUpdate(venue: VenueResponse, values: VenueFormValues) {
    const body = toUpdateVenueRequest(venue, values);
    if (body === undefined) {
      // Nothing changed: nothing to send.
      setEditor(NO_EDITOR);
      return;
    }
    const updated = await updateVenue(apiClient, league.id, venue.id, body);
    finish('updated', updated.name);
  }

  function itemActions(venue: VenueResponse) {
    return {
      onEdit: () => {
        setDone(null);
        setEditor({ mode: 'edit', venue });
      },
      onSetActive: async (active: boolean) => {
        const updated = await updateVenue(apiClient, league.id, venue.id, { active });
        finish(active ? 'reactivated' : 'deactivated', updated.name, filter !== 'all');
      },
    };
  }

  return (
    <Container>
      <header className="list-page-header mb-4">
        <h1>{title}</h1>
        <p className="list-page-lead mb-0">{t('venues.description')}</p>
        {canWrite ? null : <p className="text-body-secondary mt-2 mb-0">{t('venues.readOnly')}</p>}
      </header>
      {/* Announces the last change; it receives the focus because the item or form that was used is gone. */}
      <div ref={doneRef} tabIndex={-1} role="status">
        {done === null || editor.mode !== 'none' ? null : (
          <div className="alert alert-success">{t(DONE_TEXTS[done.key], { name: done.name })}</div>
        )}
      </div>
      {editor.mode === 'create' && canWrite ? (
        <VenueForm
          mode="create"
          initialValues={EMPTY_VENUE_FORM}
          onSubmit={handleCreate}
          onCancel={() => {
            setEditor(NO_EDITOR);
          }}
        />
      ) : null}
      {editor.mode === 'edit' && canWrite ? (
        <VenueForm
          key={editor.venue.id}
          mode="edit"
          initialValues={venueFormValuesOf(editor.venue)}
          onSubmit={(values) => handleUpdate(editor.venue, values)}
          onCancel={() => {
            setEditor(NO_EDITOR);
          }}
        />
      ) : null}
      {editor.mode === 'none' ? (
        <>
          {canWrite ? (
            <Button
              size="lg"
              className="w-100 mb-3"
              onClick={() => {
                setDone(null);
                setEditor({ mode: 'create' });
              }}
            >
              {t('venues.actions.create')}
            </Button>
          ) : null}
          <Form.Group className="mb-3" controlId={filterId}>
            <Form.Label>{t('venues.filter.label')}</Form.Label>
            <Form.Select
              size="lg"
              value={filter}
              onChange={(event) => {
                if (isVenueFilter(event.target.value)) {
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
          {state.status === 'loading' ? <LoadingStatus label={t('venues.loading')} /> : null}
          {state.status === 'failed' ? (
            <>
              <ErrorAlert error={state.error} />
              <Button size="lg" onClick={retry}>
                {t('venues.retry')}
              </Button>
            </>
          ) : null}
          {state.status === 'loaded' && state.data.items.length === 0 ? (
            <p className="list-empty">{t('venues.empty')}</p>
          ) : null}
          {state.status === 'loaded' && state.data.items.length > 0 ? (
            <ul className="list-group mb-3" aria-label={title}>
              {state.data.items.map((venue) => (
                <VenueItem key={venue.id} venue={venue} actions={canWrite ? itemActions(venue) : undefined} />
              ))}
            </ul>
          ) : null}
          {/* Also on an empty later page (changed meanwhile by someone else), so there is a way back. */}
          {state.status === 'loaded' && (pages > 1 || page > 1) ? (
            <nav aria-label={t('venues.pagination.label')} className="d-flex align-items-center gap-2">
              <Button
                size="lg"
                variant="outline-primary"
                disabled={page <= 1}
                onClick={() => {
                  setPage(page - 1);
                }}
              >
                {t('venues.pagination.previous')}
              </Button>
              <span className="flex-grow-1 text-center">{t('venues.pagination.status', { page, pages })}</span>
              <Button
                size="lg"
                variant="outline-primary"
                disabled={page >= pages}
                onClick={() => {
                  setPage(page + 1);
                }}
              >
                {t('venues.pagination.next')}
              </Button>
            </nav>
          ) : null}
        </>
      ) : null}
    </Container>
  );
}
