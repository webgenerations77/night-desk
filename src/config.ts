import { z } from 'zod';

export type Contact = { name: string; phone: string };

function parseOnCall(value: string): Contact[] {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [name = '', phone = ''] = part.split('=').map((s) => s.trim());
      if (!name || !/^\+[1-9]\d{7,14}$/.test(phone)) {
        throw new Error('ON_CALL must look like Name=+15555550100,Name=+15555550101');
      }
      return { name, phone };
    });
}

const Env = z.object({
  PUBLIC_URL: z.url({ protocol: /^https$/ }).transform((u) => u.replace(/\/+$/, '')),
  TWILIO_AUTH_TOKEN: z.string().min(1),
  ANTHROPIC_API_KEY: z.string().min(1),
  CLAUDE_MODEL: z.string().min(1),
  ON_CALL: z.string().default('').transform(parseOnCall),
  RENTALS_FILE: z.string().default('data/rentals.example.json'),
  NOTES_FILE: z.string().default('data/notes.jsonl'),
  MAX_CALLS_PER_DAY: z.coerce.number().int().positive().default(100),
  MAX_CALLS_AT_ONCE: z.coerce.number().int().positive().default(5),
  MAX_CALL_MINUTES: z.coerce.number().positive().default(10),
  PORT: z.coerce.number().int().default(8080),
});

export type Config = {
  publicUrl: string;
  twilioAuthToken: string;
  model: string;
  onCall: Contact[];
  maxCallsPerDay: number;
  maxCallsAtOnce: number;
  maxCallMinutes: number;
};

export function loadConfig(env: NodeJS.ProcessEnv) {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    // Names only, never the values.
    const names = [...new Set(parsed.error.issues.map((i) => i.path.join('.')))].join(', ');
    throw new Error(`Missing or wrong settings: ${names}. See .env.example.`);
  }
  const e = parsed.data;
  const config: Config = {
    publicUrl: e.PUBLIC_URL,
    twilioAuthToken: e.TWILIO_AUTH_TOKEN,
    model: e.CLAUDE_MODEL,
    onCall: e.ON_CALL,
    maxCallsPerDay: e.MAX_CALLS_PER_DAY,
    maxCallsAtOnce: e.MAX_CALLS_AT_ONCE,
    maxCallMinutes: e.MAX_CALL_MINUTES,
  };
  return { config, port: e.PORT, rentalsFile: e.RENTALS_FILE, notesFile: e.NOTES_FILE };
}
