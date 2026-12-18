import { BASEBALL_ERROR_CODES, type CategoryResponse } from '@baseball-tournaments/contracts/baseball';
import { useEffect, useId, useRef, useState } from 'react';
import Badge from 'react-bootstrap/Badge';
import Button from 'react-bootstrap/Button';

import { ApiError } from '../../../core/http/api-error';
import { useTranslation } from '../../../core/i18n/use-translation';
import { ErrorAlert } from '../../../core/ui/ErrorAlert';

export interface CategoryItemActions {
  onEdit: () => void;
  /** Deactivates (`false`) or reactivates (`true`) the category. A rejection is shown in the item. */
  onSetActive: (active: boolean) => Promise<void>;
  /** Deletes the category. A rejection is shown in the item; `CATEGORY_IN_USE` offers to deactivate it. */
  onDelete: () => Promise<void>;
}

export interface CategoryItemProps {
  category: CategoryResponse;
  /** Without them the item is read-only: no edit, (de)activate or delete actions. */
  actions?: CategoryItemActions;
}

/** The delete flow in place: nothing, the confirmation, or the offer to deactivate a category in use. */
type Panel = 'none' | 'confirm' | 'inUse';

type Busy = 'delete' | 'deactivate' | 'toggle' | null;

function isInUse(error: unknown): boolean {
  return error instanceof ApiError && error.code === BASEBALL_ERROR_CODES.CATEGORY_IN_USE;
}

/**
 * One category of the list: name, inactive mark (in text, not only color), slug and description and,
 * for an account that may write, its actions in a group named after the category. Delete asks for
 * confirmation in place; when the API answers `CATEGORY_IN_USE` it offers to deactivate it instead.
 * On success the page reloads the list, which replaces this item.
 */
export function CategoryItem({ category, actions }: CategoryItemProps) {
  const { t } = useTranslation();
  const [panel, setPanel] = useState<Panel>('none');
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<unknown>(null);
  const focusRef = useRef<HTMLDivElement>(null);
  const nameId = useId();

  useEffect(() => {
    // The confirmation, the offer and any error receive the focus, so they are read at once.
    if (panel !== 'none' || error !== null) {
      focusRef.current?.focus();
    }
  }, [panel, error]);

  async function run(action: Exclude<Busy, null>, task: () => Promise<void>) {
    setBusy(action);
    setError(null);
    try {
      await task();
    } catch (caught: unknown) {
      if (action === 'delete' && isInUse(caught)) {
        setPanel('inUse');
      }
      setError(caught);
      setBusy(null);
    }
  }

  function closePanel() {
    setPanel('none');
    setError(null);
  }

  const working = busy !== null;

  function renderPanel(itemActions: CategoryItemActions) {
    return (
      <div ref={focusRef} tabIndex={-1} className="mt-3">
        {panel === 'confirm' ? (
          <p className="fw-semibold">{t('categories.confirmDelete.question', { name: category.name })}</p>
        ) : null}
        {error === null ? null : <ErrorAlert error={error} />}
        <div className="d-flex flex-column flex-sm-row gap-2">
          {panel === 'confirm' ? (
            <Button
              size="lg"
              variant="danger"
              disabled={working}
              onClick={() => void run('delete', itemActions.onDelete)}
            >
              {busy === 'delete' ? t('categories.confirmDelete.deleting') : t('categories.confirmDelete.confirm')}
            </Button>
          ) : null}
          {panel === 'inUse' && category.active ? (
            <Button
              size="lg"
              variant="warning"
              disabled={working}
              onClick={() => void run('deactivate', () => itemActions.onSetActive(false))}
            >
              {busy === 'deactivate'
                ? t('categories.confirmDelete.deactivating')
                : t('categories.confirmDelete.deactivateInstead')}
            </Button>
          ) : null}
          <Button size="lg" variant="outline-secondary" disabled={working} onClick={closePanel}>
            {t('categories.confirmDelete.cancel')}
          </Button>
        </div>
      </div>
    );
  }

  function renderActions(itemActions: CategoryItemActions) {
    return (
      <>
        {error === null ? null : (
          <div ref={focusRef} tabIndex={-1} className="mt-3">
            <ErrorAlert error={error} className="mb-0" />
          </div>
        )}
        <div role="group" aria-labelledby={nameId} className="d-flex flex-wrap gap-2 mt-3">
          <Button size="lg" variant="outline-primary" disabled={working} onClick={itemActions.onEdit}>
            {t('categories.actions.edit')}
          </Button>
          <Button
            size="lg"
            variant="outline-secondary"
            disabled={working}
            onClick={() => void run('toggle', () => itemActions.onSetActive(!category.active))}
          >
            {category.active ? t('categories.actions.deactivate') : t('categories.actions.reactivate')}
          </Button>
          <Button
            size="lg"
            variant="outline-danger"
            disabled={working}
            onClick={() => {
              setError(null);
              setPanel('confirm');
            }}
          >
            {t('categories.actions.delete')}
          </Button>
        </div>
      </>
    );
  }

  return (
    <li className="list-group-item py-3">
      <div className="d-flex flex-wrap align-items-center gap-2">
        <span id={nameId} className="fw-semibold text-break">
          {category.name}
        </span>
        {/* The space keeps the text readable ("Madera Inactiva"); flex hides it. */}{' '}
        {category.active ? null : <Badge bg="secondary">{t('categories.inactive')}</Badge>}
      </div>
      {category.slug === undefined ? null : (
        <p className="mb-0 small text-body-secondary text-break">{category.slug}</p>
      )}
      {category.description === undefined ? null : <p className="mb-0 mt-1 text-break">{category.description}</p>}
      {actions === undefined ? null : panel === 'none' ? renderActions(actions) : renderPanel(actions)}
    </li>
  );
}
