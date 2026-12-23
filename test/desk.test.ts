import assert from 'node:assert/strict';
import { once } from 'node:events';
import { appendFile, mkdtemp, rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, test } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { createApp } from '../src/app.ts';
import { headline, when } from '../src/desk.ts';
import { notesFile, type NewNote } from '../src/notes.ts';
import { loadRentals } from '../src/rentals.ts';

const PASSWORD = 'correct horse battery';
const PUBLIC = 'https://night-desk.test';
const NOW = Date.parse('2027-01-08T12:00:00Z'); // 7 AM in New York

const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const clean of cleanups.splice(0)) await clean();
});

const leak: NewNote = {
  at: '2027-01-08T07:14:00Z',
  callSid: 'CA1',
  callerPhone: '+15555550123',
  rental: 'Sandpiper Cottage',
  guestName: 'not given',
  urgency: 'emergency',
  summary: 'Water is coming through the ceiling.',
};
const dishwasher: NewNote = { ...leak, urgency: 'morning', rental: 'Blue Heron House', guestName: 'Sam', summary: 'Dishwasher will not start.' };

async function setUp(notesPassword = PASSWORD, phoneNumber = '') {
  const dir = await mkdtemp(join(tmpdir(), 'night-desk-'));
  const file = join(dir, 'notes.jsonl');
  const notes = notesFile(file);
  let clock = NOW;
  const { server } = createApp({
    config: {
      publicUrl: PUBLIC, twilioAuthToken: 'x', model: 'x', onCall: [], phoneNumber, liveFrontPage: false, notesPassword, timeZone: 'America/New_York',
      maxCallsPerDay: 1, maxCallsAtOnce: 1, maxCallMinutes: 1,
    },
    rentals: loadRentals('data/rentals.example.json'),
    client: new Anthropic({ apiKey: 'test' }),
    notes,
    now: () => clock,
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(() => (server.closeAllConnections(), server.close()), () => rm(dir, { recursive: true }));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  let cookie = '';
  const get = async (path = '/notes') => (await fetch(base + path, { headers: { cookie }, redirect: 'manual' })).text();
  const status = async (path: string) => {
    const res = await fetch(base + path, { headers: { cookie } });
    await res.body?.cancel();
    return res.status;
  };
  const post = async (path: string, form: Record<string, string>, origin = PUBLIC) => {
    const res = await fetch(base + path, { method: 'POST', headers: { cookie, origin }, body: new URLSearchParams(form), redirect: 'manual' });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0] ?? '';
    return { status: res.status, set, html: await res.text() };
  };
  return { notes, file, get, status, post, signIn: () => post('/notes/sign-in', { password: PASSWORD }), wait: (ms: number) => (clock += ms) };
}

test('without the password nobody sees a note or changes one', async () => {
  const t = await setUp();
  await t.notes.save(leak);
  assert.doesNotMatch(await t.get(), /Sandpiper|555/);
  assert.equal((await t.post('/notes/sign-in', { password: 'wrong' })).status, 401);
  const [note] = await t.notes.list();
  await t.post('/notes/done', { id: note!.id, done: 'yes' });
  assert.equal((await t.notes.list())[0]?.doneAt, null);
});

test('signed in: emergencies come first, with a number to tap', async () => {
  const t = await setUp();
  await t.notes.save(dishwasher);
  await t.notes.save(leak);
  const { set } = await t.signIn();
  assert.match(set ?? '', /Secure; HttpOnly/);
  const html = await t.get();
  assert.match(html, /<h1>1 emergency, 1 note<\/h1>/);
  assert.ok(html.indexOf('Sandpiper Cottage') < html.indexOf('Blue Heron House'));
  assert.match(html, /href="tel:\+15555550123"/);
  assert.match(html, /Today, 2:14/);
});

test('a note can be marked done and put back', async () => {
  const t = await setUp();
  await t.notes.save(leak);
  await t.signIn();
  const id = (await t.notes.list())[0]!.id;
  await t.post('/notes/done', { id, done: 'yes' });
  assert.match(await t.get(), /<h1>All caught up<\/h1>[\s\S]*Done \(1\)/);
  await t.post('/notes/done', { id, done: 'no' });
  assert.match(await t.get(), /<h1>1 emergency<\/h1>/);
});

test('another website cannot use the owner’s sign-in', async () => {
  const t = await setUp();
  await t.notes.save(leak);
  await t.signIn();
  const id = (await t.notes.list())[0]!.id;
  assert.equal((await t.post('/notes/done', { id, done: 'yes' }, 'https://evil.test')).status, 403);
  assert.equal((await t.notes.list())[0]?.doneAt, null);
});

test('what a caller says is shown as words, never run as code', async () => {
  const t = await setUp();
  await t.notes.save({ ...leak, summary: '<script>alert(1)</script>', guestName: '"><img src=x>', callerPhone: 'anonymous' });
  await t.signIn();
  const html = await t.get();
  assert.doesNotMatch(html, /<script>|<img src=x|href="tel:/);
  assert.match(html, /Number hidden/);
});

test('guessing is slowed down, and a sign-in runs out after 30 days', async () => {
  const t = await setUp();
  await t.notes.save(leak);
  for (let i = 0; i < 10; i++) await t.post('/notes/sign-in', { password: `guess ${i}` });
  assert.equal((await t.signIn()).status, 429);
  t.wait(16 * 60_000);
  assert.equal((await t.signIn()).status, 303);
  assert.match(await t.get(), /Sandpiper/);
  t.wait(31 * 24 * 60 * 60_000);
  assert.doesNotMatch(await t.get(), /Sandpiper/);
});

test('with no password set, the page does not exist', async () => {
  const t = await setUp('');
  assert.equal(await t.get(), '');
});

test('the front page is public, and shows a number and a sign-in only when there is one', async () => {
  const bare = await (await setUp('')).get('/');
  assert.match(bare, /<h1>Go to sleep/);
  assert.doesNotMatch(bare, /tel:|href="\/notes"/);
  const full = await (await setUp(PASSWORD, '+15555550100')).get('/');
  assert.match(full, /href="tel:\+15555550100"/);
  assert.match(full, /href="\/notes"/);
});

test('every file a page asks for is served', async () => {
  const t = await setUp();
  const html = (await t.get('/')) + (await t.get('/style.css'));
  const files = [...new Set([...html.matchAll(/(?:src|href)="(\/[^"]+\.[^"]+)"|url\((\/[^)]+)\)/g)].map((m) => m[1] ?? m[2]!))];
  assert.ok(files.length >= 5);
  for (const file of files) assert.ok((await t.get(file)).length > 500, file);
});

test('a lit window means an open note at that rental', async () => {
  const t = await setUp();
  await t.notes.save(leak);
  await t.notes.save({ ...dishwasher, rental: 'unknown rental' });
  await t.signIn();
  const scene = /data-scene="([^"]+)"/.exec(await t.get())?.[1]?.replaceAll('&#34;', '"') ?? '';
  const states = (JSON.parse(scene) as { houses: { state: number }[] }).houses.map((h) => h.state);
  assert.deepEqual(states, [2, 0, 0, 1, 0]);
});

test('only the signed-in owner can follow live calls on the notes page', async () => {
  const t = await setUp();
  assert.equal(await t.status('/notes/live'), 401);
  await t.signIn();
  assert.equal(await t.status('/notes/live'), 200);
});

test('a half-written line loses only itself', async () => {
  const t = await setUp();
  await t.notes.save(leak);
  await appendFile(t.file, '\n{"kind":"note","id":"x","at":"2027');
  await t.notes.save(dishwasher);
  assert.equal((await t.notes.list()).length, 2);
});

test('headline and times read naturally', () => {
  assert.equal(headline([]), 'All caught up');
  assert.match(when('2027-01-07T23:05:00Z', NOW, 'America/New_York'), /^Yesterday, 6:05/);
  assert.match(when('2027-01-04T23:05:00Z', NOW, 'America/New_York'), /^Mon, Jan 4, 6:05/);
});
