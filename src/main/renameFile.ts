// Renames an audio file on disk (Rename Audio File… in the details panel). The folder and the
// extension stay the same; only the name changes. Returns the new path or a message the user can act on.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { existingPath, isAudioPath } from './showFile';

export type RenameResult = { newPath: string } | { error: string };

const INVALID = /[<>:"/\\|?*\u0000-\u001F]/;
const RESERVED_WINDOWS = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

export async function renameAudioFile(oldPath: string, requestedName: string): Promise<RenameResult> {
  const source = existingPath(oldPath);
  if (!source) return { error: 'The file could not be found. Use Locate File… first.' };

  const ext = path.extname(source);
  let name = requestedName.trim();
  // The user may type the name with or without the extension; it must stay the same type.
  if (path.extname(name).toLowerCase() === ext.toLowerCase()) name = name.slice(0, name.length - ext.length).trim();
  else if (isAudioPath(name)) return { error: `The file must stay a ${ext} file.` };

  if (!name) return { error: 'Please type a name.' };
  if (INVALID.test(name)) return { error: 'A file name cannot contain any of these characters: \\ / : * ? " < > |' };
  if (name.startsWith('.')) return { error: 'A file name cannot start with a dot.' };
  if (/[. ]$/.test(name)) return { error: 'A file name cannot end with a dot or a space.' };
  if (RESERVED_WINDOWS.test(name)) return { error: `"${name}" is a reserved name on Windows.` };

  const target = path.join(path.dirname(source), name + ext);
  if (target === source) return { newPath: source };
  const sameFile = target.normalize('NFC').toLowerCase() === source.normalize('NFC').toLowerCase(); // only the case changed
  if (!sameFile && fs.existsSync(target)) return { error: `There is already a file called "${name + ext}" in that folder.` };

  try {
    await fs.promises.rename(source, target);
    return { newPath: target };
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EACCES' || code === 'EPERM') return { error: 'You do not have permission to rename this file (or it is read-only).' };
    if (code === 'EBUSY') return { error: 'The file is in use by another program. Close it there and try again.' };
    if (code === 'ENOENT') return { error: 'The file could not be found.' };
    if (code === 'ENAMETOOLONG') return { error: 'The name is too long.' };
    return { error: err instanceof Error ? err.message : String(err) };
  }
}
