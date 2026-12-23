import { readFileSync } from 'node:fs';
import { z } from 'zod';

const Rental = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  alsoCalled: z.array(z.string()).default([]),
  currentGuestLastName: z.string().optional(),
  forAnyCaller: z.record(z.string(), z.string()),
  forTheGuestOnly: z.record(z.string(), z.string()).default({}),
});
export type Rental = z.infer<typeof Rental>;

export function loadRentals(file: string): Rental[] {
  return z.array(Rental).min(1).parse(JSON.parse(readFileSync(file, 'utf8')));
}

const plain = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');

/** What a caller may hear. Guest-only details need the last name on the current booking. */
export function factsFor(rental: Rental, guestLastName?: string) {
  const onBooking = rental.currentGuestLastName ? plain(rental.currentGuestLastName) : '';
  const isGuest = onBooking !== '' && plain(guestLastName ?? '') === onBooking;
  return {
    rental: rental.name,
    facts: rental.forAnyCaller,
    ...(isGuest
      ? { guestOnly: rental.forTheGuestOnly }
      : { withheld: `${Object.keys(rental.forTheGuestOnly).join(', ')}: needs the last name on the booking` }),
  };
}

/** The rental a caller just named, if any. Only used to light the right window early; the AI decides for itself. */
export function mentioned(rentals: Rental[], words: string): Rental | undefined {
  const text = ` ${words.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  return rentals.find((r) => [r.name, ...r.alsoCalled].some((name) => text.includes(` ${name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `)));
}
