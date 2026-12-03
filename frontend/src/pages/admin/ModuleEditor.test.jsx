import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { api } from '../../api.js';
import ModuleEditor from './ModuleEditor.jsx';

vi.mock('../../api.js', () => ({
  api: {
    getModule: vi.fn(),
    updateModule: vi.fn(),
    updateLesson: vi.fn(),
    createLesson: vi.fn(),
    reorderLessonSections: vi.fn(),
  },
}));

const RAW = 'https://docs.google.com/forms/d/e/ABC123/viewform';
const FORM = `${RAW}?embedded=true`;

function moduleWith(quizFormUrl) {
  return {
    id: 1,
    title: 'Propositional Logic',
    description: '',
    published: true,
    quiz_form_url: quizFormUrl,
    lessons: [],
  };
}

function renderEditor() {
  return render(
    <MemoryRouter initialEntries={['/admin/modules/1']}>
      <Routes>
        <Route path="/admin/modules/:moduleId" element={<ModuleEditor />} />
      </Routes>
    </MemoryRouter>,
  );
}

const quizField = () =>
  screen.findByLabelText('Quiz link or Google Form embed code');

beforeEach(() => {
  vi.resetAllMocks();
});

describe('ModuleEditor quiz section', () => {
  // FU-10
  it('saves a quiz link and shows the cleaned-up link the server returns', async () => {
    const user = userEvent.setup();
    api.getModule.mockResolvedValue(moduleWith(null));
    api.updateModule.mockResolvedValue({ quiz_form_url: FORM });
    renderEditor();

    const field = await quizField();
    expect(screen.getByText('None attached')).toBeInTheDocument();

    await user.type(field, RAW);
    await user.click(screen.getByRole('button', { name: 'Save quiz' }));

    expect(api.updateModule).toHaveBeenCalledWith(1, { quiz_form_url: RAW });
    expect(await screen.findByText('Quiz saved.')).toBeInTheDocument();
    expect(screen.getByText('Google Form attached')).toBeInTheDocument();
    expect(field).toHaveValue(FORM);
    expect(
      screen.getByRole('link', { name: 'Preview as student' }),
    ).toHaveAttribute('href', '/modules/1/quiz');
  });

  it('shows the server error and saves nothing when validation fails', async () => {
    const user = userEvent.setup();
    api.getModule.mockResolvedValue(moduleWith(null));
    api.updateModule.mockRejectedValue(
      new Error("That isn't a shareable Google Form link."),
    );
    renderEditor();

    await user.type(
      await quizField(),
      'https://docs.google.com/forms/d/ABC/edit',
    );
    await user.click(screen.getByRole('button', { name: 'Save quiz' }));

    expect(
      await screen.findByText("That isn't a shareable Google Form link."),
    ).toBeInTheDocument();
    expect(screen.queryByText('Quiz saved.')).not.toBeInTheDocument();
    expect(screen.getByText('None attached')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Preview as student' }),
    ).not.toBeInTheDocument();
  });

  it('removes an attached quiz by saving an empty value', async () => {
    const user = userEvent.setup();
    api.getModule.mockResolvedValue(moduleWith(FORM));
    api.updateModule.mockResolvedValue({ quiz_form_url: null });
    renderEditor();

    expect(await screen.findByText('Google Form attached')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove quiz' }));

    expect(api.updateModule).toHaveBeenCalledWith(1, { quiz_form_url: '' });
    expect(await screen.findByText('Quiz removed.')).toBeInTheDocument();
    expect(screen.getByText('None attached')).toBeInTheDocument();
    expect(await quizField()).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Remove quiz' })).toBeDisabled();
  });
});

function moduleWithLesson(lesson) {
  return {
    ...moduleWith(null),
    lessons: [
      {
        id: 5,
        title: 'Logic basics',
        content_md: '## Hello\n\nSome text',
        video_url: null,
        attachments: [],
        ...lesson,
      },
    ],
  };
}

describe('ModuleEditor lesson video', () => {
  const EMBED = 'https://www.youtube.com/embed/dQw4w9WgXcQ';

  it('saves a pasted YouTube link and shows the cleaned-up embed URL', async () => {
    const user = userEvent.setup();
    api.getModule.mockResolvedValue(moduleWithLesson());
    api.updateLesson.mockResolvedValue({ id: 5, video_url: EMBED });
    renderEditor();

    const field = await screen.findByLabelText('YouTube link or embed code');
    await user.type(field, 'https://youtu.be/dQw4w9WgXcQ');
    await user.click(screen.getByRole('button', { name: 'Save video' }));

    expect(api.updateLesson).toHaveBeenCalledWith(5, {
      video_url: 'https://youtu.be/dQw4w9WgXcQ',
    });
    expect(await screen.findByText('Video saved.')).toBeInTheDocument();
    expect(field).toHaveValue(EMBED);
    expect(screen.getByText('YouTube video attached')).toBeInTheDocument();
  });

  it('shows the server error when the link is rejected', async () => {
    const user = userEvent.setup();
    api.getModule.mockResolvedValue(moduleWithLesson());
    api.updateLesson.mockRejectedValue(
      new Error('Only YouTube videos are supported.'),
    );
    renderEditor();

    await user.type(
      await screen.findByLabelText('YouTube link or embed code'),
      'https://vimeo.com/1',
    );
    await user.click(screen.getByRole('button', { name: 'Save video' }));

    expect(
      await screen.findByText('Only YouTube videos are supported.'),
    ).toBeInTheDocument();
    expect(
      screen.queryByText('YouTube video attached'),
    ).not.toBeInTheDocument();
  });

  it('removes an attached video by saving an empty value', async () => {
    const user = userEvent.setup();
    api.getModule.mockResolvedValue(moduleWithLesson({ video_url: EMBED }));
    api.updateLesson.mockResolvedValue({ id: 5, video_url: null });
    renderEditor();

    expect(
      await screen.findByText('YouTube video attached'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove video' }));

    expect(api.updateLesson).toHaveBeenCalledWith(5, { video_url: '' });
    expect(await screen.findByText('Video removed.')).toBeInTheDocument();
    expect(screen.getByLabelText('YouTube link or embed code')).toHaveValue('');
  });
});

describe('ModuleEditor clear all', () => {
  async function openEditor(user) {
    api.getModule.mockResolvedValue(moduleWithLesson());
    renderEditor();
    await user.click(
      await screen.findByRole('button', { name: 'Edit content' }),
    );
    return screen.getByLabelText('Write');
  }

  it('asks before emptying the text, and Cancel keeps it', async () => {
    const user = userEvent.setup();
    const box = await openEditor(user);
    expect(box).toHaveValue('## Hello\n\nSome text');

    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(
      screen.getByRole('alertdialog', { name: 'Delete all Markdown text?' }),
    ).toBeInTheDocument();
    expect(box).toHaveValue('## Hello\n\nSome text');

    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Cancel',
      }),
    );
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(box).toHaveValue('## Hello\n\nSome text');
  });

  it('empties the box on confirm without saving until Save lesson', async () => {
    const user = userEvent.setup();
    const box = await openEditor(user);

    await user.click(screen.getByRole('button', { name: 'Clear all' }));
    await user.click(screen.getByRole('button', { name: 'Delete all text' }));

    expect(box).toHaveValue('');
    expect(api.updateLesson).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Clear all' })).toBeDisabled();
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument();
  });
});

