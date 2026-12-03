import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { api } from '../../api.js';
import LecturePage from './LecturePage.jsx';
import { getScrollPosition, saveScrollPosition } from '../../progress.js';

vi.mock('../../api.js', () => ({ api: { getModule: vi.fn() } }));
vi.mock('../../components/MathContent.jsx', () => ({
  default: () => null,
  extractHeadings: () => [],
}));

function renderLecture(entry) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/modules/:moduleId" element={<LecturePage />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  // The page waits for MathJax to settle before measuring reading progress;
  // a ready stub keeps that poll from outliving the test.
  window.MathJax = { typesetPromise: () => Promise.resolve() };
  api.getModule.mockReset();
  api.getModule.mockResolvedValue({
    id: 2,
    title: 'Set Theory',
    published: true,
    lessons: [],
    quiz_form_url: null,
  });
});

describe('LecturePage', () => {
  it('offers a way back to the editor after "View as student"', async () => {
    renderLecture({
      pathname: '/modules/2',
      state: { editorPath: '/admin/modules/2' },
    });

    const back = await screen.findByRole('link', { name: /Back to editing/ });
    expect(back).toHaveAttribute('href', '/admin/modules/2');
  });

  it('does not show the editor link to someone who opened the module normally', async () => {
    renderLecture('/modules/2');

    await screen.findByRole('heading', { level: 1, name: 'Set Theory' });
    expect(screen.queryByRole('link', { name: /Back to editing/ })).toBeNull();
  });

  describe('remembering where you left off', () => {
    let scrollTo;
    beforeEach(() => {
      // 4000px tall page in a 1000px window: 3000px of scrolling.
      Object.defineProperty(document.documentElement, 'scrollHeight', {
        configurable: true,
        value: 4000,
      });
      window.innerHeight = 1000;
      scrollTo = vi.fn();
      window.scrollTo = scrollTo;
    });

    it('jumps back to the saved spot when the module is reopened', async () => {
      saveScrollPosition(2, 0.5);
      renderLecture('/modules/2');

      await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 1500));
    });

    it('stays at the top for a module that was never scrolled', async () => {
      renderLecture('/modules/2');

      await screen.findByRole('heading', { level: 1, name: 'Set Theory' });
      await new Promise((r) => setTimeout(r, 50));
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('lets a link to a heading win over the saved spot', async () => {
      saveScrollPosition(2, 0.5);
      renderLecture('/modules/2#lesson-1');

      await screen.findByRole('heading', { level: 1, name: 'Set Theory' });
      await new Promise((r) => setTimeout(r, 50));
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('saves the spot as the reader scrolls, including back up', async () => {
      saveScrollPosition(2, 0.1);
      const { unmount } = renderLecture('/modules/2');
      // The jump back to the saved spot means the page is ready and tracking.
      await waitFor(() => expect(scrollTo).toHaveBeenCalled());

      act(() => {
        window.scrollY = 2400;
        window.dispatchEvent(new Event('scroll'));
      });
      act(() => {
        window.scrollY = 750;
        window.dispatchEvent(new Event('scroll'));
      });
      unmount(); // leaving the module flushes the pending save

      expect(getScrollPosition(2)).toBe(0.25);
    });
  });
});
