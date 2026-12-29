import '../../ui/list-page.css';

import type { OrganizationResponse } from '@baseball-tournaments/contracts/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import Container from 'react-bootstrap/Container';

import type { HttpClient } from '../../http/http-client';
import { useLoad } from '../../http/use-load';
import type { TranslationKey } from '../../i18n/types';
import { useTranslation } from '../../i18n/use-translation';
import { useDocumentTitle } from '../../routing/use-document-title';
import { ActionButton } from '../../ui/ActionButton';
import { ErrorAlert } from '../../ui/ErrorAlert';
import { LoadingStatus } from '../../ui/LoadingStatus';
import { Notice } from '../../ui/Notice';
import { OrganizationForm } from '../components/OrganizationForm';
import { OrganizationItem } from '../components/OrganizationItem';
import {
  EMPTY_ORGANIZATION_FORM,
  type OrganizationFormValues,
  organizationFormValuesOf,
  toCreateOrganizationRequest,
  toUpdateOrganizationRequest,
} from '../organization-form';
import { createOrganization, fetchAllOrganizations, updateOrganization } from '../services/organizations-api';

export interface OrganizationsPageProps {
  /** Translation key of the app name, used in the tab title. */
  appNameKey: TranslationKey;
  /** The client with the session; the app passes its own (core does not import the app). */
  client: HttpClient;
  /** Address of an organization's home; the app builds it, so core does not know the domain routes. */
  homePathOf: (organizationId: string) => string;
}

/** What the page shows besides the list: nothing, the create form or the edit form of one organization. */
type Editor =
  | { readonly mode: 'none' }
  | { readonly mode: 'create' }
  | { readonly mode: 'edit'; readonly organization: OrganizationResponse };

type DoneKey = 'created' | 'updated';

/** The last completed change, announced above the list. */
interface Done {
  readonly key: DoneKey;
  readonly name: string;
}

const DONE_TEXTS: Readonly<Record<DoneKey, TranslationKey>> = {
  created: 'organizations.done.created',
  updated: 'organizations.done.updated',
};

const NO_EDITOR: Editor = { mode: 'none' };

/**
 * Every organization of the platform (`/admin/leagues`), super admin only (the route guard hides it from
 * anyone else; the API checks it again). Each one shows its name, its slug and whether it is inactive,
 * with "Edit" (the form opens in its row) and a link to its home. "New" opens the create form above the
 * list. One form at a time: while one is open, "New" is hidden and the other "Edit" are disabled.
 *
 * After a creation or a change the list is read again and a focused `role="status"` notice confirms it.
 * "Cancel" (or saving without changes) gives the focus back to the button that opened the form.
 *
 * The organization names in `GET /api/me` are read at sign in, so a renamed organization keeps its old
 * name in the session's memberships until the next sign in. The league picker reads the list again
 * each time it opens, so it shows the change at once.
 */
export function OrganizationsPage({ appNameKey, client, homePathOf }: OrganizationsPageProps) {
  const { t } = useTranslation();
  const title = t('organizations.title');
  useDocumentTitle(title, t(appNameKey));

  const [editor, setEditor] = useState<Editor>(NO_EDITOR);
  const [done, setDone] = useState<Done | null>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const newRef = useRef<HTMLButtonElement>(null);
  /** Set when a form closes without a change: the organization whose "Edit" gets the focus, `''` for "New". */
  const focusTargetRef = useRef<string | null>(null);
  /** The "Edit" button of each organization in the list, by id. */
  const editButtons = useRef(new Map<string, HTMLButtonElement>());

  const load = useCallback((signal: AbortSignal) => fetchAllOrganizations(client, signal), [client]);
  const { state, retry } = useLoad(load);

  useEffect(() => {
    if (done !== null) {
      doneRef.current?.focus();
    }
  }, [done]);

  useEffect(() => {
    const target = focusTargetRef.current;
    if (target !== null && editor.mode === 'none') {
      focusTargetRef.current = null;
      (editButtons.current.get(target) ?? newRef.current)?.focus();
    }
  }, [editor]);

  /** Closes the form without a change; the focus goes back to the button that opened it. */
  function closeEditor() {
    focusTargetRef.current = editor.mode === 'edit' ? editor.organization.id : '';
    setEditor(NO_EDITOR);
  }

  /** After a change: close the form, announce it and read the list again. */
  function finish(key: DoneKey, name: string) {
    setEditor(NO_EDITOR);
    setDone({ key, name });
    retry();
  }

  async function handleCreate(values: OrganizationFormValues) {
    const created = await createOrganization(client, toCreateOrganizationRequest(values));
    finish('created', created.name);
  }

  async function handleUpdate(organization: OrganizationResponse, values: OrganizationFormValues) {
    const body = toUpdateOrganizationRequest(organization, values);
    if (body === undefined) {
      // Nothing changed: nothing to send.
      closeEditor();
      return;
    }
    const updated = await updateOrganization(client, organization.id, body);
    finish('updated', updated.name);
  }

  function open(next: Editor) {
    setDone(null);
    setEditor(next);
  }

  return (
    <Container>
      <header className="list-page-header mb-4">
        <h1>{title}</h1>
        <p className="list-page-lead mb-0">{t('organizations.description')}</p>
      </header>
      {/* Announces the last change; it receives the focus because the form that was used is gone. */}
      <div ref={doneRef} tabIndex={-1} role="status">
        {done === null || editor.mode !== 'none' ? null : (
          <Notice variant="success">
            <span className="text-break">{t(DONE_TEXTS[done.key], { name: done.name })}</span>
          </Notice>
        )}
      </div>
      {editor.mode === 'create' ? (
        <OrganizationForm
          mode="create"
          initialValues={EMPTY_ORGANIZATION_FORM}
          onSubmit={handleCreate}
          onCancel={closeEditor}
        />
      ) : null}
      {editor.mode === 'none' ? (
        <ActionButton
          ref={newRef}
          icon="plus"
          className="w-100 mb-4"
          onClick={() => {
            open({ mode: 'create' });
          }}
        >
          {t('organizations.create.open')}
        </ActionButton>
      ) : null}
      {state.status === 'loading' ? <LoadingStatus label={t('organizations.loading')} /> : null}
      {state.status === 'failed' ? (
        <>
          <ErrorAlert error={state.error} />
          <ActionButton icon="refresh" className="mb-3" onClick={retry}>
            {t('organizations.retry')}
          </ActionButton>
        </>
      ) : null}
      {state.status === 'loaded' && state.data.length === 0 ? (
        <p className="list-empty">{t('organizations.empty')}</p>
      ) : null}
      {state.status === 'loaded' && state.data.length > 0 ? (
        <ul className="list-group mb-3" aria-label={title}>
          {state.data.map((organization) => {
            const editing = editor.mode === 'edit' && editor.organization.id === organization.id;
            return (
              <OrganizationItem
                key={organization.id}
                organization={organization}
                homePath={homePathOf(organization.id)}
                editDisabled={editor.mode !== 'none'}
                onEdit={() => {
                  open({ mode: 'edit', organization });
                }}
                editRef={(element) => {
                  if (element === null) {
                    editButtons.current.delete(organization.id);
                  } else {
                    editButtons.current.set(organization.id, element);
                  }
                }}
              >
                {editing ? (
                  <OrganizationForm
                    mode="edit"
                    initialValues={organizationFormValuesOf(organization)}
                    onSubmit={(values) => handleUpdate(organization, values)}
                    onCancel={closeEditor}
                  />
                ) : null}
              </OrganizationItem>
            );
          })}
        </ul>
      ) : null}
    </Container>
  );
}
