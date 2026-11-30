import { execFile } from 'child_process';
import { mkdtemp, rm, writeFile, readFile } from 'fs/promises';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';

// Turns a PowerPoint into a PDF by running LibreOffice with no window. Browsers
// can't draw .pptx files themselves, and a PDF keeps the slides looking the way
// they were designed (fonts, images, layout), so everything is stored and shown
// as PDF.
//
// LibreOffice is installed in the production image (see the Dockerfile). On a
// dev machine without it, uploading a PowerPoint fails with a clear message and
// PDFs keep working. Point SOFFICE_PATH at soffice(.exe) if it isn't on PATH.

const CONVERT_TIMEOUT_MS = 120_000;

export class ConversionError extends Error {
  constructor(message, { unavailable = false } = {}) {
    super(message);
    this.name = 'ConversionError';
    // True when LibreOffice itself is missing, as opposed to the file being bad.
    this.unavailable = unavailable;
  }
}

const sofficeCommand = () => process.env.SOFFICE_PATH || 'soffice';

// LibreOffice is heavy (hundreds of MB of RAM per run), and the app pod is
// small. Converting one file at a time keeps a burst of uploads from running
// the pod out of memory.
let queue = Promise.resolve();

function runSoffice(args, options) {
  return new Promise((resolve, reject) => {
    execFile(sofficeCommand(), args, options, (err, _stdout, stderr) => {
      if (err) {
        err.stderr = stderr;
        reject(err);
      } else {
        resolve();
      }
    });
  });
}

async function convert(buffer, extension) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'dmra-convert-'));
  try {
    const input = path.join(dir, `slides.${extension}`);
    await writeFile(input, buffer);

    try {
      await runSoffice(
        [
          // A private profile per run: the default one lives in $HOME, which
          // isn't writable under OpenShift's random user id.
          `-env:UserInstallation=${pathToFileURL(path.join(dir, 'profile')).href}`,
          '--headless',
          '--norestore',
          '--convert-to',
          'pdf',
          '--outdir',
          dir,
          input,
        ],
        {
          timeout: CONVERT_TIMEOUT_MS,
          cwd: dir,
          env: { ...process.env, HOME: dir },
          windowsHide: true,
        },
      );
    } catch (err) {
      if (err.code === 'ENOENT') {
        throw new ConversionError(
          'PowerPoint conversion is not available on this server. ' +
            'Export the deck as a PDF and upload that instead.',
          { unavailable: true },
        );
      }
      console.error('LibreOffice conversion failed:', err.message, err.stderr);
      throw new ConversionError(
        err.killed
          ? 'Converting the presentation took too long. Try a smaller file, or export it as a PDF and upload that.'
          : "Couldn't convert that presentation. Make sure it opens in PowerPoint, or export it as a PDF and upload that.",
      );
    }

    try {
      return await readFile(path.join(dir, 'slides.pdf'));
    } catch {
      throw new ConversionError(
        "Couldn't convert that presentation. Make sure it opens in PowerPoint, or export it as a PDF and upload that.",
      );
    }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Converts a presentation file (pptx, ppsx or ppt) to a PDF Buffer.
 * Rejects with a ConversionError whose message is safe to show to the admin.
 */
export function convertToPdf(buffer, extension) {
  const result = queue.then(() => convert(buffer, extension));
  // Keep the queue moving whether or not this conversion fails.
  queue = result.catch(() => {});
  return result;
}
