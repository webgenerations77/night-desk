# Night Desk

A phone line for vacation rental guests with a problem at 2 a.m.

A guest calls. Night Desk works out which rental they are in and how urgent it is, walks them through the first step (like shutting off the water), and then either phones the on-call person and connects them, or saves a note for the morning.

**Status:** first version. The tests run whole calls against stand-ins for Twilio and Claude. It has not yet taken a real phone call.

## What happens on a call

1. Twilio answers and turns speech into text with [Conversation Relay](https://www.twilio.com/docs/voice/conversationrelay).
2. A plain word check looks for danger (fire, gas, someone not breathing). If it matches, the caller hears "call 911" at once, before the AI has answered.
3. Claude talks with the guest. It can look up a rental, save a note, or connect the on-call person.
4. For an emergency, the on-call person hears a one-sentence summary and presses 1 to take the call. The key press keeps voicemail from "answering".
5. If nobody picks up, Night Desk tries the next person, saves an emergency note, and goes back to the guest with the conversation intact.

If the AI fails during a call, the guest is put straight through to the on-call person.

## The pages

The front page (`/`) plays an example call over a shore at night. It is drawn live in the browser: a lit window is someone who needs something, and each voice moves the light on the water. Set `PHONE_NUMBER` to show the number to call. The houses, people and words in the example are made up.

While a real call is going on, the shore follows it. A lantern appears when somebody calls, moves into their rental's window once they say which one it is, turns red if it can't wait, and the house across the water lights up when the on-call person picks up. The light on the water moves while each side talks. The owner's notes page always does this and names the rental. The front page does it only with `LIVE_FRONT_PAGE=yes`, and then shows no names, numbers or words. Nothing said on a call is ever sent to either page.

For the owner's notes, set `NOTES_PASSWORD` and open `https://YOUR-ADDRESS/notes` on your phone. Emergencies nobody answered come first, then what can wait. Tap to call the guest back, or mark a note done. The houses at the top are your rentals; a red window is an emergency nobody answered.

## Safety choices

- It says it is an AI and does not record audio. It saves only short notes, with the caller's number.
- It cannot call 911, and says so.
- Wi-Fi details need the last name on the booking. Door codes are not stored at all.
- It only ever phones the numbers in `ON_CALL`, never one a caller gives.
- Requests must carry Twilio's signature. Calls are limited in length, per day, and at once.

## Run it

You need Node 22.18 or newer, a paid Twilio account with a voice number, and a Claude API key.

```sh
npm install
cp .env.example .env    # then fill it in
npm test
npm start
```

In the Twilio Console, open your phone number and set:

- **A call comes in:** Webhook, `https://YOUR-ADDRESS/voice`, HTTP POST
- **Call status changes:** `https://YOUR-ADDRESS/call-status`, HTTP POST

Conversation Relay also has to be switched on for the account; see Twilio's [onboarding page](https://www.twilio.com/docs/voice/conversationrelay/onboarding).

Leave `ON_CALL` empty for **demo mode**: a recorded stand-in answers and nobody's phone rings.

The rentals in `data/rentals.example.json` are made up. Put real ones in `data/rentals.local.json`, which git ignores, and point `RENTALS_FILE` at it.

## Known limits

- Calls in progress live in memory, so run one copy, and expect a restart to drop them.
- Notes are lines in a file (`NOTES_FILE`), which needs a disk that survives restarts.

## License

The code is under the MIT license. The Spinach Creations name and logo (`public/sc-logo.png`) are not; replace them if you run your own copy. The fonts, Anybody and Atkinson Hyperlegible Next, are under the SIL Open Font License (`public/fonts/OFL.txt`).
