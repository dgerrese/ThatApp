import { mountFilterMenu, type FilterMenuModel } from "../filter-menu";

/**
 * The Filter button, its menu and its cue (#25). Data goes in through `model` and a choice comes
 * out as a `that-filter-choice` event; the element stores nothing and filters nothing.
 */
export class ThatFilterMenu extends HTMLElement {
  #menu: ReturnType<typeof mountFilterMenu> | null = null;
  #model: FilterMenuModel | null = null;

  set model(model: FilterMenuModel) {
    this.#model = model;
    this.#menu?.paint(model);
  }

  connectedCallback(): void {
    if (this.#menu) return;
    this.#menu = mountFilterMenu(this);
    if (this.#model) this.#menu.paint(this.#model);
  }

  connectedMoveCallback(): void {}

  focusButton(): void {
    this.#menu?.focusButton();
  }
}

customElements.define("that-filter-menu", ThatFilterMenu);
