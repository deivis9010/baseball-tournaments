import { act, fireEvent, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../../src/core/http/api-error';
import {
  type AccountSearchResult,
  AssignRoleForm,
  type RoleAssignment,
} from '../../../../src/features/league-roles/components/AssignRoleForm';
import { buildUserResponse } from '../../../builders/user-response';
import { renderWithProviders } from '../../../helpers/render-with-providers';

const ANA = buildUserResponse({
  id: '665f1c2a9b1e8a00ffff0101',
  email: 'persona1@example.test',
  displayName: 'Fake Ana',
});
const LUIS = buildUserResponse({
  id: '665f1c2a9b1e8a00ffff0102',
  email: 'persona2@example.test',
  displayName: undefined,
});
const GONE = buildUserResponse({
  id: '665f1c2a9b1e8a00ffff0103',
  email: 'persona3@example.test',
  displayName: 'Fake Off',
  status: 'inactive',
});

function result(items: AccountSearchResult['items'], total = items.length): AccountSearchResult {
  return { items, total };
}

interface Deferred<T> {
  readonly promise: Promise<T>;
  readonly resolve: (value: T) => void;
}

function deferred<T>(): Deferred<T> {
  let resolve = (_value: T): void => undefined;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function setup(
  onSearch = vi.fn((_email: string, _signal: AbortSignal) => Promise.resolve(result([ANA, LUIS, GONE]))),
  onSubmit = vi.fn((_assignment: RoleAssignment) => Promise.resolve()),
) {
  const onCancel = vi.fn();
  const user = userEvent.setup();
  renderWithProviders(<AssignRoleForm onSearch={onSearch} onSubmit={onSubmit} onCancel={onCancel} />);
  return { user, onSearch, onSubmit, onCancel };
}

async function searchFor(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.clear(screen.getByLabelText('Correo de la cuenta'));
  await user.type(screen.getByLabelText('Correo de la cuenta'), `${text}{Enter}`);
}

describe('assign role form', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('focuses its heading when it opens', () => {
    setup();

    expect(screen.getByRole('heading', { level: 2, name: 'Asignar un rol' })).toHaveFocus();
  });

  it('searches by the start of the email on Enter and lists the accounts as radio buttons in a group', async () => {
    const { user, onSearch } = setup();

    await searchFor(user, 'persona');

    const group = await screen.findByRole('group', { name: 'Cuenta' });
    expect(onSearch).toHaveBeenCalledWith('persona', expect.any(AbortSignal));
    expect(within(group).getAllByRole('radio')).toHaveLength(3);
    expect(within(group).getByRole('radio', { name: /Fake Ana/ })).toHaveAccessibleName(/persona1@example\.test/);
    expect(within(group).getByRole('radio', { name: 'persona2@example.test' })).toBeEnabled();
    expect(screen.getByText('Encontramos 3 cuentas.')).toBeInTheDocument();
  });

  it('lists a deactivated account disabled and says so in text', async () => {
    const { user } = setup();

    await searchFor(user, 'persona');

    const radio = await screen.findByRole('radio', { name: /Fake Off/ });
    expect(radio).toBeDisabled();
    expect(radio).toHaveAccessibleName(/Cuenta desactivada/);
  });

  it('does not send a deactivated account even when its radio is clicked', async () => {
    const { user, onSubmit } = setup();
    await searchFor(user, 'persona');
    await user.click(await screen.findByRole('radio', { name: /Fake Off/ }));
    await user.click(screen.getByRole('radio', { name: 'Directivo' }));

    await user.click(screen.getByRole('button', { name: 'Asignar' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('radio', { name: /Fake Off/ })).not.toBeChecked();
    expect(screen.getByRole('group', { name: 'Cuenta' })).toHaveAccessibleDescription(
      'Busca y elige una cuenta activa.',
    );
  });

  it('searches and lists the accounts in english', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <AssignRoleForm onSearch={vi.fn(() => Promise.resolve(result([GONE])))} onSubmit={vi.fn()} onCancel={vi.fn()} />,
      { locale: 'en' },
    );

    await user.type(screen.getByLabelText('Account email'), 'persona{Enter}');

    expect(await screen.findByRole('radio', { name: /Fake Off/ })).toBeDisabled();
    expect(screen.getByRole('group', { name: 'Account' })).toBeInTheDocument();
  });

  it('offers only the board and scorer roles', () => {
    setup();

    const group = screen.getByRole('group', { name: 'Rol' });

    expect(within(group).getAllByRole('radio')).toHaveLength(2);
    expect(within(group).getByRole('radio', { name: 'Directivo' })).toBeInTheDocument();
    expect(within(group).getByRole('radio', { name: 'Anotador' })).toBeInTheDocument();
  });

  it('says when no account matches', async () => {
    const { user } = setup(vi.fn(() => Promise.resolve(result([]))));

    await user.click(screen.getByRole('button', { name: 'Buscar' }));

    expect(
      await screen.findByText('Ninguna cuenta tiene un correo que empiece así. Revisa la búsqueda.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Cuenta' })).not.toBeInTheDocument();
  });

  it('says when only the first accounts are shown', async () => {
    const { user } = setup(vi.fn(() => Promise.resolve(result([ANA, LUIS], 25))));

    await searchFor(user, 'p');

    expect(
      await screen.findByText('Solo se muestran las primeras 2. Escribe más del correo para acotar.'),
    ).toBeInTheDocument();
  });

  it('shows a failed search as an error', async () => {
    const { user } = setup(vi.fn(() => Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' }))));

    await searchFor(user, 'persona');

    expect(await screen.findByRole('alert')).toHaveTextContent('No hay conexión con el servidor.');
  });

  it('shows a loading text while the search is on its way', async () => {
    const pending = deferred<AccountSearchResult>();
    const { user } = setup(vi.fn(() => pending.promise));

    await searchFor(user, 'persona');

    expect(screen.getByText('Buscando cuentas…')).toBeInTheDocument();
    pending.resolve(result([ANA]));
    expect(await screen.findByRole('radio', { name: /Fake Ana/ })).toBeInTheDocument();
  });

  it('keeps the newer list when the answer of an older search arrives later', async () => {
    const older = deferred<AccountSearchResult>();
    const newer = deferred<AccountSearchResult>();
    const onSearch = vi.fn<(email: string, signal: AbortSignal) => Promise<AccountSearchResult>>();
    onSearch.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const { user } = setup(onSearch);
    await searchFor(user, 'persona');
    await searchFor(user, 'persona2');

    newer.resolve(result([LUIS]));
    await screen.findByRole('radio', { name: 'persona2@example.test' });
    // Inside act, so React renders whatever the late answer sets before the assertions run.
    await act(async () => {
      older.resolve(result([ANA, GONE]));
      await older.promise;
    });

    expect(screen.getAllByRole('radio', { name: /example\.test/ })).toHaveLength(1);
    expect(screen.queryByRole('radio', { name: /Fake Ana/ })).not.toBeInTheDocument();
  });

  it('aborts the request of the previous search when a new one starts', async () => {
    const onSearch = vi.fn((_email: string, _signal: AbortSignal) => new Promise<AccountSearchResult>(() => undefined));
    const { user } = setup(onSearch);

    await searchFor(user, 'persona');
    await searchFor(user, 'persona2');

    const signals = onSearch.mock.calls.map(([, signal]) => signal.aborted);
    expect(signals).toEqual([true, false]);
  });

  it('asks for an account and a role, and focuses the first account, when sent without them', async () => {
    const { user, onSubmit } = setup();
    await searchFor(user, 'persona');
    await screen.findByRole('group', { name: 'Cuenta' });

    await user.click(screen.getByRole('button', { name: 'Asignar' }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByRole('group', { name: 'Cuenta' })).toHaveAccessibleDescription(
      'Busca y elige una cuenta activa.',
    );
    expect(screen.getByRole('group', { name: 'Rol' })).toHaveAccessibleDescription('Elige un rol.');
    expect(screen.getByRole('radio', { name: /Fake Ana/ })).toHaveFocus();
  });

  it('focuses the search when there is no account to choose', async () => {
    const { user } = setup();

    await user.click(screen.getByRole('button', { name: 'Asignar' }));

    expect(screen.getByLabelText('Correo de la cuenta')).toHaveFocus();
    expect(screen.getByLabelText('Correo de la cuenta')).toHaveAccessibleDescription(
      /Busca y elige una cuenta activa\./,
    );
  });

  it('sends the chosen account and role once, even after a second fast click', async () => {
    const pending = deferred<undefined>();
    const onSubmit = vi.fn((_assignment: RoleAssignment) => pending.promise);
    const { user } = setup(undefined, onSubmit);
    await searchFor(user, 'persona');
    await user.click(await screen.findByRole('radio', { name: /Fake Ana/ }));
    await user.click(screen.getByRole('radio', { name: 'Anotador' }));
    const submit = screen.getByRole('button', { name: 'Asignar' });

    await user.dblClick(submit);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith({ account: ANA, role: 'scorer' });
    expect(screen.getByRole('button', { name: 'Asignando…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeDisabled();
    pending.resolve(undefined);
  });

  it('sends once when the form is submitted twice before it renders again', async () => {
    const pending = deferred<undefined>();
    const onSubmit = vi.fn((_assignment: RoleAssignment) => pending.promise);
    const { user } = setup(undefined, onSubmit);
    await searchFor(user, 'persona');
    await user.click(await screen.findByRole('radio', { name: /Fake Ana/ }));
    await user.click(screen.getByRole('radio', { name: 'Anotador' }));
    const form = screen.getByRole('button', { name: 'Asignar' }).closest('form');
    if (form === null) throw new Error('the form is missing');

    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });

    expect(onSubmit).toHaveBeenCalledTimes(1);
    await act(async () => {
      pending.resolve(undefined);
      await pending.promise;
    });
  });

  it('shows a rejection above the form, focuses it and lets the user send again', async () => {
    const onSubmit = vi
      .fn((_assignment: RoleAssignment) => Promise.resolve())
      .mockRejectedValueOnce(new ApiError({ status: 409, code: 'MEMBERSHIP_EXISTS' }));
    const { user } = setup(undefined, onSubmit);
    await searchFor(user, 'persona');
    await user.click(await screen.findByRole('radio', { name: /Fake Ana/ }));
    await user.click(screen.getByRole('radio', { name: 'Directivo' }));

    await user.click(screen.getByRole('button', { name: 'Asignar' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Esa cuenta ya tiene ese rol en la liga.');
    expect(alert.parentElement).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Asignar' }));
    expect(onSubmit).toHaveBeenCalledTimes(2);
  });

  it('runs the last search again when the account turned out deactivated', async () => {
    const onSearch = vi
      .fn((_email: string, _signal: AbortSignal) => Promise.resolve(result([ANA])))
      .mockResolvedValueOnce(result([ANA]))
      .mockResolvedValueOnce(result([{ ...ANA, status: 'inactive' }]));
    const onSubmit = vi.fn(() => Promise.reject(new ApiError({ status: 409, code: 'USER_INACTIVE' })));
    const { user } = setup(onSearch, onSubmit);
    await searchFor(user, 'persona1');
    await user.click(await screen.findByRole('radio', { name: /Fake Ana/ }));
    await user.click(screen.getByRole('radio', { name: 'Directivo' }));

    await user.click(screen.getByRole('button', { name: 'Asignar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Esa cuenta está desactivada. Reactívala en Cuentas antes de darle un rol.',
    );
    expect(onSearch).toHaveBeenLastCalledWith('persona1', expect.any(AbortSignal));
    expect(await screen.findByRole('radio', { name: /Cuenta desactivada/ })).toBeDisabled();
  });

  it.each([
    [
      'USER_NOT_FOUND',
      new ApiError({ status: 404, code: 'USER_NOT_FOUND' }),
      'No encontramos esa cuenta. Búscala de nuevo.',
    ],
    [
      'ORGANIZATION_NOT_FOUND',
      new ApiError({ status: 404, code: 'ORGANIZATION_NOT_FOUND' }),
      'No encontramos la organización. Es posible que se haya eliminado.',
    ],
    [
      'a role the app does not know',
      new ApiError({
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'role', constraints: ['isOrganizationRole'] }] },
      }),
      'Ese rol no existe en la liga. Elige Directivo o Anotador.',
    ],
    [
      'another validation problem',
      new ApiError({
        status: 400,
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'userId', constraints: ['isMongoId'] }] },
      }),
      'Algunos datos no son válidos. Revísalos e inténtalo de nuevo.',
    ],
  ])('shows the text of %s', async (_case, rejection, text) => {
    const { user } = setup(
      undefined,
      vi.fn(() => Promise.reject(rejection)),
    );
    await searchFor(user, 'persona');
    await user.click(await screen.findByRole('radio', { name: /Fake Ana/ }));
    await user.click(screen.getByRole('radio', { name: 'Directivo' }));

    await user.click(screen.getByRole('button', { name: 'Asignar' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
  });

  it('shows the role text in english', () => {
    renderWithProviders(<AssignRoleForm onSearch={vi.fn()} onSubmit={vi.fn()} onCancel={vi.fn()} />, {
      locale: 'en',
    });

    const group = screen.getByRole('group', { name: 'Role' });

    expect(within(group).getByRole('radio', { name: 'Board member' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assign' })).toBeInTheDocument();
  });

  it('calls cancel', async () => {
    const { user, onCancel } = setup();

    await user.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