describe('ModuleEditor new lesson', () => {
  it('starts with no text', async () => {
    const user = userEvent.setup();
    api.getModule.mockResolvedValue(moduleWith(null));
    api.createLesson.mockResolvedValue({ id: 9 });
    renderEditor();

    await user.click(await screen.findByRole('button', { name: /Add lesson/ }));

    expect(api.createLesson).toHaveBeenCalledWith({
      module_id: 1,
      title: 'New lesson',
      content_md: '',
    });
  });
});

describe('ModuleEditor lesson section order', () => {
  const sectionNames = () =>
    screen
      .getAllByRole('group', { name: /, section \d of 3$/ })
      .map((el) => el.getAttribute('aria-label').split(',')[0]);

  it('lists the video, text and documents in the order students see them', async () => {
    api.getModule.mockResolvedValue(
      moduleWithLesson({ section_order: ['documents', 'text', 'video'] }),
    );
    renderEditor();

    await screen.findByText('Students see these top to bottom.');
    expect(sectionNames()).toEqual([
      'Slides & documents',
      'Lesson text',
      'Video',
    ]);
  });

  it('defaults to video, text, documents when never reordered', async () => {
    api.getModule.mockResolvedValue(moduleWithLesson());
    renderEditor();

    await screen.findByText('Students see these top to bottom.');
    expect(sectionNames()).toEqual([
      'Video',
      'Lesson text',
      'Slides & documents',
    ]);
  });

  it('saves the new order when a section is moved with its arrow button', async () => {
    const user = userEvent.setup();
    const saved = ['text', 'video', 'documents'];
    api.getModule
      .mockResolvedValueOnce(moduleWithLesson())
      .mockResolvedValue(moduleWithLesson({ section_order: saved }));
    api.reorderLessonSections.mockResolvedValue({
      id: 5,
      section_order: saved,
    });
    renderEditor();

    await user.click(
      await screen.findByRole('button', { name: 'Move Lesson text up' }),
    );

    expect(api.reorderLessonSections).toHaveBeenCalledWith(5, saved);
    expect(
      await screen.findByText(/Moved Lesson text to position 1/),
    ).toBeInTheDocument();
    expect(sectionNames()).toEqual([
      'Lesson text',
      'Video',
      'Slides & documents',
    ]);
  });

  it('cannot move the first section up or the last one down', async () => {
    api.getModule.mockResolvedValue(moduleWithLesson());
    renderEditor();

    expect(
      await screen.findByRole('button', { name: 'Move Video up' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Move Slides & documents down' }),
    ).toBeDisabled();
  });

  it('puts a section where it is dropped after dragging its handle', async () => {
    const saved = ['documents', 'video', 'text'];
    api.getModule
      .mockResolvedValueOnce(moduleWithLesson())
      .mockResolvedValue(moduleWithLesson({ section_order: saved }));
    api.reorderLessonSections.mockResolvedValue({
      id: 5,
      section_order: saved,
    });
    renderEditor();

    await screen.findByText('Students see these top to bottom.');
    const handle = screen.getByTitle('Drag to move Slides & documents');
    const target = screen.getByRole('group', { name: /^Video, section 1/ });
    const dataTransfer = { setData: vi.fn(), setDragImage: vi.fn() };

    fireEvent.dragStart(handle, { dataTransfer });
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    await vi.waitFor(() =>
      expect(api.reorderLessonSections).toHaveBeenCalledWith(5, saved),
    );
  });

  it('puts the old order back and says why when saving fails', async () => {
    const user = userEvent.setup();
    api.getModule.mockResolvedValue(moduleWithLesson());
    api.reorderLessonSections.mockRejectedValue(new Error('Server is down.'));
    renderEditor();

    await user.click(
      await screen.findByRole('button', { name: 'Move Lesson text up' }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Server is down.',
    );
    expect(sectionNames()).toEqual([
      'Video',
      'Lesson text',
      'Slides & documents',
    ]);
  });
});
