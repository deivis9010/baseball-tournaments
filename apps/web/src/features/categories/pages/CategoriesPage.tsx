import '../../../core/ui/list-page.css';

import type { CategoryResponse } from '@baseball-tournaments/contracts/baseball';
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
import {
  type CategoryFormValues,
  categoryFormValuesOf,
  EMPTY_CATEGORY_FORM,
  toCreateCategoryRequest,
  toUpdateCategoryRequest,
} from '../category-form';
import { CategoryForm } from '../components/CategoryForm';
import { CategoryItem } from '../components/CategoryItem';
import {
  type CategoryFilter,
  createCategory,
  deleteCategory,
  fetchCategoryPage,
  updateCategory,
} from '../services/categories-api';

/** What the page shows besides the list: nothing, the create form or the edit form of one category. */
type Editor =
  { readonly mode: 'none' } | { readonly mode: 'create' } | { readonly mode: 'edit'; category: CategoryResponse };

type DoneKey = 'created' | 'updated' | 'deactivated' | 'reactivated' | 'deleted';

/** The last completed change, announced above the list. */
interface Done {
  readonly key: DoneKey;
  readonly name: string;
}

const DONE_TEXTS: Readonly<Record<DoneKey, TranslationKey>> = {
  created: 'categories.done.created',
  updated: 'categories.done.updated',
  deactivated: 'categories.done.deactivated',
  reactivated: 'categories.done.reactivated',
  deleted: 'categories.done.deleted',
};

const FILTERS: readonly CategoryFilter[] = ['all', 'active', 'inactive'];

const FILTER_TEXTS: Readonly<Record<CategoryFilter, TranslationKey>> = {
  all: 'categories.filter.all',
  active: 'categories.filter.active',
  inactive: 'categories.filter.inactive',
};

function isCategoryFilter(value: string): value is CategoryFilter {
  return FILTERS.some((filter) => filter === value);
}

const NO_EDITOR: Editor = { mode: 'none' };

/**
 * The league's category catalog (`/admin/leagues/:leagueId/categories`). Everybody in the league sees
 * the list, filtered by all / active / inactive and paged with "previous / next". An account that may
 * write (board, super admin) also creates, edits, deactivates, reactivates and deletes; a category in
 * use cannot be deleted, so the delete flow offers to deactivate it. After every change the current
 * page is loaded again and the change is announced.
 */
export function CategoriesPage() {
  const { t } = useTranslation();
  const league = useLeague();
  const canWrite = useCanManageLeague();
  const title = t('leagues.sections.categories');
  useDocumentTitle(title, t('app.name'));

  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [page, setPage] = useState(1);
  const [editor, setEditor] = useState<Editor>(NO_EDITOR);
  const [done, setDone] = useState<Done | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const filterId = useId();

  const load = useCallback(
    (signal: AbortSignal) =>
      fetchCategoryPage(apiClient, league.id, { page, limit: DEFAULT_PAGE_LIMIT, filter }, signal),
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
   * After a change: announce it, close the form and load the list again. When the change took the
   * only item of a later page out of the list (deleted, or hidden by the filter), the previous page
   * is loaded instead.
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

  async function handleCreate(values: CategoryFormValues) {
    const created = await createCategory(apiClient, league.id, toCreateCategoryRequest(values));
    finish('created', created.name);
  }

  async function handleUpdate(category: CategoryResponse, values: CategoryFormValues) {
    const body = toUpdateCategoryRequest(category, values);
    if (body === undefined) {
      // Nothing changed: nothing to send.
      setEditor(NO_EDITOR);
      return;
    }
    const updated = await updateCategory(apiClient, league.id, category.id, body);
    finish('updated', updated.name);
  }

  function itemActions(category: CategoryResponse) {
    return {
      onEdit: () => {
        setDone(null);
        setEditor({ mode: 'edit', category });
      },
      onSetActive: async (active: boolean) => {
        const updated = await updateCategory(apiClient, league.id, category.id, { active });
        finish(active ? 'reactivated' : 'deactivated', updated.name, filter !== 'all');
      },
      onDelete: async () => {
        await deleteCategory(apiClient, league.id, category.id);
        finish('deleted', category.name, true);
      },
    };
  }

  return (
    <Container>
      <header className="list-page-header mb-4">
        <h1>{title}</h1>
        <p className="list-page-lead mb-0">{t('categories.description')}</p>
        {canWrite ? null : <p className="text-body-secondary mt-2 mb-0">{t('categories.readOnly')}</p>}
      </header>
      {/* Announces the last change; it receives the focus because the item or form that was used is gone. */}
      <div ref={doneRef} tabIndex={-1} role="status">
        {done === null || editor.mode !== 'none' ? null : (
          <div className="alert alert-success">{t(DONE_TEXTS[done.key], { name: done.name })}</div>
        )}
      </div>
      {editor.mode === 'create' && canWrite ? (
        <CategoryForm
          mode="create"
          initialValues={EMPTY_CATEGORY_FORM}
          onSubmit={handleCreate}
          onCancel={() => {
            setEditor(NO_EDITOR);
          }}
        />
      ) : null}
      {editor.mode === 'edit' && canWrite ? (
        <CategoryForm
          key={editor.category.id}
          mode="edit"
          initialValues={categoryFormValuesOf(editor.category)}
          onSubmit={(values) => handleUpdate(editor.category, values)}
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
              {t('categories.actions.create')}
            </Button>
          ) : null}
          <Form.Group className="mb-3" controlId={filterId}>
            <Form.Label>{t('categories.filter.label')}</Form.Label>
            <Form.Select
              size="lg"
              value={filter}
              onChange={(event) => {
                if (isCategoryFilter(event.target.value)) {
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
          {state.status === 'loading' ? <LoadingStatus label={t('categories.loading')} /> : null}
          {state.status === 'failed' ? (
            <>
              <ErrorAlert error={state.error} />
              <Button size="lg" onClick={retry}>
                {t('categories.retry')}
              </Button>
            </>
          ) : null}
          {state.status === 'loaded' && state.data.items.length === 0 ? (
            <p className="list-empty">{t('categories.empty')}</p>
          ) : null}
          {state.status === 'loaded' && state.data.items.length > 0 ? (
            <ul className="list-group mb-3" aria-label={title}>
              {state.data.items.map((category) => (
                <CategoryItem
                  key={category.id}
                  category={category}
                  actions={canWrite ? itemActions(category) : undefined}
                />
              ))}
            </ul>
          ) : null}
          {/* Also on an empty later page (changed meanwhile by someone else), so there is a way back. */}
          {state.status === 'loaded' && (pages > 1 || page > 1) ? (
            <nav aria-label={t('categories.pagination.label')} className="d-flex align-items-center gap-2">
              <Button
                size="lg"
                variant="outline-primary"
                disabled={page <= 1}
                onClick={() => {
                  setPage(page - 1);
                }}
              >
                {t('categories.pagination.previous')}
              </Button>
              <span className="flex-grow-1 text-center">{t('categories.pagination.status', { page, pages })}</span>
              <Button
                size="lg"
                variant="outline-primary"
                disabled={page >= pages}
                onClick={() => {
                  setPage(page + 1);
                }}
              >
                {t('categories.pagination.next')}
              </Button>
            </nav>
          ) : null}
        </>
      ) : null}
    </Container>
  );
}
