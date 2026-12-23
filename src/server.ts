import Anthropic from '@anthropic-ai/sdk';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { notesFile } from './notes.ts';
import { loadRentals } from './rentals.ts';

try {
  process.loadEnvFile();
} catch {
  // No .env file: the host supplies the settings.
}

const { config, port, rentalsFile, notesFile: file } = loadConfig(process.env);
const { server } = createApp({
  config,
  rentals: loadRentals(rentalsFile),
  client: new Anthropic(),
  notes: notesFile(file),
});
server.listen(port, () => {
  if (!config.notesPassword) console.log('The notes page is off. Set NOTES_PASSWORD to turn it on.');
  console.log(`Night Desk is listening on port ${port}. ${config.onCall.length ? `${config.onCall.length} on call.` : 'Demo mode: nobody is phoned.'}`);
});
