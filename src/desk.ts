/** The owner's notes page: read what came in overnight, call the guest back, mark it done. */
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Note, Notes } from './notes.ts';

const COOKIE = '__Host-night-desk';
const SIGNED_IN_MS = 30 * 24 * 60 * 60_000;
const TRIES = 10;
const TRIES_MS = 15 * 60_000;

const logo = readFileSync(new URL('../public/sc-logo.png', import.meta.url));

export const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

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

const prettyPhone = (phone: string) => phone.replace(/^\+1(\d{3})(\d{3})(\d{4})$/, '($1) $2-$3');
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

const CSS = `
:root{color-scheme:light dark;
--bg:light-dark(oklch(.985 .004 250),oklch(.19 .02 255));
--ink:light-dark(oklch(.25 .03 255),oklch(.94 .008 250));
--quiet:light-dark(oklch(.47 .03 255),oklch(.76 .02 250));
--line:light-dark(oklch(.89 .01 250),oklch(.33 .025 255));
--act:light-dark(oklch(.42 .1 255),oklch(.82 .08 245));
--on-act:light-dark(oklch(.99 0 0),oklch(.2 .03 255));
--press:light-dark(oklch(.94 .01 250),oklch(.27 .025 255));
--alarm:light-dark(oklch(.955 .025 25),oklch(.27 .06 22));
--alarm-ink:light-dark(oklch(.45 .17 27),oklch(.85 .09 25));
--alarm-line:light-dark(oklch(.87 .05 25),oklch(.42 .08 22))}
*{box-sizing:border-box}
::selection{background:var(--act);color:var(--on-act)}
body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.5 Roboto,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-text-size-adjust:100%}
main,footer{max-width:40rem;margin:0 auto;padding:0 max(1rem,env(safe-area-inset-right)) 0 max(1rem,env(safe-area-inset-left))}
main{padding-top:max(1.75rem,env(safe-area-inset-top))}
h1{font-size:1.75rem;line-height:1.2;font-weight:700;letter-spacing:-.015em;margin:0;text-wrap:balance}
h1+p{color:var(--quiet);margin:.25rem 0 0}
h2{font-size:1.125rem;line-height:1.3;margin:0}
h3{font-size:1.0625rem;line-height:1.35;margin:0;overflow-wrap:anywhere}
section{margin-top:2rem}
.alarm{background:var(--alarm);border-radius:14px;padding:1rem;margin-inline:-.25rem;--line:var(--alarm-line)}
.alarm h2{color:var(--alarm-ink)}
ul{list-style:none;margin:0;padding:0}
li{padding:1rem 0;border-top:1px solid var(--line)}
h2+ul{margin-top:.75rem}
.alarm li:last-child{padding-bottom:0}
.top{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:0 1rem}
.top time,.who{color:var(--quiet);font-size:.9375rem;font-variant-numeric:tabular-nums}
.alarm .top time,.alarm .who{color:var(--ink)}
li p{margin:.375rem 0 0;max-width:65ch;overflow-wrap:anywhere}
.do{display:flex;flex-wrap:wrap;gap:.625rem;margin-top:.875rem}
.do>*{flex:1 1 8.5rem}
button,.call{display:flex;align-items:center;justify-content:center;gap:.5rem;width:100%;min-height:48px;padding:.625rem .75rem;border-radius:10px;border:1px solid transparent;font:inherit;font-weight:600;white-space:nowrap;text-decoration:none;cursor:pointer;touch-action:manipulation;transition:background-color .15s,filter .15s}
.call,.go{background:var(--act);color:var(--on-act)}
.plain{background:transparent;color:var(--ink);border-color:color-mix(in oklab,var(--ink) 45%,transparent)}
.call:hover,.go:hover{filter:brightness(1.1)}
.plain:hover,.plain:active{background:var(--press)}
.call:active,.go:active{filter:brightness(.9)}
.alarm .plain:hover,.alarm .plain:active{background:var(--alarm-line)}
:focus-visible{outline:3px solid var(--act);outline-offset:2px}
svg{flex:none}
details{margin-top:2rem;border-top:1px solid var(--line)}
summary{min-height:48px;display:flex;align-items:center;justify-content:space-between;font-weight:600;cursor:pointer;list-style:none}
summary::-webkit-details-marker{display:none}
summary svg{transition:transform .2s cubic-bezier(.2,.8,.2,1)}
details[open] summary svg{transform:rotate(180deg)}
label{display:block;font-weight:600;margin:1.5rem 0 .375rem}
input[type=password]{width:100%;min-height:48px;padding:.625rem .75rem;font:inherit;color:inherit;background:transparent;border:1px solid var(--quiet);border-radius:10px;caret-color:var(--act)}
.go{margin-top:1rem}
.wrong{color:var(--alarm-ink);font-weight:600;margin:.5rem 0 0}
footer{display:flex;flex-direction:column;align-items:center;gap:.25rem;padding-top:3rem;padding-bottom:max(1.5rem,env(safe-area-inset-bottom));color:var(--quiet);font-size:.8125rem}
footer p{display:flex;align-items:center;gap:.5rem;margin:0}
footer button{color:var(--quiet);background:none;font-weight:500;text-decoration:underline;text-underline-offset:.2em}
@media (prefers-reduced-motion:reduce){*{transition:none!important}}
`;

