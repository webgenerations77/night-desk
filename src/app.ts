import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type Anthropic from '@anthropic-ai/sdk';
import twilio from 'twilio';
import { WebSocketServer, type WebSocket } from 'ws';
import { z } from 'zod';
import { Agent, type Transfer } from './agent.ts';
import type { Config } from './config.ts';
import { createDesk } from './desk.ts';
import { frontPage } from './front.ts';
import type { Notes } from './notes.ts';
import { sendAsset, show } from './page.ts';
import type { Rental } from './rentals.ts';

const { VoiceResponse } = twilio.twiml;

export const GREETING =
  "Hi, this is Night Desk, the A I that answers after hours. If anyone is in danger, hang up and call 911. Otherwise, which rental are you in, and what's going on?";
export const NOBODY_ANSWERED =
  "I'm sorry, nobody picked up. I've saved this as an emergency with your number. I'm still here. What's happening right now?";

/** What Twilio sends over the socket. Unknown kinds are ignored. */
const FromTwilio = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('setup'),
    callSid: z.string(),
    from: z.string().optional(),
    customParameters: z.record(z.string(), z.string()).optional(),
  }),
  z.object({ type: z.literal('prompt'), voicePrompt: z.string(), last: z.boolean().default(true) }),
  z.object({ type: z.literal('interrupt'), utteranceUntilInterrupt: z.string().default('') }),
  z.object({ type: z.literal('error'), description: z.string().default('') }),
]);

type Call = {
  token: string;
  callerPhone: string;
  startedAt: number;
  agent: Agent | null;
  socket: WebSocket | null;
  transfer: Transfer | null;
  /** Which on-call person is being phoned. */
  contact: number;
  accepted: boolean;
};

export type AppOptions = {
  config: Config;
  rentals: Rental[];
  client: Pick<Anthropic, 'beta'>;
  notes: Notes;
  now?: () => number;
};

async function readForm(req: IncomingMessage): Promise<Record<string, string>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > 64_000) throw new Error('request too large');
    chunks.push(chunk);
  }
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString('utf8')));
}

