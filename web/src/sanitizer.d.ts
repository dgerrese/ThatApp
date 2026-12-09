// TypeScript 5.9's lib.dom.d.ts has no Sanitizer API. setHTML is optional so
// its absence (Firefox ESR 140) type-checks as the fallback branch without a cast.
type SanitizerElement = string | { name: string; namespace?: string };
interface SanitizerConfig {
  removeElements?: SanitizerElement[];
  attributes?: string[];
}
interface SetHTMLOptions {
  sanitizer?: SanitizerConfig;
}
interface Element {
  setHTML?(html: string, options?: SetHTMLOptions): void;
}
