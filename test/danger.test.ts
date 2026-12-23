import assert from 'node:assert/strict';
import { test } from 'node:test';
import { soundsDangerous } from '../src/danger.ts';

for (const words of [
  'The kitchen is on fire',
  "There's a fire in the living room",
  'I smell gas in the hallway',
  'There is smoke coming out of the outlet',
  'My husband is not breathing',
  'My dad passed out in the bathroom',
  'The carbon monoxide detector is going off',
  'Somebody is breaking in',
  'The outlet is sparking',
  'She has chest pain',
]) {
  test(`danger: ${words}`, () => assert.equal(soundsDangerous(words), true));
}

for (const words of [
  'Water is coming through the ceiling',
  'How do I light the fire pit?',
  "There's a fireplace, can we use it?",
  'The smoke detector is chirping',
  'What is the Wi-Fi password?',
  "We're locked out",
  'Is there a gas grill?',
  'The AC stopped working',
]) {
  test(`not danger: ${words}`, () => assert.equal(soundsDangerous(words), false));
}
