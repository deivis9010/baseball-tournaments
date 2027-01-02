import { fireEvent, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ScoreFields, type ScoreFieldsProps } from '../../../../src/features/game-capture/components/ScoreFields';
import { renderWithProviders } from '../../../helpers/render-with-providers';

function renderScore(overrides: Partial<ScoreFieldsProps> = {}) {
  const props: ScoreFieldsProps = {
    homeTeam: 'Fake Lions',
    awayTeam: 'Fake Bears',
    homeRuns: 0,
    awayRuns: 0,
    innings: '',
    onHomeRuns: vi.fn(),
    onAwayRuns: vi.fn(),
    onInnings: vi.fn(),
    inningsId: 'fake-innings',
    ...overrides,
  };
  renderWithProviders(<ScoreFields {...props} />);
  return props;
}

describe('score fields', () => {
  it('disables "−" at 0 runs and keeps "+" available', () => {
    renderScore();

    expect(screen.getByRole('button', { name: 'Restar una carrera a Fake Lions' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Sumar una carrera a Fake Lions' })).toBeEnabled();
  });

  it('disables "+" at 99 runs and lets "−" take one away', async () => {
    const user = userEvent.setup();
    const props = renderScore({ homeRuns: 99 });

    await user.click(screen.getByRole('button', { name: 'Restar una carrera a Fake Lions' }));

    expect(screen.getByRole('button', { name: 'Sumar una carrera a Fake Lions' })).toBeDisabled();
    expect(props.onHomeRuns).toHaveBeenCalledWith(98);
  });

  it('keeps typed runs within 0 and 99', () => {
    const props = renderScore();
    const field = screen.getByRole('spinbutton', { name: /Carreras de Fake Bears/ });

    fireEvent.change(field, { target: { value: '150' } });
    fireEvent.change(field, { target: { value: '-3' } });

    expect(props.onAwayRuns).toHaveBeenNthCalledWith(1, 99);
    expect(props.onAwayRuns).toHaveBeenNthCalledWith(2, 0);
  });

  it('describes the innings with the error, then the help', () => {
    renderScore({ inningsProblem: 'Escribe un número entero de entradas entre 1 y 20.' });

    const field = screen.getByLabelText('Entradas jugadas');

    expect(field).toHaveAccessibleDescription('Escribe un número entero de entradas entre 1 y 20. Entre 1 y 20.');
  });

  it('marks invalid innings with aria-invalid, as the other forms of the app do', () => {
    renderScore({ inningsProblem: 'Escribe un número entero de entradas entre 1 y 20.' });

    const field = screen.getByLabelText('Entradas jugadas');

    expect(field).toHaveAttribute('aria-invalid', 'true');
  });

  it('leaves valid innings without aria-invalid', () => {
    renderScore({ innings: '7' });

    expect(screen.getByLabelText('Entradas jugadas')).not.toHaveAttribute('aria-invalid', 'true');
  });
});
