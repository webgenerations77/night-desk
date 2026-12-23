/** Who is on the phone right now, streamed to open pages. Never what anyone says, and nothing is kept. */
import type { ServerResponse } from 'node:http';

export type LiveCall = {
  /** Which rental, by its place in the rentals list. Null until the caller says. */
  rental: number | null;
  /** demo: nobody is really phoned, a recording stands in. */
  stage: 'talking' | 'phoning' | 'picked-up' | 'demo';
  speaking: 'guest' | 'desk' | null;
  urgent: boolean;
  /** The on-call person being phoned. */
  contact: string | null;
};
export type LiveView = 'owner' | 'public';

/** For the public page only, so a crowd there can never shut the owner out. */
const MAX_PUBLIC = 200;
const LONGEST_CALL_MS = 75 * 60_000;

/** Strangers on the front page never get a rental's or a person's name. */
function describe(call: LiveCall, view: LiveView, rentals: string[]): string {
  if (view === 'public') {
    return {
      talking: call.rental === null ? 'Someone is calling right now.' : 'A guest is on the line right now.',
      phoning: "This one can't wait. Night Desk is calling the on-call person.",
      'picked-up': 'They picked up. The guest is talking with a real person now.',
      demo: "This one can't wait. In this demo nobody's phone rings, but the on-call person would be awake now.",
    }[call.stage];
  }
  const place = call.rental === null ? null : (rentals[call.rental] ?? null);
  const who = call.contact ?? 'The on-call person';
  return {
    talking: place ? `${place} is on the phone now` : 'A guest is on the phone now',
    phoning: `Phoning ${call.contact ?? 'the on-call person'}${place ? ` about ${place}` : ''}`,
    'picked-up': `${who} is talking with the guest${place ? ` at ${place}` : ''}`,
    demo: `Demo: the on-call person would be phoned${place ? ` about ${place}` : ''}`,
  }[call.stage];
}

export function createLive(rentals: string[]) {
  const calls = new Map<string, { call: LiveCall; expires: NodeJS.Timeout }>();
  const watchers = new Map<ServerResponse, LiveView>();
  let saved = 0;

  const snapshot = (view: LiveView) =>
    JSON.stringify({
      calls: [...calls.values()].map(({ call }) => ({
        rental: call.rental,
        stage: call.stage,
        speaking: call.speaking,
        urgent: call.urgent,
        text: describe(call, view, rentals),
      })),
      ...(view === 'owner' ? { saved } : {}),
    });
  const tell = () => {
    const words = { owner: '', public: '' };
    for (const [res, view] of watchers) res.write(`data: ${(words[view] ||= snapshot(view))}\n\n`);
  };
  const end = (callSid: string) => {
    const found = calls.get(callSid);
    if (!found) return;
    clearTimeout(found.expires);
    calls.delete(callSid);
    tell();
  };

  return {
    /** Starts showing a call, or changes what is shown. */
    start(callSid: string) {
      const expires = setTimeout(() => end(callSid), LONGEST_CALL_MS);
      expires.unref();
      calls.set(callSid, { call: { rental: null, stage: 'talking', speaking: null, urgent: false, contact: null }, expires });
      tell();
    },
    update(callSid: string, change: Partial<LiveCall>) {
      const found = calls.get(callSid);
      if (!found) return;
      const next = { ...found.call, ...change };
      if (JSON.stringify(next) === JSON.stringify(found.call)) return;
      found.call = next;
      tell();
    },
    end,
    rentalOf: (callSid: string) => calls.get(callSid)?.call.rental ?? null,
    /** How many notes were saved since the start, so an open notes page knows when to reload. */
    saved: () => saved,
    noteSaved() {
      saved += 1;
      tell();
    },
    watch(res: ServerResponse, view: LiveView) {
      if (view === 'public' && [...watchers.values()].filter((v) => v === 'public').length >= MAX_PUBLIC) {
        res.writeHead(503).end();
        return;
      }
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        'x-accel-buffering': 'no',
        'x-content-type-options': 'nosniff',
      });
      res.write(`data: ${snapshot(view)}\n\n`);
      watchers.set(res, view);
      // Quiet lines keep hosts from closing the stream between calls.
      const beat = setInterval(() => res.write(':\n\n'), 25_000);
      beat.unref();
      res.on('close', () => {
        clearInterval(beat);
        watchers.delete(res);
      });
    },
  };
}
export type Live = ReturnType<typeof createLive>;
