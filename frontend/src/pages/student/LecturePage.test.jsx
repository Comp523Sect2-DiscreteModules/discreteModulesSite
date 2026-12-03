import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { api } from '../../api.js';
import LecturePage from './LecturePage.jsx';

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
});
