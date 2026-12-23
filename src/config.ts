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

function isTimeZone(name: string) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

const Env = z.object({
  PUBLIC_URL: z.url({ protocol: /^https$/ }).transform((u) => u.replace(/\/+$/, '')),
  TWILIO_AUTH_TOKEN: z.string().min(1),
  ANTHROPIC_API_KEY: z.string().min(1),
  CLAUDE_MODEL: z.string().min(1),
  ON_CALL: z.string().default('').transform(parseOnCall),
  RENTALS_FILE: z.string().default('data/rentals.example.json'),
  NOTES_FILE: z.string().default('data/notes.jsonl'),
  // Shown on the front page. Blank leaves it out.
  PHONE_NUMBER: z.string().regex(/^(\+[1-9]\d{7,14})?$/).default(''),
  // Lets anyone on the front page see that a call is happening, but not where or what is said.
  LIVE_FRONT_PAGE: z.enum(['yes', 'no', '']).default('no').transform((v) => v === 'yes'),
  // Blank means the notes page is off.
  NOTES_PASSWORD: z.string().refine((p) => p === '' || p.length >= 12, 'at least 12 characters').default(''),
  TIME_ZONE: z.string().refine(isTimeZone, 'not a time zone').default('America/New_York'),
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
  phoneNumber: string;
  liveFrontPage: boolean;
  notesPassword: string;
  timeZone: string;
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
    phoneNumber: e.PHONE_NUMBER,
    liveFrontPage: e.LIVE_FRONT_PAGE,
    notesPassword: e.NOTES_PASSWORD,
    timeZone: e.TIME_ZONE,
    maxCallsPerDay: e.MAX_CALLS_PER_DAY,
    maxCallsAtOnce: e.MAX_CALLS_AT_ONCE,
    maxCallMinutes: e.MAX_CALL_MINUTES,
  };
  return { config, port: e.PORT, rentalsFile: e.RENTALS_FILE, notesFile: e.NOTES_FILE };
}
