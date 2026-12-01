import { useState } from 'react';
import { api } from '../../api.js';
import { CheckIcon } from '../../components/Icons.jsx';

/**
 * The "Video" strip on a lesson card in the editor: paste a YouTube link to add
 * a video above the lesson text, or remove the one that's there. Saves
 * immediately; there is no separate Save step for the lesson.
 */
export default function LessonVideoEditor({ lesson, onChanged }) {
  const [saved, setSaved] = useState(lesson.video_url ?? '');
  const [draft, setDraft] = useState(lesson.video_url ?? '');
  const [saving, setSaving] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  async function save(value) {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const updated = await api.updateLesson(lesson.id, {
        video_url: value.trim(),
      });
      // The server returns the cleaned-up embed URL; show that, not the paste.
      const url = updated.video_url ?? '';
      setSaved(url);
      setDraft(url);
      setPreviewing(false);
      setMessage(url ? 'Video saved.' : 'Video removed.');
      onChanged();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    // Saving an empty box is not a removal; that's what Remove video is for.
    if (!draft.trim()) {
      setError(null);
      setMessage('No link provided, video not updated.');
      return;
    }
    save(draft);
  }

  function handleRemove() {
    if (saved) {
      save('');
      return;
    }
    // Nothing is attached yet, so just clear whatever was typed or pasted.
    setDraft('');
    setError(null);
    setMessage(null);
  }

  const inputId = `lesson-video-${lesson.id}`;

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-3 border-t border-line bg-surface-2/60 px-[18px] py-3.5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h4 className="text-sm font-semibold">Video</h4>
        {saved ? (
          <span className="inline-flex items-center gap-1.5 rounded-sm bg-success-soft px-2 py-0.5 text-xs font-semibold text-success-ink">
            <CheckIcon className="h-3 w-3" /> YouTube video attached
          </span>
        ) : (
          <span className="rounded-sm bg-surface-3 px-2 py-0.5 text-xs font-semibold text-ink-2">
            None attached
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-end gap-2.5">
        <div className="min-w-[16rem] flex-1">
          <label htmlFor={inputId} className="label">
            YouTube link or embed code
          </label>
          <input
            id={inputId}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="https://www.youtube.com/watch?v=…"
            spellCheck={false}
            className="input h-[38px] font-mono text-sm"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="btn btn-sm btn-secondary h-[38px]"
        >
          {saving ? 'Saving…' : saved ? 'Replace video' : 'Save video'}
        </button>
        {saved && (
          <button
            type="button"
            aria-expanded={previewing}
            onClick={() => setPreviewing((p) => !p)}
            className="btn btn-sm btn-ghost h-[38px]"
          >
            {previewing ? 'Hide preview' : 'Preview'}
          </button>
        )}
        <button
          type="button"
          disabled={saving || (!saved && !draft.trim())}
          onClick={handleRemove}
          className="btn btn-sm btn-danger-ghost h-[38px]"
        >
          Remove video
        </button>
      </div>

      {previewing && saved && (
        <div className="aspect-video max-w-xl overflow-hidden rounded-lg border border-line bg-surface-3">
          <iframe
            src={saved}
            title={`Video for ${lesson.title}`}
            className="h-full w-full"
            allowFullScreen
          />
        </div>
      )}

      <div role="status" aria-live="polite" className="text-sm">
        {error && <p className="font-semibold text-danger-ink">{error}</p>}
        {message && (
          <p
            className={`font-semibold ${
              message.startsWith('No link') ? 'text-muted' : 'text-success-ink'
            }`}
          >
            {message}
          </p>
        )}
      </div>
    </form>
  );
}
