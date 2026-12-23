import { randomUUID } from 'node:crypto';
import { appendFile, readFile } from 'node:fs/promises';

export type NewNote = {
  at: string;
  callSid: string;
  callerPhone: string;
  rental: string;
  guestName: string;
  urgency: 'emergency' | 'morning';
  summary: string;
};
export type Note = NewNote & { id: string; doneAt: string | null };

export type SaveNote = (note: NewNote) => Promise<void>;
export type Notes = {
  save: SaveNote;
  /** Newest first. */
  list: () => Promise<Note[]>;
  setDone: (id: string, done: boolean) => Promise<void>;
};

type Line = ({ kind: 'note'; id: string } & NewNote) | { kind: 'done' | 'not-done'; id: string; at: string };

/**
 * One line per event, only ever added to, so a crash can never damage the notes already there.
 * Marking a note done adds a line too.
 */
export function notesFile(path: string): Notes {
  // Starting each line with its own line break keeps a half-written line from spoiling the next.
  const add = (line: Line) => appendFile(path, `\n${JSON.stringify(line)}`);

  return {
    save: (note) => add({ kind: 'note', id: randomUUID(), ...note }),
    setDone: (id, done) => add({ kind: done ? 'done' : 'not-done', id, at: new Date().toISOString() }),
    async list() {
      let text = '';
      try {
        text = await readFile(path, 'utf8');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
      const notes = new Map<string, Note>();
      for (const raw of text.split('\n')) {
        if (!raw.trim()) continue;
        let line: Line;
        try {
          line = JSON.parse(raw) as Line;
        } catch {
          console.error('skipped a damaged line in the notes file');
          continue;
        }
        if (line.kind === 'note') {
          const { kind: _, ...note } = line;
          notes.set(line.id, { ...note, doneAt: null });
        } else {
          const note = notes.get(line.id);
          if (note) note.doneAt = line.kind === 'done' ? line.at : null;
        }
      }
      return [...notes.values()].sort((a, b) => b.at.localeCompare(a.at));
    },
  };
}
