import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LessonDocumentsEditor from './LessonDocumentsEditor.jsx';
import { api } from '../../api.js';

vi.mock('../../api.js', () => ({
  api: {
    uploadAttachment: vi.fn(),
    renameAttachment: vi.fn(),
    deleteAttachment: vi.fn(),
    getAttachmentFile: vi.fn(),
    reorderAttachments: vi.fn(),
  },
}));
// The preview is the real student viewer, covered by its own tests.
vi.mock('../../components/DocumentViewer.jsx', () => ({
  default: ({ attachment }) => <div>Viewer for {attachment.title}</div>,
}));

const DECK = {
  id: 4,
  title: 'Week 1 deck',
  source_type: 'presentation',
  size_bytes: 2_500_000,
};
const READING = {
  id: 5,
  title: 'Reading',
  source_type: 'pdf',
  size_bytes: 20_000,
};
const lesson = (attachments = []) => ({
  id: 7,
  title: 'Intro',
  attachments,
});
const file = (name) => new File(['x'], name);

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  api.uploadAttachment.mockResolvedValue({});
  api.renameAttachment.mockResolvedValue({});
  api.deleteAttachment.mockResolvedValue(null);
  api.reorderAttachments.mockResolvedValue([]);
});

describe('LessonDocumentsEditor', () => {
  it('invites the first upload when there are no documents', () => {
    render(<LessonDocumentsEditor lesson={lesson()} onChanged={vi.fn()} />);

    expect(screen.getByText(/Drop a PDF or PowerPoint/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Add PDF or PowerPoint/ }),
    ).toBeInTheDocument();
  });

  it('lists documents with their type and size', () => {
    render(
      <LessonDocumentsEditor
        lesson={lesson([DECK, READING])}
        onChanged={vi.fn()}
      />,
    );

    expect(screen.getByDisplayValue('Week 1 deck')).toBeInTheDocument();
    expect(screen.getByText(/Slides · 2.4 MB/)).toBeInTheDocument();
    expect(screen.getByText(/PDF · 20 KB/)).toBeInTheDocument();
  });

  it('uploads each chosen file to this lesson, then reloads', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    render(<LessonDocumentsEditor lesson={lesson()} onChanged={onChanged} />);

    const a = file('notes.pdf');
    const b = file('deck.pptx');
    await user.upload(screen.getByLabelText('Add documents to Intro'), [a, b]);

    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
    expect(api.uploadAttachment).toHaveBeenNthCalledWith(1, 7, a);
    expect(api.uploadAttachment).toHaveBeenNthCalledWith(2, 7, b);
  });

  it('says a presentation is being converted while it uploads', async () => {
    let finish;
    api.uploadAttachment.mockReturnValue(new Promise((r) => (finish = r)));
    render(<LessonDocumentsEditor lesson={lesson()} onChanged={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Add documents to Intro'), {
      target: { files: [file('deck.pptx')] },
    });

    expect(await screen.findByText(/Converting deck.pptx/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Add PDF or PowerPoint/ }),
    ).toBeDisabled();
    finish({});
    await waitFor(() =>
      expect(screen.queryByText(/Converting/)).not.toBeInTheDocument(),
    );
  });

  it('turns away other file types without contacting the server', async () => {
    render(<LessonDocumentsEditor lesson={lesson()} onChanged={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Add documents to Intro'), {
      target: { files: [file('photo.png')] },
    });

    expect(await screen.findByText(/photo.png: only PDF/)).toBeInTheDocument();
    expect(api.uploadAttachment).not.toHaveBeenCalled();
  });

  it('shows the server error and stops the batch', async () => {
    api.uploadAttachment.mockRejectedValueOnce(
      new Error('That file is too large (limit 25 MB).'),
    );
    render(<LessonDocumentsEditor lesson={lesson()} onChanged={vi.fn()} />);

    fireEvent.change(screen.getByLabelText('Add documents to Intro'), {
      target: { files: [file('big.pdf'), file('next.pdf')] },
    });

    expect(
      await screen.findByText(/big.pdf: That file is too large/),
    ).toBeInTheDocument();
    expect(api.uploadAttachment).toHaveBeenCalledTimes(1);
  });

  it('uploads files dropped onto the strip', async () => {
    const onChanged = vi.fn();
    const { container } = render(
      <LessonDocumentsEditor lesson={lesson()} onChanged={onChanged} />,
    );
    const dropped = file('dropped.pdf');

    fireEvent.drop(container.firstChild, {
      dataTransfer: { files: [dropped] },
    });

    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(api.uploadAttachment).toHaveBeenCalledWith(7, dropped);
  });

  it('renames on blur, but only when the title changed', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    render(
      <LessonDocumentsEditor lesson={lesson([DECK])} onChanged={onChanged} />,
    );
    const box = screen.getByDisplayValue('Week 1 deck');

    await user.click(box);
    await user.tab();
    expect(api.renameAttachment).not.toHaveBeenCalled();

    await user.clear(box);
    await user.type(box, 'Lecture 1 slides');
    await user.tab();
    await waitFor(() =>
      expect(api.renameAttachment).toHaveBeenCalledWith(4, 'Lecture 1 slides'),
    );
    expect(onChanged).toHaveBeenCalled();
  });

  it('restores the title instead of saving a blank one', async () => {
    const user = userEvent.setup();
    render(
      <LessonDocumentsEditor lesson={lesson([DECK])} onChanged={vi.fn()} />,
    );
    const box = screen.getByDisplayValue('Week 1 deck');

    await user.clear(box);
    await user.tab();

    expect(api.renameAttachment).not.toHaveBeenCalled();
    expect(box).toHaveValue('Week 1 deck');
  });

  it('previews a document exactly as students see it, and hides it again', async () => {
    const user = userEvent.setup();
    render(
      <LessonDocumentsEditor lesson={lesson([DECK])} onChanged={vi.fn()} />,
    );

    await user.click(screen.getByRole('button', { name: 'Preview' }));
    expect(screen.getByText('Viewer for Week 1 deck')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Hide preview' }));
    expect(screen.queryByText('Viewer for Week 1 deck')).toBeNull();
  });

  it('asks before removing, then deletes and reloads', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    render(
      <LessonDocumentsEditor lesson={lesson([DECK])} onChanged={onChanged} />,
    );

    await user.click(
      screen.getByRole('button', { name: 'Remove Week 1 deck' }),
    );
    expect(api.deleteAttachment).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(api.deleteAttachment).toHaveBeenCalledWith(4));
    expect(onChanged).toHaveBeenCalled();
  });

  it('moves a document up or down and saves the new order', async () => {
    const user = userEvent.setup();
    const onChanged = vi.fn();
    render(
      <LessonDocumentsEditor
        lesson={lesson([DECK, READING])}
        onChanged={onChanged}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Move Reading up' }));

    await waitFor(() =>
      expect(api.reorderAttachments).toHaveBeenCalledWith(7, [5, 4]),
    );
    expect(onChanged).toHaveBeenCalled();
  });

  it('saves the order when a document is dragged onto another', async () => {
    render(
      <LessonDocumentsEditor
        lesson={lesson([DECK, READING])}
        onChanged={vi.fn()}
      />,
    );
    const dataTransfer = { setData: vi.fn(), setDragImage: vi.fn() };
    const target = screen.getByDisplayValue('Week 1 deck').closest('li');

    fireEvent.dragStart(screen.getByTitle('Drag to move Reading'), {
      dataTransfer,
    });
    fireEvent.dragOver(target, { dataTransfer });
    fireEvent.drop(target, { dataTransfer });

    await waitFor(() =>
      expect(api.reorderAttachments).toHaveBeenCalledWith(7, [5, 4]),
    );
  });

  it('only offers reordering when there is more than one document', () => {
    render(
      <LessonDocumentsEditor lesson={lesson([DECK])} onChanged={vi.fn()} />,
    );

    expect(screen.queryByTitle(/Drag to move/)).toBeNull();
    expect(screen.queryByRole('button', { name: /Move .* up/ })).toBeNull();
  });

  it('shows the error and keeps the old order when saving fails', async () => {
    const user = userEvent.setup();
    api.reorderAttachments.mockRejectedValue(new Error('Nope.'));
    render(
      <LessonDocumentsEditor
        lesson={lesson([DECK, READING])}
        onChanged={vi.fn()}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Move Reading up' }));

    expect(await screen.findByText('Nope.')).toBeInTheDocument();
    const titles = screen.getAllByRole('textbox').map((el) => el.value);
    expect(titles).toEqual(['Week 1 deck', 'Reading']);
  });
});
