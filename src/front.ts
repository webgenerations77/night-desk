/** The front page: one night on the shore, from the 2:14 call to sunrise. */
import { canvas, house, liveLine, page, PHONE, POWERED_BY, prettyPhone } from './page.ts';

/**
 * The example call. The houses and people are the made-up ones from data/rentals.example.json.
 * "lights" is house:state, where house 0 is the Sandpiper and house 3 is where Dana sleeps.
 */
const CALL: { who: 'guest' | 'desk' | 'dana'; name: string; words: string; lights?: string }[] = [
  { who: 'desk', name: 'Night Desk', words: "Hi, this is Night Desk, the AI that answers after hours. Which rental are you in, and what's going on?", lights: '0:1' },
  { who: 'guest', name: 'Guest', words: "We're at the Sandpiper. Water is pouring through the kitchen ceiling!", lights: '0:2' },
  { who: 'desk', name: 'Night Desk', words: "Let's stop the water. In the hall closet, on the pipe beside the water heater, there's a lever. Give it a quarter turn." },
  { who: 'guest', name: 'Guest', words: "Okay. Okay, I got it. It's slowing down." },
  { who: 'desk', name: 'Night Desk', words: "Well done. I'm calling Dana for you now. Please stay on the line." },
  { who: 'dana', name: 'Dana, on call', words: "Hi, it's Dana. I heard about the ceiling. Is everybody all right?", lights: '3:1 0:1' },
];

const WAKE = ['Water that is still leaking', 'No heat in freezing weather', 'Locked out', 'Sewage backing up', 'No power anywhere in the house', 'A door that will not lock'];
const WAIT = ['The Wi-Fi', 'Trash day', 'A slow drain', 'A broken dishwasher', 'A missing beach towel', 'Questions about checkout'];

export function frontPage(phoneNumber: string, hasNotes: boolean, live: boolean): string {
  const callIt = phoneNumber ? `<a class="tap solid" href="tel:${phoneNumber}">${PHONE}Call ${prettyPhone(phoneNumber)}</a>` : '';
  const items = (list: string[], light: 0 | 1 | 2) => `<ul>${list.map((text) => `<li>${house(light)}${text}</li>`).join('')}</ul>`;
  return page(
    'Night Desk: the phone line that lets you sleep',
    `<header class="shore hero">${canvas(
      { horizon: 0.49, moon: [0.74, 0.37], lantern: 0.61, houses: [{ x: 0.15, state: 0, rental: 0 }, { x: 0.33, state: 0, rental: 1 }, { x: 0.5, state: 0, rental: 2 }, { x: 0.92, state: 0, onCall: true }] },
      'hero-scene',
    )}
<div class="bar"><span class="mark">Night Desk</span>${hasNotes ? '<a class="tap" href="/notes">Owner sign in</a>' : ''}</div>
<h1>Go to sleep. <span>Night Desk has the phone.</span></h1>
<div class="under"><div class="talk">${live ? liveLine('/live') : ''}<ol class="call-lines" aria-label="An example call">${CALL.map(
      (line) => `<li data-who="${line.who}"${line.lights ? ` data-lights="${line.lights}"` : ''}><b>${line.name}</b><p>${line.words}</p></li>`,
    ).join('')}</ol></div>
<div class="foot"><p>An AI phone line for vacation rentals. It answers your guests after hours, helps them through the first step, and wakes you only when it can't wait.</p><div class="keys">${callIt}<button class="plain pause" aria-label="Pause the example call" hidden>Pause</button></div></div></div></header>
<main><div class="sort"><section><h2>Worth waking you</h2><p>It phones the on-call person, says what's wrong in one sentence, and puts the guest through.</p>${items(WAKE, 2)}</section>
<section><h2>Can wait until morning</h2><p>It helps if it can, then leaves you a note with the guest's number.</p>${items(WAIT, 1)}</section>
<p class="promise">If anyone is in danger, it tells them to hang up and call 911. It always says it's an AI, and it never records the call.</p></div></main>
<div class="shore dawn">${canvas({ horizon: 0.64, moon: [0.5, -0.5], dawn: 1, houses: [{ x: 0.12, state: 0 }, { x: 0.27, state: 0 }, { x: 0.41, state: 0 }, { x: 0.88, state: 0 }] })}
<div><h2>You slept through all of it.</h2><p>The leak is stopped, the guest is fine, and everything else is a short list to read with your coffee.</p>${callIt}</div>
<footer>${POWERED_BY}</footer></div>`,
    '<meta name="description" content="An AI phone line for vacation rentals. It answers guests after hours and wakes you only when it can\'t wait.">',
  );
}
