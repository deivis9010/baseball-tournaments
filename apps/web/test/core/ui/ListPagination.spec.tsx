import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ListPagination } from '../../../src/core/ui/ListPagination';

function renderPagination(page: number, pages: number) {
  const onPageChange = vi.fn<(page: number) => void>();
  render(
    <ListPagination
      page={page}
      pages={pages}
      onPageChange={onPageChange}
      label="fake pages"
      status={`${String(page)} / ${String(pages)}`}
      previousLabel="fake previous"
      nextLabel="fake next"
    />,
  );
  return onPageChange;
}

/** A list of 3 pages that really changes page. */
function PagedList() {
  const [page, setPage] = useState(1);
  return (
    <ListPagination
      page={page}
      pages={3}
      onPageChange={setPage}
      label="fake pages"
      status={`${String(page)} / 3`}
      previousLabel="fake previous"
      nextLabel="fake next"
    />
  );
}

describe('ListPagination', () => {
  it('keeps the focus on the pressed button, and moves it to the status when the button gets disabled', async () => {
    const user = userEvent.setup();
    render(<PagedList />);
    const next = screen.getByRole('button', { name: 'fake next' });

    await user.click(next);
    expect(next).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(next).toBeDisabled();
    expect(screen.getByText('3 / 3')).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'fake previous' }));
    await user.keyboard('{Enter}');
    expect(screen.getByText('1 / 3')).toHaveFocus();
  });

  it('renders nothing for a single page', () => {
    renderPagination(1, 1);

    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it.each([
    [1, true, false],
    [2, false, false],
    [3, false, true],
  ])('on page %i of 3 disables only the buttons that lead nowhere', (page, previousDisabled, nextDisabled) => {
    renderPagination(page, 3);

    expect(screen.getByRole('navigation', { name: 'fake pages' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'fake previous' })).toHaveProperty('disabled', previousDisabled);
    expect(screen.getByRole('button', { name: 'fake next' })).toHaveProperty('disabled', nextDisabled);
  });

  it('keeps the way back on a page after the last one', async () => {
    const user = userEvent.setup();
    const onPageChange = renderPagination(2, 1);

    await user.click(screen.getByRole('button', { name: 'fake previous' }));

    expect(onPageChange).toHaveBeenCalledWith(1);
    expect(screen.getByRole('button', { name: 'fake next' })).toBeDisabled();
  });
});
