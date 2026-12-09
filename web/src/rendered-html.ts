// A remove list, not an allow list: an `elements` allow list drops every
// unlisted element WITH its children, which loses real Jira text (<font>,
// <time>, <details>, <center>, <figure>, <label>). setHTML removes script, on*
// handlers and javascript: URLs whatever the config says.
// A bare "svg" names the HTML-namespace element and matches nothing, so svg and
// math are named with their namespaces.
const REMOVE_ELEMENTS: SanitizerElement[] = [
  "style",
  "template",
  "form",
  "input",
  "button",
  "select",
  "option",
  "textarea",
  "dialog",
  "object",
  "embed",
  "iframe",
  "frame",
  "frameset",
  "video",
  "audio",
  "source",
  "link",
  "meta",
  "base",
  { name: "svg", namespace: "http://www.w3.org/2000/svg" },
  { name: "math", namespace: "http://www.w3.org/1998/Math/MathML" },
];
const ATTRIBUTES = ["href", "src", "alt", "title", "colspan", "rowspan"];
const LINK_SCHEMES = ["http:", "https:", "mailto:"];

export function imageProxyURL(instanceId: number, src: string): string {
  return `/api/instances/${instanceId}/image?src=${encodeURIComponent(src)}`;
}

function linkTarget(href: string, siteUrl: string): string | null {
  try {
    const url = new URL(href, siteUrl || undefined);

    return LINK_SCHEMES.includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export function rewriteRendered(root: Element, instanceId: number, siteUrl: string): void {
  for (const img of Array.from(root.querySelectorAll("img"))) {
    const src = img.getAttribute("src");
    if (src === null || src === "") {
      img.remove();
      continue;
    }
    img.removeAttribute("srcset");
    img.setAttribute("src", imageProxyURL(instanceId, src));
  }

  for (const a of Array.from(root.querySelectorAll("a[href]"))) {
    const target = linkTarget(a.getAttribute("href") ?? "", siteUrl);
    if (target === null) {
      a.replaceWith(a.ownerDocument.createTextNode(a.textContent ?? ""));
      continue;
    }
    a.setAttribute("href", target);
    a.setAttribute("target", "_blank");
    a.setAttribute("rel", "noopener");
  }
}

export function renderedDescription(
  html: string,
  instanceId: number,
  siteUrl: string,
): DocumentFragment {
  const fragment = document.createDocumentFragment();

  if (!("setHTML" in Element.prototype)) {
    const body = new DOMParser().parseFromString(html, "text/html").body;
    fragment.append(document.createTextNode(body.textContent ?? ""));

    return fragment;
  }

  // The inert document has no browsing context, so nothing loads before the rewrite.
  const holder = document.implementation.createHTMLDocument("").createElement("div");
  holder.setHTML?.(html, {
    sanitizer: { removeElements: REMOVE_ELEMENTS, attributes: ATTRIBUTES },
  });
  rewriteRendered(holder, instanceId, siteUrl);
  for (const child of Array.from(holder.childNodes)) {
    fragment.append(document.adoptNode(child));
  }

  return fragment;
}
