/**
 * The per-instance hue ramp. Identity, never state: a hue says which Jira a row
 * came from and never whether anything is wrong.
 *
 * Every hue sits at least 25 degrees from the four reserved by roles — primary
 * 330, running 150, not-pushed 85, failed 25 — and from its neighbours here, so
 * no instance can be mistaken for a state and no two instances for each other.
 * 265 and 175 lead because they are the two the approved design drew. That rule
 * binds the ramp only: a hue the owner chooses (#33) may sit anywhere.
 */
const RAMP = [265, 175, 295, 205, 115, 235] as const;

/**
 * The hue for an instance: the hue the owner chose (#33) when there is one,
 * else the ramp's hue for the instance's stored colour slot (#28). The ramp
 * cycles rather than running out, so a seventh slot is still identifiable — it
 * just shares a hue with the first, which the instance name beside it
 * disambiguates. Hue 0 is a choice, which is why this tests for undefined.
 */
export function instanceHue(slot: number, chosenHue: number | undefined): number {
  const index = ((slot % RAMP.length) + RAMP.length) % RAMP.length;

  return chosenHue ?? RAMP[index] ?? RAMP[0];
}

/**
 * Marks `element` as carrying an instance's identity colour. The name is set as
 * the accessible label rather than left to the hue, so identity survives a
 * monochrome screen and a colour deficiency both. It sets no `title`: a hover
 * tooltip is the caller's, where the dot is a hover target worth one.
 */
export function paintInstanceDot(
  element: HTMLElement,
  slot: number,
  chosenHue: number | undefined,
  name: string,
): void {
  element.classList.add("that-dot");
  element.style.setProperty("--h", String(instanceHue(slot, chosenHue)));
  element.setAttribute("role", "img");
  element.setAttribute("aria-label", name);
}
