import { screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import {
  ParticipantsPicker,
  type ParticipantsPickerProps,
} from '../../../../src/features/game-capture/components/ParticipantsPicker';
import { renderWithProviders } from '../../../helpers/render-with-providers';

const ENTRY_ID = '665f1c2a9b1e8a00ffff0201';
const ROSTER_ID = '665f1c2a9b1e8a00ffff0202';

function renderPicker(overrides: Partial<ParticipantsPickerProps> = {}) {
  const props: ParticipantsPickerProps = {
    idBase: 'fake-home',
    side: 'Local',
    team: 'Fake Lions',
    entryId: ENTRY_ID,
    players: [
      { rosterEntryId: ROSTER_ID, number: 7, player: { id: 'p1', firstName: 'Fake', lastName: 'One' }, stale: false },
    ],
    checked: { [ROSTER_ID]: { teamEntryId: ENTRY_ID, sheetNumber: '12345678901' } },
    longSheetNumbers: [ROSTER_ID],
    onToggle: vi.fn(),
    onSheetNumber: vi.fn(),
    ...overrides,
  };
  renderWithProviders(<ParticipantsPicker {...props} />);
}

describe('participants picker', () => {
  it('marks a too long sheet number with aria-invalid', () => {
    renderPicker();

    expect(screen.getByLabelText('Número en la hoja de #7 (opcional)')).toHaveAttribute('aria-invalid', 'true');
  });

  it('describes a too long sheet number with its error text', () => {
    renderPicker();

    expect(screen.getByLabelText('Número en la hoja de #7 (opcional)')).toHaveAccessibleDescription(
      /Usa a lo más 10 caracteres\./,
    );
  });

  it('describes a valid sheet number only with its help', () => {
    renderPicker({ longSheetNumbers: [], checked: { [ROSTER_ID]: { teamEntryId: ENTRY_ID, sheetNumber: '23/7' } } });

    expect(screen.getByLabelText('Número en la hoja de #7 (opcional)')).toHaveAccessibleDescription(
      'Como está escrito en la hoja, por ejemplo 23/7.',
    );
  });
});
