/** FNV-1a over UTF-16 code units, folded onto twelve hues 30 degrees apart. */
export function avatarHue(accountId: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < accountId.length; i++) {
    h ^= accountId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }

  return (h % 12) * 30;
}

/** First letter of the first and last word. Array.from keeps a surrogate pair whole. */
export function initials(displayName: string): string {
  const words = displayName.split(/\s+/).filter(Boolean);
  const first = words[0];
  const last = words[words.length - 1];
  if (first === undefined || last === undefined) return "?";
  const letter = (word: string) => (Array.from(word)[0] ?? "").toUpperCase();

  return words.length === 1 ? letter(first) : letter(first) + letter(last);
}

export function paintAvatar(el: HTMLElement, accountId: string, displayName: string): void {
  el.classList.add("that-avatar");
  el.style.setProperty("--h", String(avatarHue(accountId)));
  el.textContent = initials(displayName);
  el.setAttribute("aria-hidden", "true");
}
