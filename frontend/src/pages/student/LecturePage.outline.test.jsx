import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { api } from '../../api.js';
import LecturePage from './LecturePage.jsx';

vi.mock('../../api.js', () => ({ api: { getModule: vi.fn() } }));

// jsdom has no layout, so each test says where the headings are on screen.
let tops;

beforeEach(() => {
  window.MathJax = { typesetPromise: () => Promise.resolve() };
  window.innerHeight = 1000;
  window.scrollY = 0;
  window.scrollTo = vi.fn();
  Object.defineProperty(document.documentElement, 'scrollHeight', {
    configurable: true,
    value: 4000,
  });
  tops = {};
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
    function () {
      const top = tops[this.id] ?? 5000;
      return { top, bottom: top + 30, height: 30 };
    },
  );
  api.getModule.mockResolvedValue({
    id: 2,
    title: 'Logic',
    published: true,
    quiz_form_url: null,
    lessons: [
      {
        id: 5,
        title: 'Connectives',
        content_md: '## Examples\n\n## Negation\n\n## Examples',
      },
    ],
  });
});

afterEach(() => vi.restoreAllMocks());

async function renderOutline() {
  render(
    <MemoryRouter initialEntries={['/modules/2']}>
      <Routes>
        <Route path="/modules/:moduleId" element={<LecturePage />} />
      </Routes>
    </MemoryRouter>,
  );
  const [sidebar] = await screen.findAllByRole('navigation', {
    name: 'Lesson outline',
  });
  return within(sidebar);
}

function scrollPage(y, positions) {
  tops = positions;
  act(() => {
    window.scrollY = y;
    window.dispatchEvent(new Event('scroll'));
  });
}

const current = (outline) =>
  outline
    .getAllByRole('link')
    .filter((a) => a.getAttribute('aria-current') === 'location')
    .map((a) => a.getAttribute('href'));

describe('LecturePage outline highlight', () => {
  it('follows the reader, telling repeated headings apart', async () => {
    const outline = await renderOutline();

    scrollPage(900, {
      'lesson-5': -800,
      'l5-examples': -500,
      'l5-negation': 100,
      'l5-examples-2': 600,
    });
    await waitFor(() => expect(current(outline)).toEqual(['#l5-negation']));

    scrollPage(1500, {
      'lesson-5': -1400,
      'l5-examples': -1100,
      'l5-negation': -500,
      'l5-examples-2': 100,
    });
    await waitFor(() => expect(current(outline)).toEqual(['#l5-examples-2']));
  });

  it('reaches a last section that cannot scroll to the top', async () => {
    const outline = await renderOutline();

    scrollPage(3000, {
      'lesson-5': -2000,
      'l5-examples': -1500,
      'l5-negation': 200,
      'l5-examples-2': 700,
    });
    await waitFor(() => expect(current(outline)).toEqual(['#l5-examples-2']));
  });

  it('keeps a clicked section current until the reader scrolls by hand', async () => {
    const outline = await renderOutline();
    const bottom = {
      'lesson-5': -2000,
      'l5-examples': -1500,
      'l5-negation': 200,
      'l5-examples-2': 700,
    };

    act(() => outline.getByRole('link', { name: 'Negation' }).click());
    scrollPage(3000, bottom);
    await waitFor(() => expect(current(outline)).toEqual(['#l5-negation']));

    act(() => {
      window.dispatchEvent(new Event('wheel'));
    });
    scrollPage(2999, bottom);
    await waitFor(() => expect(current(outline)).toEqual(['#l5-examples-2']));
  });
});
