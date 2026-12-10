/** Letters and digits without the look-alikes (no 0/O, 1/I/L), so a reference is easy to read out. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const LENGTH = 6;

export const REFERENCE_PATTERN = /^DEMO-[A-HJKMNP-Z2-9]{6}$/;

/**
 * A made-up reference number for the demo confirmation, such as "DEMO-7QK2XM". It is random and
 * not tied to any record: nothing is sent anywhere, and the "DEMO-" prefix says so. `random`
 * is a parameter so a test can pass a fixed sequence.
 */
export function makeDemoReference(random: () => number = Math.random): string {
  let code = "";
  for (let i = 0; i < LENGTH; i += 1) {
    const index = Math.min(ALPHABET.length - 1, Math.floor(random() * ALPHABET.length));
    code += ALPHABET.charAt(index);
  }
  return `DEMO-${code}`;
}