export function createApp({ config, rentals, client, notes, now = Date.now }: AppOptions) {
  const saveNote = notes.save;
  const desk = config.notesPassword
    ? createDesk({
        notes,
        rentals: rentals.map((r) => r.name),
        password: config.notesPassword,
        publicUrl: config.publicUrl,
        timeZone: config.timeZone,
        now,
      })
    : null;
  const calls = new Map<string, Call>();
  const recentStarts: number[] = [];
  const maxMs = config.maxCallMinutes * 60_000;

  const signedByTwilio = (req: IncomingMessage, url: string, form: Record<string, string>) => {
    const signature = req.headers['x-twilio-signature'];
    return typeof signature === 'string' && twilio.validateRequest(config.twilioAuthToken, signature, url, form);
  };

  /** Hands the caller to the AI. */
  function talkToAgent(call: Call, greeting: string) {
    const response = new VoiceResponse();
    const connect = response.connect({ action: `${config.publicUrl}/after-agent`, method: 'POST' });
    const relay = connect.conversationRelay({
      url: `${config.publicUrl.replace(/^https/, 'wss')}/relay`,
      welcomeGreeting: greeting,
      interruptible: 'any',
      hints: rentals.flatMap((r) => [r.name, ...r.alsoCalled]).join(','),
    });
    relay.parameter({ name: 'token', value: call.token });
    return response;
  }

  function startCall(form: Record<string, string>) {
    const callSid = form.CallSid ?? '';
    const cutoff = now() - 24 * 60 * 60_000;
    while (recentStarts[0] !== undefined && recentStarts[0] < cutoff) recentStarts.shift();
    for (const [sid, call] of calls) if (now() - call.startedAt > maxMs + 60 * 60_000) calls.delete(sid);

    const live = [...calls.values()].filter((c) => !c.accepted && now() - c.startedAt < maxMs + 5 * 60_000).length;
    const busy = live >= config.maxCallsAtOnce || recentStarts.length >= config.maxCallsPerDay;
    if (!callSid || busy) {
      const response = new VoiceResponse();
      response.say('Night Desk is busy right now. If anyone is in danger, hang up and call 911. Otherwise please try again in a few minutes.');
      response.hangup();
      return response;
    }
    recentStarts.push(now());
    const call: Call = {
      token: randomBytes(24).toString('base64url'),
      callerPhone: form.From ?? '',
      startedAt: now(),
      agent: null,
      socket: null,
      transfer: null,
      contact: 0,
      accepted: false,
    };
    calls.set(callSid, call);
    return talkToAgent(call, GREETING);
  }

  /** Phones the next on-call person. In demo mode a recorded stand-in answers. */
  function phoneOnCall(callSid: string, call: Call, firstTry: boolean) {
    const response = new VoiceResponse();
    if (config.onCall.length === 0) {
      response.say("I'm connecting you with the on-call person now.");
      response.pause({ length: 1 });
      response.say(
        `This is a demo, so nobody's phone is ringing. A real on-call person would now hear: Night Desk emergency at ${call.transfer?.rental}. ${call.transfer?.summary} They would press 1 and be talking with you. Thanks for trying Night Desk. Goodbye.`,
      );
      response.hangup();
      return response;
    }
    const contact = config.onCall[call.contact];
    if (!contact) return null;
    response.say(
      firstTry ? `I'm calling ${contact.name} for you now. Please stay on the line.` : `No answer yet. I'm trying ${contact.name}. Please stay on the line.`,
    );
    const dial = response.dial({ action: `${config.publicUrl}/after-dial`, method: 'POST', timeout: 25, timeLimit: 3600 });
    dial.number({ url: `${config.publicUrl}/on-call-answered?call=${encodeURIComponent(callSid)}`, method: 'POST' }, contact.phone);
    return response;
  }

  async function saveEmergency(callSid: string, call: Call) {
    try {
      await saveNote({
        at: new Date(now()).toISOString(),
        callSid,
        callerPhone: call.callerPhone,
        rental: call.transfer?.rental ?? 'unknown rental',
        guestName: 'not given',
        urgency: 'emergency',
        summary: call.transfer?.summary ?? 'The call was cut off.',
      });
      return true;
    } catch {
      console.error('could not save the emergency note');
      return false;
    }
  }

  /** The guest is gone. If they were waiting for a person, the owner still hears about it. */
  async function guestHungUp(callSid: string) {
    const call = calls.get(callSid);
    if (!call) return;
    calls.delete(callSid);
    call.agent?.hangUp();
    if (call.transfer && !call.accepted) await saveEmergency(callSid, call);
  }

  async function handle(path: string, form: Record<string, string>, guestCallSid: string) {
    const callSid = form.CallSid ?? '';
    const isOnCallLeg = path === '/on-call-answered' || path === '/on-call-pressed';

    if (path === '/call-status' || (!isOnCallLeg && form.CallStatus === 'completed')) {
      if (form.CallStatus && ['completed', 'failed', 'canceled', 'busy', 'no-answer'].includes(form.CallStatus)) await guestHungUp(callSid);
      return new VoiceResponse();
    }

    if (path === '/voice') return startCall(form);

    if (path === '/after-agent') {
      const call = calls.get(callSid);
      const response = new VoiceResponse();
      if (!call) {
        response.hangup();
        return response;
      }
      const broke = Boolean(form.ErrorCode) || form.SessionStatus === 'failed';
      if (!call.transfer && broke) {
        call.transfer = { rental: 'unknown rental', summary: 'The line to the AI dropped, so the guest is being put straight through.' };
      }
      if (!call.transfer) {
        calls.delete(callSid);
        response.hangup();
        return response;
      }
      call.contact = 0;
      call.accepted = false;
      if (config.onCall.length === 0) calls.delete(callSid);
      return phoneOnCall(callSid, call, true) ?? response;
    }

    // The on-call person's own leg of the call.
    if (path === '/on-call-answered') {
      const call = calls.get(guestCallSid);
      const response = new VoiceResponse();
      if (call?.transfer) {
        // A key press proves a person answered, not voicemail.
        const gather = response.gather({ numDigits: 1, timeout: 8, action: `${config.publicUrl}/on-call-pressed?call=${encodeURIComponent(guestCallSid)}`, method: 'POST' });
        const message = `Night Desk emergency at ${call.transfer.rental}. ${call.transfer.summary} Press 1 to talk to the guest.`;
        gather.say(message);
        gather.pause({ length: 1 });
        gather.say(message);
      }
      response.hangup();
      return response;
    }

    if (path === '/on-call-pressed') {
      const call = calls.get(guestCallSid);
      const response = new VoiceResponse();
      if (call && form.Digits === '1') {
        call.accepted = true;
        response.say('Connecting you.');
      } else {
        response.hangup();
      }
      return response;
    }

    if (path === '/after-dial') {
      const call = calls.get(callSid);
      const response = new VoiceResponse();
      if (!call || call.accepted) {
        calls.delete(callSid);
        response.hangup();
        return response;
      }
      call.contact += 1;
      const next = phoneOnCall(callSid, call, false);
      if (next) return next;
      const saved = await saveEmergency(callSid, call);
      const words = saved ? NOBODY_ANSWERED : NOBODY_ANSWERED.replace("I've saved this as an emergency with your number. ", '');
      call.transfer = null;
      call.agent?.cameBack(words);
      return talkToAgent(call, words);
    }

    return null;
  }

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      const url = new URL(req.url ?? '/', config.publicUrl);
      const path = url.pathname;
      if (req.method === 'GET' && path === '/health') {
        res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
        return;
      }
      if (req.method === 'GET' && sendAsset(res, path)) return;
      if (req.method === 'GET' && path === '/') {
        show(res, 200, frontPage(config.phoneNumber, Boolean(desk)));
        return;
      }
      if (desk && (await desk(req, res, path, () => readForm(req)))) return;
      if (req.method !== 'POST') {
        res.writeHead(404).end();
        return;
      }
      const form = await readForm(req);
      if (!signedByTwilio(req, `${config.publicUrl}${req.url}`, form)) {
        res.writeHead(403).end();
        return;
      }
      const twiml = await handle(path, form, url.searchParams.get('call') ?? '');
      if (!twiml) {
        res.writeHead(404).end();
        return;
      }
      res.writeHead(200, { 'content-type': 'text/xml' }).end(twiml.toString());
    })().catch((error: unknown) => {
      console.error('request failed:', error instanceof Error ? error.message : 'unknown error');
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  const sockets = new WebSocketServer({ noServer: true, maxPayload: 64_000 });
  server.on('upgrade', (req, socket, head) => {
    const url = `${config.publicUrl.replace(/^https/, 'wss')}${req.url}`;
    // Twilio's docs: a handshake may be signed with a slash at the end of the address.
    if (req.url !== '/relay' || !(signedByTwilio(req, url, {}) || signedByTwilio(req, `${url}/`, {}))) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => converse(ws));
  });

  function converse(ws: WebSocket) {
    let call: Call | null = null;
    let callSid = '';
    const send = (message: object) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
    };
    // Twilio must send the setup message straight away.
    let timer = setTimeout(() => ws.close(), 10_000);

    ws.on('message', (raw) => {
      let data: unknown;
      try {
        data = JSON.parse(raw.toString());
      } catch {
        return;
      }
      const parsed = FromTwilio.safeParse(data);
      if (!parsed.success) return;
      const message = parsed.data;

      if (message.type === 'setup') {
        const found = calls.get(message.callSid);
        if (call || !found || message.customParameters?.token !== found.token) {
          ws.close();
          return;
        }
        call = found;
        callSid = message.callSid;
        call.socket = ws;
        clearTimeout(timer);
        const current = call;
        timer = setTimeout(
          () => {
            current.agent?.hangUp();
            send({ type: 'text', token: 'We have reached the time limit for this call. If you still need help, please call back. Goodbye.', last: true });
            setTimeout(() => send({ type: 'end' }), 8_000).unref();
          },
          Math.max(1_000, maxMs - (now() - call.startedAt)),
        );
        // After a failed transfer the same conversation carries on over a new socket.
        call.agent ??= new Agent({
          client,
          model: config.model,
          rentals,
          saveNote,
          callSid,
          callerPhone: call.callerPhone,
          say: (token, last) => current.socket?.readyState === 1 && current.socket.send(JSON.stringify({ type: 'text', token, last })),
          transfer: (to) => {
            current.transfer = to;
            // Twilio closes the socket itself after this; closing it here can lose the handoff.
            current.socket?.send(JSON.stringify({ type: 'end', handoffData: JSON.stringify({ reason: 'on-call' }) }));
          },
        });
        return;
      }
      if (!call?.agent) return;
      if (message.type === 'prompt' && message.last && message.voicePrompt.trim()) void call.agent.hear(message.voicePrompt.trim());
      if (message.type === 'interrupt') call.agent.interrupted(message.utteranceUntilInterrupt);
      if (message.type === 'error') console.error('Twilio reported a problem:', message.description);
    });

    ws.on('close', () => {
      clearTimeout(timer);
      if (call && call.socket === ws) {
        call.socket = null;
        if (!call.transfer) call.agent?.hangUp();
      }
    });
    ws.on('error', () => ws.close());
  }

  return { server, calls };
}
