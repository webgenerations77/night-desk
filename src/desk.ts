/** The owner's notes page: read what came in overnight, call the guest back, mark it done. */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Live } from './live.ts';
import type { Note, Notes } from './notes.ts';
import { canvas, escapeHtml, house, liveLine, page, PHONE, POWERED_BY, prettyPhone, show, type Scene } from './page.ts';

const COOKIE = '__Host-night-desk';
const SIGNED_IN_MS = 30 * 24 * 60 * 60_000;
const TRIES = 10;
const TRIES_MS = 15 * 60_000;

const same = (a: string, b: string) =>
  timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());

/** "Today, 2:14 AM" in the owner's own time zone. */
export function when(at: string, now: number, timeZone: string): string {
  const day = (t: number) => new Intl.DateTimeFormat('en-US', { timeZone, dateStyle: 'short' }).format(t);
  const t = Date.parse(at);
  const time = new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric', minute: '2-digit' }).format(t);
  if (day(t) === day(now)) return `Today, ${time}`;
  if (day(t) === day(now - 24 * 60 * 60_000)) return `Yesterday, ${time}`;
  return `${new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', month: 'short', day: 'numeric' }).format(t)}, ${time}`;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function headline(open: Note[]): string {
  const emergencies = open.filter((n) => n.urgency === 'emergency').length;
  const rest = open.length - emergencies;
  const parts = [
    ...(emergencies ? [count(emergencies, 'emergency', 'emergencies')] : []),
    ...(rest ? [count(rest, 'note', 'notes')] : []),
  ];
  return parts.join(', ') || 'All caught up';
}

const DOWN =
  '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

const footer = (signedIn: boolean) =>
  `<footer>${POWERED_BY}${signedIn ? '<form method="post" action="/notes/sign-out"><button>Sign out</button></form>' : ''}</footer>`;

/** The rentals as houses on the shore. A lit window is an open note. */
function shore(rentals: string[], open: Note[]): Scene {
  const waiting = (name: string) => open.filter((n) => n.rental === name);
  const unplaced = open.some((n) => !rentals.includes(n.rental)) ? ['unknown rental'] : [];
  const shown = [...rentals]
    .sort((a, b) => waiting(b).length - waiting(a).length)
    .slice(0, 5)
    .sort((a, b) => rentals.indexOf(a) - rentals.indexOf(b));
  const names = [...shown, ...unplaced];
  return {
    horizon: 0.62,
    moon: [0.82, 0.28],
    lantern: 0.71,
    houses: names.map<Scene['houses'][number]>((name, i) => {
      const notes = name === 'unknown rental' ? open.filter((n) => !rentals.includes(n.rental)) : waiting(name);
      const emergency = notes.some((n) => n.urgency === 'emergency');
      return {
        x: 0.1 + (i * 0.52) / Math.max(1, names.length - 1),
        state: emergency ? 2 : notes.length ? 1 : 0,
        level: emergency ? 0.55 : 0.12,
        rental: rentals.indexOf(name),
      };
    }).concat({ x: 0.94, state: 0, onCall: true }),
  };
}

export function notesPage(notes: Note[], rentals: string[], now: number, timeZone: string, saved = 0) {
  const open = notes.filter((n) => !n.doneAt);
  const done = notes.filter((n) => n.doneAt).slice(0, 50);

  const row = (n: Note) => {
    const guest = n.guestName === 'not given' ? 'Name not given' : n.guestName;
    const reachable = /^\+[1-9]\d{7,14}$/.test(n.callerPhone);
    const phone = reachable ? prettyPhone(n.callerPhone) : 'Number hidden';
    const isDone = Boolean(n.doneAt);
    const rental = n.rental === 'unknown rental' ? 'Rental not known' : n.rental;
    const light = isDone ? 0 : n.urgency === 'emergency' ? 2 : 1;
    return `<li>${house(light)}<div><div class="top"><h3>${escapeHtml(rental)}</h3><time datetime="${escapeHtml(n.at)}">${when(n.at, now, timeZone)}</time></div>
<p class="what">${escapeHtml(n.summary)}</p><p class="who">${escapeHtml(guest)}, <span>${escapeHtml(phone)}</span></p>
<div class="do">${reachable && !isDone ? `<a class="tap solid" href="tel:${n.callerPhone}">${PHONE}Call guest</a>` : ''}
<form method="post" action="/notes/done"><input type="hidden" name="id" value="${escapeHtml(n.id)}"><input type="hidden" name="done" value="${isDone ? 'no' : 'yes'}"><button class="plain" aria-label="${isDone ? 'Put back' : 'Mark done'}: ${escapeHtml(rental)}">${isDone ? 'Put back' : 'Mark done'}</button></form></div></div></li>`;
  };
  const emergencies = open.filter((n) => n.urgency === 'emergency');
  const morning = open.filter((n) => n.urgency === 'morning');
  const title = headline(open);

  return page(
    `${title} | Night Desk`,
    `<div class="shore band">${canvas(shore(rentals, open))}<div class="bar"><a class="mark tap" href="/">Night Desk</a></div></div><div class="desk">
<main>${liveLine('/notes/live', saved)}<h1>${title}</h1>${open.length ? '' : '<p>When a guest calls after hours, their note shows up here and their window lights up.</p>'}
${emergencies.length ? `<section class="alarm"><h2>Emergencies nobody answered</h2><ul class="notes">${emergencies.map(row).join('')}</ul></section>` : ''}
${morning.length ? `<section><h2>Can wait until morning</h2><ul class="notes">${morning.map(row).join('')}</ul></section>` : ''}
${done.length ? `<details><summary>Done (${done.length})${DOWN}</summary><ul class="notes">${done.map(row).join('')}</ul></details>` : ''}</main>${footer(true)}</div>`,
  );
}

const signInPage = (rentals: string[], problem = '') =>
  page(
    'Night Desk',
    `<div class="shore door">${canvas({ ...shore(rentals, []), horizon: 0.46, moon: [0.76, 0.33], moonLevel: 0.25 })}<h1>Night Desk</h1>
<main><form method="post" action="/notes/sign-in"><label for="p">Password for your guests' notes</label>
<input id="p" name="password" type="password" autocomplete="current-password" required${problem ? ' aria-describedby="w" aria-invalid="true"' : ''}>
${problem ? `<p class="wrong" id="w" role="alert">${problem}</p>` : ''}<button class="solid">Sign in</button></form></main>${footer(false)}</div>`,
  );

export type DeskOptions = { notes: Notes; live: Live; rentals: string[]; password: string; publicUrl: string; timeZone: string; now: () => number };

/** Answers the owner's pages. Returns false when the request is not one of them. */
export function createDesk({ notes, live, rentals, password, publicUrl, timeZone, now }: DeskOptions) {
  const origin = new URL(publicUrl).origin;
  // A new password signs everyone out.
  const sign = (expires: string) => createHmac('sha256', password).update(`night-desk:${expires}`).digest('base64url');
  let wrongTries: number[] = [];

  const signedIn = (req: IncomingMessage) => {
    const value = (req.headers.cookie ?? '')
      .split(';')
      .map((c) => c.trim())
      .find((c) => c.startsWith(`${COOKIE}=`))
      ?.slice(COOKIE.length + 1);
    const [expires = '', signature = ''] = (value ?? '').split('.');
    return /^\d+$/.test(expires) && Number(expires) > now() && same(signature, sign(expires));
  };
  const go = (res: ServerResponse, cookie?: string) =>
    res.writeHead(303, { location: '/notes', 'cache-control': 'no-store', ...(cookie ? { 'set-cookie': cookie } : {}) }).end();
  const cookie = (value: string, seconds: number) => `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Lax`;

  return async (
    req: IncomingMessage,
    res: ServerResponse,
    path: string,
    readForm: () => Promise<Record<string, string>>,
  ): Promise<boolean> => {
    if (path !== '/notes' && !path.startsWith('/notes/')) return false;

    if (req.method === 'GET' && path === '/notes') {
      // Counted before the notes are read, so one saved in between still causes a reload.
      const saved = live.saved();
      if (signedIn(req)) show(res, 200, notesPage(await notes.list(), rentals, now(), timeZone, saved));
      else show(res, 200, signInPage(rentals));
      return true;
    }
    if (req.method === 'GET' && path === '/notes/live') {
      if (signedIn(req)) live.watch(res, 'owner');
      else res.writeHead(401).end();
      return true;
    }
    // Only this site's own forms may change anything.
    if (req.method !== 'POST' || req.headers.origin !== origin) {
      res.writeHead(req.method === 'POST' ? 403 : 404).end();
      return true;
    }
    const form = await readForm();

    if (path === '/notes/sign-in') {
      wrongTries = wrongTries.filter((t) => t > now() - TRIES_MS);
      if (wrongTries.length >= TRIES) {
        show(res, 429, signInPage(rentals, 'Too many wrong passwords. Wait 15 minutes, then try again.'));
      } else if (!same(form.password ?? '', password)) {
        wrongTries.push(now());
        show(res, 401, signInPage(rentals, "That password isn't right. Try again."));
      } else {
        const expires = String(now() + SIGNED_IN_MS);
        go(res, cookie(`${expires}.${sign(expires)}`, SIGNED_IN_MS / 1000));
      }
      return true;
    }
    if (path === '/notes/sign-out') return go(res, cookie('', 0)), true;
    if (path === '/notes/done') {
      if (signedIn(req)) {
        const note = (await notes.list()).find((n) => n.id === form.id);
        if (note) await notes.setDone(note.id, form.done !== 'no');
      }
      go(res);
      return true;
    }
    res.writeHead(404).end();
    return true;
  };
}
