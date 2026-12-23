/**
 * A plain word check that runs before the AI, so a caller in danger hears "call 911" at once,
 * even if the AI is slow or down. It is meant to be jumpy: a false alarm costs one sentence.
 */
const DANGER: RegExp[] = [
  /\b(house|kitchen|room|deck|stove|oven|grill|wall|outlet|unit|place|building|it'?s|is) (is |are )?on fire\b/,
  /\b(there'?s|there is|we have|got) (a |an )?(\w+ )?fire\b(?! ?(place|pit|alarm|extinguisher|stick))/,
  /\bflames?\b/,
  /\b(lots of|full of|filling with|see|seeing|smell|smelling|there'?s|there is) (\w+ )?smoke\b(?! ?(detector|alarm))/,
  /\bsmells? (like |of )?(natural )?gas\b|\bgas (leak|smell)\b|\bsmelling gas\b/,
  /\bcarbon monoxide\b|\b(co|c o) (alarm|detector)\b/,
  /\b(not|isn'?t|stopped|can'?t|cannot|trouble|hard time) breath(e|ing)\b/,
  /\bunconscious\b|\bpassed out\b|\bwon'?t wake up\b|\bnot responding\b|\bcollapsed\b/,
  /\bdrown(ed|ing)\b/,
  /\bheart attack\b|\bchest pains?\b|\bstroke\b|\bseizure\b|\boverdosed?\b/,
  /\bbleeding (badly|a lot|heavily)\b|\bwon'?t stop bleeding\b/,
  /\belectrocuted\b|\bsparks?\b|\bsparking\b/,
  /\bbreaking in\b|\bbroke in\b|\bintruder\b|\b(has|have|with) a (gun|knife)\b/,
];

export const CALL_911 = 'If anyone could be hurt or in danger, get out if you can, hang up, and call 911 right now. ';

export function soundsDangerous(words: string): boolean {
  const text = words.toLowerCase().replace(/[’]/g, "'");
  return DANGER.some((pattern) => pattern.test(text));
}
