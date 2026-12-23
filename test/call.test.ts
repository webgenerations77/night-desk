/**
 * Whole phone calls, with a stand-in for Twilio (real HTTP, a real socket, real signatures) and
 * a stand-in for the Claude API (a local server that speaks its streaming format, so the real
 * SDK runs).
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, test } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import twilio from 'twilio';
import { WebSocket } from 'ws';
import { createApp, GREETING, NOBODY_ANSWERED } from '../src/app.ts';
import type { Config } from '../src/config.ts';
import { CALL_911 } from '../src/danger.ts';
import type { NewNote } from '../src/notes.ts';
import { loadRentals } from '../src/rentals.ts';

const PUBLIC = 'https://night-desk.test';
const AUTH = 'test-auth-token';
const GUEST = '+15555550123';

type Reply = { text?: string; tool?: { name: string; input: object }; status?: number; hang?: boolean };
type Body = { messages: { role: string; content: unknown }[] };

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const clean of cleanups.splice(0)) clean();
});

const listen = async (server: Server) => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(() => (server.closeAllConnections(), server.close()));
  return (server.address() as AddressInfo).port;
};

async function fakeClaude(replies: Reply[]) {
  const asked: Body[] = [];
  const port = await listen(
    createServer(async (req, res) => {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = JSON.parse(raw) as Body;
      asked.push(body);
      // The API's own rule: a system note follows a user message, and is last or answered.
      body.messages.forEach((m, i) => {
        if (m.role !== 'system') return;
        assert.equal(body.messages[i - 1]?.role, 'user');
        assert.ok(i === body.messages.length - 1 || body.messages[i + 1]?.role === 'assistant');
      });
      const reply = replies.shift() ?? { status: 500 };
      if (reply.status) {
        res.writeHead(reply.status, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"api_error","message":"down"}}');
        return;
      }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const emit = (data: { type: string; [k: string]: unknown }) => res.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
      emit({
        type: 'message_start',
        message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'test', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } },
      });
      let index = 0;
      if (reply.text) {
        emit({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } });
        for (const word of reply.text.split(/(?<= )/)) emit({ type: 'content_block_delta', index, delta: { type: 'text_delta', text: word } });
        if (reply.hang) return;
        emit({ type: 'content_block_stop', index });
        index++;
      }
      if (reply.tool) {
        emit({ type: 'content_block_start', index, content_block: { type: 'tool_use', id: `toolu_${asked.length}`, name: reply.tool.name, input: {} } });
        emit({ type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(reply.tool.input) } });
        emit({ type: 'content_block_stop', index });
      }
      emit({ type: 'message_delta', delta: { stop_reason: reply.tool ? 'tool_use' : 'end_turn', stop_sequence: null }, usage: { output_tokens: 5 } });
      emit({ type: 'message_stop' });
      res.end();
    }),
  );
  return { asked, client: new Anthropic({ apiKey: 'test', baseURL: `http://127.0.0.1:${port}` }) };
}

async function setUp(replies: Reply[], changes: Partial<Config> = {}) {
  const { asked, client } = await fakeClaude(replies);
  const notes: NewNote[] = [];
  const app = createApp({
    config: {
      publicUrl: PUBLIC,
      twilioAuthToken: AUTH,
      model: 'test-model',
      onCall: [{ name: 'Dana', phone: '+15555550100' }],
      phoneNumber: '',
      liveFrontPage: false,
      notesPassword: '',
      timeZone: 'America/New_York',
      maxCallsPerDay: 100,
      maxCallsAtOnce: 5,
      maxCallMinutes: 10,
      ...changes,
    },
    rentals: loadRentals('data/rentals.example.json'),
    client,
    notes: { save: async (note) => void notes.push(note), list: async () => [], setDone: async () => {} },
  });
  const port = await listen(app.server);

  const post = async (path: string, form: Record<string, string> = {}, auth = AUTH) => {
    const all = { CallSid: 'CA1', From: GUEST, CallStatus: 'in-progress', ...form };
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method: 'POST',
      headers: { 'x-twilio-signature': twilio.getExpectedTwilioSignature(auth, PUBLIC + path, all) },
      body: new URLSearchParams(all),
    });
    return { status: res.status, xml: await res.text() };
  };

  const connect = async (xml: string, { auth = AUTH, token = /name="token" value="([^"]+)"/.exec(xml)?.[1] } = {}) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/relay`, {
      headers: { 'x-twilio-signature': twilio.getExpectedTwilioSignature(auth, 'wss://night-desk.test/relay', {}) },
    });
    cleanups.push(() => ws.terminate());
    const got: { type: string; token?: string; last?: boolean; handoffData?: string }[] = [];
    ws.on('message', (raw) => got.push(JSON.parse(raw.toString())));
    await once(ws, 'open');
    ws.send(JSON.stringify({ type: 'setup', callSid: 'CA1', from: GUEST, customParameters: { token } }));
    const spoken = () => got.filter((m) => m.type === 'text').map((m) => m.token).join('');
    return {
      ws,
      got,
      spoken,
      send: (message: object) => ws.send(JSON.stringify(message)),
      hear: (voicePrompt: string) => ws.send(JSON.stringify({ type: 'prompt', voicePrompt, lang: 'en-US', last: true })),
      until: async (done: () => boolean) => {
        const deadline = Date.now() + 5_000;
        while (!done()) {
          if (Date.now() > deadline) throw new Error(`gave up waiting; got ${JSON.stringify(got)}`);
          await new Promise((r) => setTimeout(r, 5));
        }
      },
    };
  };
  /** Everything an open page is told, as it would read it. */
  const watch = async (path = '/live') => {
    const stop = new AbortController();
    cleanups.push(() => stop.abort());
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { signal: stop.signal });
    let raw = '';
    void (async () => {
      for await (const chunk of res.body!) raw += Buffer.from(chunk).toString();
    })().catch(() => {});
    const seen = () => [...raw.matchAll(/^data: (.*)$/gm)].map((m) => JSON.parse(m[1]!) as { calls: { rental: number | null; stage: string; speaking: string | null; urgent: boolean; text: string }[] });
    return {
      status: res.status,
      raw: () => raw,
      until: async (done: (calls: ReturnType<typeof seen>[number]['calls']) => boolean) => {
        const deadline = Date.now() + 5_000;
        while (!seen().length || !done(seen().at(-1)!.calls)) {
          if (Date.now() > deadline) throw new Error(`gave up waiting; page was told ${raw}`);
          await new Promise((r) => setTimeout(r, 5));
        }
      },
    };
  };
  return { asked, notes, post, connect, app, watch };
}

