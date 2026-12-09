import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import { SessionProvider } from '../../../src/core/session/SessionProvider';
import { useSession } from '../../../src/core/session/use-session';
import { buildMe } from '../../builders/me-response';
import { createFakeSession } from '../../helpers/fake-session';

function StatusProbe() {
  const { state } = useSession();
  return <p>{state.status}</p>;
}

describe('SessionProvider', () => {
  it('restores the session on mount', async () => {
    const { controller } = createFakeSession({ me: buildMe() });

    render(
      <SessionProvider controller={controller}>
        <StatusProbe />
      </SessionProvider>,
    );

    expect(await screen.findByText('authenticated')).toBeInTheDocument();
  });

  it('closes the cross-tab channel on unmount', () => {
    const { controller } = createFakeSession();
    const stop = vi.spyOn(controller, 'stop');
    const { unmount } = render(
      <SessionProvider controller={controller}>
        <StatusProbe />
      </SessionProvider>,
    );

    unmount();

    expect(stop).toHaveBeenCalledOnce();
  });

  it('tries again when the connection comes back while the API was unreachable', async () => {
    let online = false;
    const { controller } = createFakeSession({
      refresh: () =>
        online ? Promise.resolve(null) : Promise.reject(new ApiError({ status: 0, code: 'NETWORK_ERROR' })),
    });
    render(
      <SessionProvider controller={controller}>
        <StatusProbe />
      </SessionProvider>,
    );
    await screen.findByText('unavailable');

    online = true;
    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    expect(await screen.findByText('anonymous')).toBeInTheDocument();
  });

  it('does not restore again when the connection comes back with a known session', async () => {
    const refresh = vi.fn(() => Promise.resolve(null));
    const { controller } = createFakeSession({ refresh });
    render(
      <SessionProvider controller={controller}>
        <StatusProbe />
      </SessionProvider>,
    );
    await screen.findByText('anonymous');

    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    expect(refresh).toHaveBeenCalledOnce();
  });
});

describe('useSession', () => {
  it('fails outside a SessionProvider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    const renderOutside = () => render(<StatusProbe />);

    expect(renderOutside).toThrow('useSession must be used inside a SessionProvider.');
    vi.restoreAllMocks();
  });
});