const icon = (path: string) =>
  `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
const PHONE = icon('M6 3h3l2 5-2.5 1.8a12 12 0 0 0 5.700 5.700L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z');
const DOWN = icon('M6 9l6 6 6-6');

function page(title: string, main: string, signedIn: boolean): { html: string; nonce: string } {
  const nonce = randomBytes(16).toString('base64');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title><link rel="icon" href="/sc-logo.png"><style nonce="${nonce}">${CSS}</style></head>
<body><main>${main}</main>
<footer><p><img src="/sc-logo.png" alt="" width="20" height="20">Powered by Spinach Creations</p>
${signedIn ? '<form method="post" action="/notes/sign-out"><button>Sign out</button></form>' : ''}</footer></body></html>`;
  return { html, nonce };
}

export function notesPage(notes: Note[], now: number, timeZone: string) {
  const open = notes.filter((n) => !n.doneAt);
  const done = notes.filter((n) => n.doneAt).slice(0, 50);

  const row = (n: Note) => {
    const guest = n.guestName === 'not given' ? 'Name not given' : n.guestName;
    const reachable = /^\+[1-9]\d{7,14}$/.test(n.callerPhone);
    const phone = reachable ? prettyPhone(n.callerPhone) : 'Number hidden';
    const isDone = Boolean(n.doneAt);
    const rental = n.rental === 'unknown rental' ? 'Rental not known' : n.rental;
    return `<li><div class="top"><h3>${escapeHtml(rental)}</h3><time datetime="${escapeHtml(n.at)}">${when(n.at, now, timeZone)}</time></div>
<p>${escapeHtml(n.summary)}</p><p class="who">${escapeHtml(guest)}, ${escapeHtml(phone)}</p>
<div class="do">${reachable && !isDone ? `<a class="call" href="tel:${n.callerPhone}">${PHONE}Call guest</a>` : ''}
<form method="post" action="/notes/done"><input type="hidden" name="id" value="${escapeHtml(n.id)}"><input type="hidden" name="done" value="${isDone ? 'no' : 'yes'}"><button class="plain" aria-label="${isDone ? 'Put back' : 'Mark done'}: ${escapeHtml(rental)}">${isDone ? 'Put back' : 'Mark done'}</button></form></div></li>`;
  };
  const emergencies = open.filter((n) => n.urgency === 'emergency');
  const morning = open.filter((n) => n.urgency === 'morning');
  const title = headline(open);

  return page(
    `${title} | Night Desk`,
    `<h1>${title}</h1>${open.length ? '' : '<p>When a guest calls after hours, their note shows up here.</p>'}
${emergencies.length ? `<section class="alarm"><h2>Emergencies nobody answered</h2><ul>${emergencies.map(row).join('')}</ul></section>` : ''}
${morning.length ? `<section><h2>Can wait until morning</h2><ul>${morning.map(row).join('')}</ul></section>` : ''}
${done.length ? `<details><summary>Done (${done.length})${DOWN}</summary><ul>${done.map(row).join('')}</ul></details>` : ''}`,
    true,
  );
}

const signInPage = (problem = '') =>
  page(
    'Night Desk',
    `<h1>Night Desk</h1><p>Sign in to read your guests' notes.</p>
<form method="post" action="/notes/sign-in"><label for="p">Password</label>
<input id="p" name="password" type="password" autocomplete="current-password" required${problem ? ' aria-describedby="w" aria-invalid="true"' : ''}>
${problem ? `<p class="wrong" id="w" role="alert">${problem}</p>` : ''}<button class="go">Sign in</button></form>`,
    false,
  );

export type DeskOptions = { notes: Notes; password: string; publicUrl: string; timeZone: string; now: () => number };

/** Answers the owner's pages. Returns false when the request is not one of them. */
export function createDesk({ notes, password, publicUrl, timeZone, now }: DeskOptions) {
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
  const show = (res: ServerResponse, status: number, { html, nonce }: { html: string; nonce: string }) =>
    res
      .writeHead(status, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'content-security-policy': `default-src 'none'; style-src 'nonce-${nonce}'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
        'referrer-policy': 'same-origin',
        'x-content-type-options': 'nosniff',
      })
      .end(html);
  const go = (res: ServerResponse, cookie?: string) =>
    res.writeHead(303, { location: '/notes', 'cache-control': 'no-store', ...(cookie ? { 'set-cookie': cookie } : {}) }).end();
  const cookie = (value: string, seconds: number) => `${COOKIE}=${value}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Lax`;

  return async (
    req: IncomingMessage,
    res: ServerResponse,
    path: string,
    readForm: () => Promise<Record<string, string>>,
  ): Promise<boolean> => {
    if (req.method === 'GET' && path === '/sc-logo.png') {
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' }).end(logo);
      return true;
    }
    if (req.method === 'GET' && path === '/') return go(res), true;
    if (path !== '/notes' && !path.startsWith('/notes/')) return false;

    if (req.method === 'GET' && path === '/notes') {
      if (signedIn(req)) show(res, 200, notesPage(await notes.list(), now(), timeZone));
      else show(res, 200, signInPage());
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
        show(res, 429, signInPage('Too many wrong passwords. Wait 15 minutes, then try again.'));
      } else if (!same(form.password ?? '', password)) {
        wrongTries.push(now());
        show(res, 401, signInPage("That password isn't right. Try again."));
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