test('a leak: helps with the shutoff, wakes Dana, and connects her when she presses 1', async () => {
  const t = await setUp([
    { tool: { name: 'look_up_rental', input: { rental_id: 'sandpiper' } } },
    { text: 'There is a lever beside the water heater. Can you turn it?' },
    { tool: { name: 'connect_on_call_person', input: { rental_id: 'sandpiper', summary: 'Water is coming through the ceiling. The water is now off.' } } },
  ]);
  const { xml } = await t.post('/voice');
  assert.match(xml, /<ConversationRelay url="wss:\/\/night-desk\.test\/relay"/);
  assert.ok(xml.includes(GREETING.replace("'", '&apos;')) || xml.includes(GREETING));

  const call = await t.connect(xml);
  call.hear("We're in the Sandpiper and water is coming through the ceiling");
  await call.until(() => call.got.some((m) => m.last));
  assert.equal(call.spoken(), 'There is a lever beside the water heater. Can you turn it?');
  assert.match(JSON.stringify(t.asked[1]?.messages.at(-1)), /quarter turn/);

  call.hear('Okay, it is off');
  await call.until(() => call.got.some((m) => m.type === 'end'));

  const dialing = await t.post('/after-agent', { SessionStatus: 'ended', HandoffData: call.got.at(-1)?.handoffData ?? '' });
  assert.match(dialing.xml, /calling Dana/);
  assert.match(dialing.xml, /on-call-answered\?call=CA1"[^>]*>\+15555550100<\/Number>/);

  const answered = await t.post('/on-call-answered?call=CA1', { CallSid: 'CA2' });
  assert.match(answered.xml, /Sandpiper Cottage\. Water is coming through the ceiling/);
  const pressed = await t.post('/on-call-pressed?call=CA1', { CallSid: 'CA2', Digits: '1' });
  assert.doesNotMatch(pressed.xml, /Hangup/);
  const done = await t.post('/after-dial', { DialCallStatus: 'completed' });
  assert.match(done.xml, /Hangup/);
  assert.equal(t.notes.length, 0);
  assert.equal(t.app.calls.size, 0);
});

test('nobody picks up: tries the next person, saves an emergency, and goes back to the guest', async () => {
  const t = await setUp(
    [
      { tool: { name: 'connect_on_call_person', input: { rental_id: 'driftwood', summary: 'Guest is locked out.' } } },
      { text: 'Is there somewhere warm you can wait?' },
    ],
    { onCall: [{ name: 'Dana', phone: '+15555550100' }, { name: 'Lee', phone: '+15555550101' }] },
  );
  const first = await t.connect((await t.post('/voice')).xml);
  first.hear("We're locked out of Driftwood");
  await first.until(() => first.got.some((m) => m.type === 'end'));
  first.ws.close();
  await t.post('/after-agent', { SessionStatus: 'ended' });
  await t.post('/on-call-answered?call=CA1', { CallSid: 'CA2' }); // voicemail: no key pressed

  const second = await t.post('/after-dial', { DialCallStatus: 'completed' });
  assert.match(second.xml, /trying Lee/);
  assert.match(second.xml, /\+15555550101/);

  const back = await t.post('/after-dial', { DialCallStatus: 'no-answer' });
  assert.match(back.xml, /nobody picked up/);
  assert.match(back.xml, /ConversationRelay/);
  assert.equal(t.notes[0]?.urgency, 'emergency');
  assert.equal(t.notes[0]?.rental, 'Driftwood Unit 3');
  assert.equal(t.notes[0]?.callerPhone, GUEST);

  const again = await t.connect(back.xml);
  again.hear('What do we do now?');
  await again.until(() => again.got.some((m) => m.last));
  const sent = t.asked[1]?.messages ?? [];
  assert.match(JSON.stringify(sent[0]), /locked out of Driftwood/); // same conversation
  assert.ok(String(sent.at(-1)?.content).includes(NOBODY_ANSWERED));
});

test('danger: the 911 line is spoken even when the AI is down, and a person is phoned', async () => {
  const t = await setUp([{ status: 500 }, { status: 500 }, { status: 500 }]);
  const call = await t.connect((await t.post('/voice')).xml);
  call.hear('The kitchen is on fire');
  await call.until(() => call.got.some((m) => m.type === 'end'));
  assert.equal(call.got[0]?.token, CALL_911);
  assert.match((await t.post('/after-agent', { SessionStatus: 'ended' })).xml, /<Dial/);
});

test('something small becomes a morning note and wakes nobody', async () => {
  const t = await setUp([
    { tool: { name: 'save_note_for_morning', input: { rental_id: 'blue-heron', guest_name: 'Sam', summary: 'Dishwasher will not start.' } } },
    { text: "I've saved that for the morning." },
  ]);
  const call = await t.connect((await t.post('/voice')).xml);
  call.hear('The dishwasher will not start');
  await call.until(() => call.got.some((m) => m.last));
  assert.equal(t.notes[0]?.urgency, 'morning');
  assert.equal(t.notes[0]?.rental, 'Blue Heron House');
  assert.match((await t.post('/after-agent', { SessionStatus: 'completed' })).xml, /Hangup/);
});

test('Wi-Fi details reach the AI only when the last name matches, and the name never does', async () => {
  const t = await setUp([
    { tool: { name: 'look_up_rental', input: { rental_id: 'sandpiper', guest_last_name: 'Smith' } } },
    { text: "I couldn't match that name." },
    { tool: { name: 'look_up_rental', input: { rental_id: 'sandpiper', guest_last_name: 'rivera.' } } },
    { text: 'Here it is.' },
  ]);
  const call = await t.connect((await t.post('/voice')).xml);
  call.hear('What is the Wi-Fi? My name is Smith');
  await call.until(() => call.got.filter((m) => m.last).length === 1);
  assert.doesNotMatch(JSON.stringify(t.asked[1]), /tidepool|rivera/i);
  call.hear('Sorry, it is under Rivera');
  await call.until(() => call.got.filter((m) => m.last).length === 2);
  assert.match(JSON.stringify(t.asked[3]), /tidepool/);
});

test('talking over the answer stops it, and the AI learns what was heard', async () => {
  const t = await setUp([{ text: 'Let me explain the whole trash schedule in detail', hang: true }, { text: 'Go ahead.' }]);
  const call = await t.connect((await t.post('/voice')).xml);
  call.hear('When is trash day?');
  await call.until(() => call.spoken().endsWith('detail'));
  call.send({ type: 'interrupt', utteranceUntilInterrupt: 'Let me explain', durationUntilInterruptMs: 400 });
  call.hear('Wait, actually');
  await call.until(() => call.got.some((m) => m.last));
  const sent = t.asked[1]?.messages ?? [];
  assert.deepEqual(sent.map((m) => m.role), ['user', 'assistant', 'user', 'system']);
  assert.match(String(sent.at(-1)?.content), /heard only up to: "Let me explain"/);
});

test('hanging up while waiting for a person still leaves an emergency note', async () => {
  const t = await setUp([{ tool: { name: 'connect_on_call_person', input: { rental_id: 'sandpiper', summary: 'No heat.' } } }]);
  const call = await t.connect((await t.post('/voice')).xml);
  call.hear('No heat');
  await call.until(() => call.got.some((m) => m.type === 'end'));
  await t.post('/after-agent', { SessionStatus: 'ended' });
  await t.post('/call-status', { CallStatus: 'completed' });
  await t.post('/after-dial', { CallStatus: 'completed' });
  assert.deepEqual(t.notes.map((n) => n.summary), ['No heat.']);
});

test('demo mode phones nobody', async () => {
  const t = await setUp([{ tool: { name: 'connect_on_call_person', input: { rental_id: 'sandpiper', summary: 'No heat.' } } }], { onCall: [] });
  const call = await t.connect((await t.post('/voice')).xml);
  call.hear('No heat');
  await call.until(() => call.got.some((m) => m.type === 'end'));
  const { xml } = await t.post('/after-agent', { SessionStatus: 'ended' });
  assert.match(xml, /This is a demo/);
  assert.doesNotMatch(xml, /<Dial/);
});

test('strangers are turned away: bad signatures, wrong call tokens, too many calls', async () => {
  const t = await setUp([], { maxCallsAtOnce: 1 });
  assert.equal((await t.post('/voice', {}, 'wrong')).status, 403);
  const { xml } = await t.post('/voice');
  await assert.rejects(t.connect(xml, { auth: 'wrong' }));
  const call = await t.connect(xml, { token: 'wrong' });
  await once(call.ws, 'close');
  assert.match((await t.post('/voice', { CallSid: 'CA9' })).xml, /busy right now/);
});

test('the front page follows a real call, without any words, names or numbers', async () => {
  const t = await setUp(
    [
      { text: 'Can you turn the lever?' },
      { tool: { name: 'connect_on_call_person', input: { rental_id: 'sandpiper', summary: 'Water through the ceiling.' } } },
    ],
    { liveFrontPage: true },
  );
  const page = await t.watch();
  await page.until((calls) => calls.length === 0);
  const { xml } = await t.post('/voice');
  assert.match(xml, /events="speaker-events"/);
  await page.until(([c]) => c?.rental === null && c.stage === 'talking');

  const call = await t.connect(xml);
  call.send({ type: 'info', name: 'agentSpeaking', value: 'on' });
  await page.until(([c]) => c?.speaking === 'desk');
  call.send({ type: 'info', name: 'clientSpeaking', value: 'on' });
  await page.until(([c]) => c?.speaking === 'guest');
  call.send({ type: 'info', name: 'agentSpeaking', value: 'off' });
  call.send({ type: 'info', name: 'clientSpeaking', value: 'off' });
  await page.until(([c]) => c?.speaking === null);

  call.hear('We are at the Sandpiper, my name is Rivera, water is everywhere');
  await page.until(([c]) => c?.rental === 0 && !c.urgent);
  await call.until(() => call.got.some((m) => m.last));
  call.hear('I cannot find it');
  await call.until(() => call.got.some((m) => m.type === 'end'));
  await t.post('/after-agent', { SessionStatus: 'ended' });
  await page.until(([c]) => c?.stage === 'phoning' && c.urgent);
  await t.post('/on-call-pressed?call=CA1', { CallSid: 'CA2', Digits: '1' });
  await page.until(([c]) => c?.stage === 'picked-up');
  await t.post('/after-dial', { DialCallStatus: 'completed' });
  await page.until((calls) => calls.length === 0);
  assert.doesNotMatch(page.raw(), /Sandpiper|Dana|Rivera|555|CA1|lever|water|saved/i);
});

test('a call that ends early, or in demo mode, stops showing', async () => {
  const t = await setUp([{ tool: { name: 'connect_on_call_person', input: { rental_id: 'sandpiper', summary: 'No heat.' } } }], { liveFrontPage: true, onCall: [] });
  const page = await t.watch();
  await t.post('/voice', { CallSid: 'CA7' });
  await page.until((calls) => calls.length === 1);
  await t.post('/call-status', { CallSid: 'CA7', CallStatus: 'completed' });
  await page.until((calls) => calls.length === 0);

  const call = await t.connect((await t.post('/voice')).xml);
  call.hear('No heat');
  await call.until(() => call.got.some((m) => m.type === 'end'));
  await t.post('/after-agent', { SessionStatus: 'ended' });
  await page.until(([c]) => c?.stage === 'demo');
  await t.post('/call-status', { CallStatus: 'completed' });
  await page.until((calls) => calls.length === 0);
});

test('live calls stay off the front page unless switched on', async () => {
  const t = await setUp([]);
  assert.equal((await t.watch()).status, 404);
});
