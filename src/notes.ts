import { appendFile } from 'node:fs/promises';

export type Note = {
  at: string;
  callSid: string;
  callerPhone: string;
  rental: string;
  guestName: string;
  urgency: 'emergency' | 'morning';
  summary: string;
};

export type SaveNote = (note: Note) => Promise<void>;

/** One line per note, so a crash can never damage the notes already there. */
export const notesFile = (path: string): SaveNote => (note) => appendFile(path, JSON.stringify(note) + '\n');
