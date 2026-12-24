import { Menu, Notice, type App, type EventRef } from "obsidian";
import { describeRaw, matchPriority, textColorFor, type PriorityLevel, type PriorityMatch } from "./levels";
import { PROPERTY_NAME } from "./settings";

/**
 * How the pill gets into Obsidian (internal API, checked against 1.15.1 and 1.16.2):
 *
 * `app.metadataTypeManager.getTypeInfo(key, value)` picks the widget that renders a property
 * value. Exactly three callers pass a value: the Properties panel row (create + re-render) and
 * the Bases table cell. We override `getTypeInfo` on this app's instance and return our widget
 * only for those value calls on the `priority` key. One-argument calls (type menus, Bases column
 * icons and filters, property suggestions) stay native, and the widget is never added to
 * `registeredTypeWidgets`, so it can't appear in a type menu or be saved from one into
 * `assignedWidgets` / `.obsidian/types.json`.
 *
 * Refresh: every rendered pill registers itself in `livePills`. `refreshWidgets()` re-renders
 * each one in place with the current levels. This is needed because Bases keeps a cell's widget
 * while the widget identity and raw value are unchanged, so re-triggering a render alone would
 * not repaint open cells after a color edit. Bases also renders cells before attaching them, so
 * "not in the document" doesn't mean "gone": pills are held weakly and leave with their element.
 */
export const PRIORITY_TYPE = "priority-level";

interface WidgetContext {
  app: App;
  key: string;
  sourcePath: string;
  onChange(value: unknown): void;
  blur(): void;
}

interface RenderedWidget {
  type?: string;
  containerEl: HTMLElement;
  focus(target?: string): void;
  setValue(value: unknown): void;
  /** Since 1.16. Obsidian calls it on every property when a note closes, so without it a tab can't leave the note. */
  finishPopoverEdit(): void;
}

/** Methods of a built-in render result that our pill has, or that only the built-in classes call. */
const KNOWN_RESULT_METHODS: Partial<Record<keyof RenderedWidget | "onFocus", true>> = {
  focus: true,
  setValue: true,
  finishPopoverEdit: true,
  onFocus: true,
};

interface PropertyWidget {
  type: string;
  name(): string;
  icon: string;
  validate(value: unknown): boolean;
  render(el: HTMLElement, value: unknown, context: WidgetContext): RenderedWidget;
}

interface TypeInfo {
  expected: PropertyWidget;
  inferred: PropertyWidget;
}

interface MetadataTypeManager {
  registeredTypeWidgets: Record<string, PropertyWidget>;
  getTypeInfo: (this: MetadataTypeManager, key: string, value?: unknown) => TypeInfo;
  trigger(name: string, ...data: unknown[]): void;
}

interface PillHost {
  app: App;
  settings: { levels: PriorityLevel[] };
}

/** Returns what a built-in widget renders, or how it differs from the shape our widget copies. Throws if the widget does. */
function checkWidget(app: App, widget: Partial<PropertyWidget> | undefined): Record<string, unknown> | string {
  if (!widget) return "is missing";
  if (typeof widget.type !== "string") return "has no type string";
  if (typeof widget.name !== "function") return "has no name()";
  if (typeof widget.icon !== "string") return "has no icon string";
  if (typeof widget.validate !== "function") return "has no validate()";
  if (typeof widget.render !== "function") return "has no render()";
  // Only a rendered result shows what `render` returns. The element is never attached and the callbacks do nothing.
  const context: WidgetContext = { app, key: PROPERTY_NAME, sourcePath: "", onChange: () => {}, blur: () => {} };
  const rendered = widget.render(createDiv(), null, context) as unknown as Record<string, unknown> | undefined;
  return typeof rendered?.focus === "function" ? rendered : "has a render() result without focus()";
}

/**
 * A method that both built-in results have and our pill doesn't: Obsidian may call it on every
 * property, ours included. A method of only one of them can't be called that way.
 */
function unknownSharedMethod(text: Record<string, unknown>, checkbox: Record<string, unknown>): string | undefined {
  for (let owner: object | null = text; owner && owner !== Object.prototype; owner = Object.getPrototypeOf(owner) as object | null) {
    const found = Object.getOwnPropertyNames(owner).find(
      (name) =>
        !Object.hasOwn(KNOWN_RESULT_METHODS, name) &&
        !(name in Object.prototype) &&
        typeof text[name] === "function" &&
        typeof checkbox[name] === "function",
    );
    if (found !== undefined) return found;
  }
  return undefined;
}

/** Text for anything thrown; `String()` itself throws on a value like `Object.create(null)`. */
export function errorText(err: unknown): string {
  try {
    return String(err);
  } catch {
    return "a value with no text form";
  }
}

interface CheckedManager {
  mtm: MetadataTypeManager;
  /** Read at the end of the checks: they call getTypeInfo, and a method may replace itself on its first call. */
  getTypeInfo: MetadataTypeManager["getTypeInfo"];
}

/** Returns the manager if its shape matches what the widget needs, or why it doesn't. */
function findTypeManager(app: App): CheckedManager | string {
  try {
    return checkTypeManager(app);
  } catch (err) {
    return `checking its property widgets threw ${errorText(err)}`;
  }
}

function checkTypeManager(app: App): CheckedManager | string {
  const mtm = (app as App & { metadataTypeManager?: Partial<MetadataTypeManager> })
    .metadataTypeManager;
  if (!mtm) return "app.metadataTypeManager is missing";
  const { getTypeInfo } = mtm;
  if (typeof getTypeInfo !== "function") return "getTypeInfo is not a function";
  if (typeof mtm.trigger !== "function") return "trigger is not a function";
  // Labels render through the text widget, old true/false values through the checkbox.
  const text = checkWidget(app, mtm.registeredTypeWidgets?.text);
  if (typeof text === "string") return `the built-in text widget ${text}`;
  const checkbox = checkWidget(app, mtm.registeredTypeWidgets?.checkbox);
  if (typeof checkbox === "string") return `the built-in checkbox widget ${checkbox}`;
  const unknownMethod = unknownSharedMethod(text, checkbox);
  if (unknownMethod !== undefined) return `the built-in widgets have a new method, ${unknownMethod}()`;
  for (const value of ["probe", true]) {
    const info: Partial<TypeInfo> | undefined = getTypeInfo.call(mtm as MetadataTypeManager, PROPERTY_NAME, value);
    for (const kind of ["expected", "inferred"] as const) {
      const checked = checkWidget(app, info?.[kind]);
      if (typeof checked === "string") return `getTypeInfo's ${kind} widget for a ${typeof value} ${checked}`;
    }
  }
  const { getTypeInfo: current } = mtm;
  if (typeof current !== "function") return "getTypeInfo is not a function after a call";
  return { mtm: mtm as MetadataTypeManager, getTypeInfo: current };
}

function showMismatch(reason: string): void {
  console.warn(`Priority Property: disabled, ${reason}`);
  new Notice(
    `Priority Property can't hook into this version of Obsidian (${reason}). ` +
      "The priority property keeps its normal editor.",
  );
}

/**
 * Renders the pill for `match` into `el` (replacing its contents). The tooltip repeats the value,
 * since a narrow Bases cell cuts it off with an ellipsis.
 */
export function renderPill(el: HTMLElement, match: PriorityMatch, levels: readonly PriorityLevel[]): void {
  el.empty();
  el.addClass("priority-pill");
  el.dataset.priorityKind = match.kind;
  el.style.removeProperty("--priority-bg");
  el.style.removeProperty("--priority-fg");
  switch (match.kind) {
    case "level":
      el.style.setProperty("--priority-bg", match.level.color);
      el.style.setProperty("--priority-fg", textColorFor(match.level.color));
      el.setText(match.level.label);
      el.title = `Priority: ${match.level.label}. Click to change.`;
      break;
    case "legacy":
      el.setText(`Legacy: ${String(match.value)}`);
      el.title = `Old true/false priority value: ${String(match.value)}. Click to pick a level.`;
      break;
    case "unknown": {
      const text = describeRaw(match.raw);
      el.setText(text);
      el.title = `"${text}" doesn't match any of the ${levels.length} priority levels. Click to pick one.`;
      break;
    }
    case "empty":
      el.setText("Pick priority");
      el.title = "No priority set. Click to pick a level.";
      break;
  }
}

class PriorityPill implements RenderedWidget {
  readonly type = PRIORITY_TYPE;
  readonly pillEl: HTMLElement;
  private menu: Menu | null = null;
  /** Bumped whenever an open menu stops being valid; a pick only counts with the token it opened with. */
  private menuToken = 0;

  constructor(
    readonly containerEl: HTMLElement,
    private value: unknown,
    private readonly host: PillHost,
    private readonly context: WidgetContext,
    /** False once the widget is uninstalled; from then on the pill ignores clicks and keys, and never writes. */
    private readonly installed: () => boolean,
  ) {
    this.pillEl = containerEl.createSpan({ attr: { tabindex: "0", role: "button" } });
    this.pillEl.addEventListener("click", (evt) => {
      if (!this.installed()) return;
      evt.preventDefault();
      evt.stopPropagation();
      this.openMenu();
    });
    this.pillEl.addEventListener("keydown", (evt) => {
      if (evt.isComposing || !this.installed()) return;
      if (evt.key === "Enter" || evt.key === " ") {
        evt.preventDefault();
        evt.stopPropagation();
        this.openMenu();
      } else if (evt.key === "Escape") {
        evt.preventDefault();
        evt.stopPropagation();
        context.blur();
      }
    });
    this.refresh();
  }

  get connected(): boolean {
    return this.pillEl.isConnected;
  }

  refresh(): void {
    renderPill(this.pillEl, matchPriority(this.value, this.host.settings.levels), this.host.settings.levels);
  }

  focus(): void {
    this.pillEl.focus();
  }

  setValue(value: unknown): void {
    this.closeMenu();
    this.value = value;
    this.refresh();
  }

  finishPopoverEdit(): void {
    this.closeMenu();
  }

  closeMenu(): void {
    this.menuToken++;
    const menu = this.menu;
    this.menu = null;
    menu?.hide();
  }

  private openMenu(): void {
    this.closeMenu();
    const token = this.menuToken;
    const { levels } = this.host.settings;
    const current = matchPriority(this.value, levels);
    // Native menus would drop the colored pill titles to plain text.
    const menu = new Menu().setUseNativeMenu(false);
    this.menu = menu;
    menu.onHide(() => {
      if (this.menu === menu) this.menu = null;
    });
    levels.forEach((level, index) => {
      const label = level.label;
      menu.addItem((item) => {
        const title = createFragment((frag) => {
          renderPill(frag.createSpan(), { kind: "level", index, level }, levels);
        });
        item
          .setTitle(title)
          .setChecked(current.kind === "level" && current.index === index)
          .onClick(() => {
            // The Properties panel's onChange writes to whichever file the leaf shows now, so a
            // menu left open across a file switch, a new value or a levels change must not write.
            if (token !== this.menuToken || !this.installed() || !this.connected) return;
            if (!this.host.settings.levels.some((l) => l.label === label)) return;
            this.setValue(label);
            this.context.onChange(label);
          });
      });
    });
    const rect = this.pillEl.getBoundingClientRect();
    menu.showAtPosition({ x: rect.left, y: rect.bottom }, this.pillEl.doc);
  }
}

/** A pill lives as long as its element, whose listeners hold it. */
const livePills = new Set<WeakRef<PriorityPill>>();
const collected = new FinalizationRegistry<WeakRef<PriorityPill>>((ref) => livePills.delete(ref));

function track(pill: PriorityPill): void {
  const ref = new WeakRef(pill);
  livePills.add(ref);
  collected.register(pill, ref);
}

function closeAllMenus(): void {
  for (const ref of livePills) ref.deref()?.closeMenu();
}

function forgetAll(): void {
  closeAllMenus();
  livePills.clear();
}

/** Closes open pill menus and re-renders every open pill with the current levels; see the module comment. */
export function refreshWidgets(): void {
  for (const ref of livePills) {
    const pill = ref.deref();
    pill?.closeMenu();
    pill?.refresh();
  }
}

/**
 * Makes `priority` values render as pills in this app. Returns the uninstaller. If the internal
 * API doesn't match, leaves native Properties alone, shows one Notice and returns a no-op.
 */
export function installPriorityWidget(host: PillHost): () => void {
  const found = findTypeManager(host.app);
  if (typeof found === "string") {
    showMismatch(found);
    return () => {};
  }
  const { mtm, getTypeInfo: previous } = found;
  let active = true;

  const widget: PropertyWidget = {
    type: PRIORITY_TYPE,
    name: () => "Priority",
    icon: "lucide-flag",
    validate: () => true,
    render: (el, value, context) => {
      const pill = new PriorityPill(el, value, host, context, () => active);
      track(pill);
      return pill;
    },
  };

  let ownBefore: PropertyDescriptor | undefined;
  let fileOpenRef: EventRef | undefined;
  const override = function (this: MetadataTypeManager, ...args: [string, unknown?]): TypeInfo {
    const key: unknown = args[0];
    if (active && args.length >= 2 && typeof key === "string" && key.toLowerCase() === PROPERTY_NAME) {
      return { expected: widget, inferred: widget };
    }
    return previous.apply(this, args);
  };
  const uninstall = (): void => {
    // This alone kills every pill and makes the override a pass-through; the rest is cleanup.
    active = false;
    // Unwrap only if nobody wrapped us since.
    if (Object.getOwnPropertyDescriptor(mtm, "getTypeInfo")?.value === override) {
      try {
        if (ownBefore) Object.defineProperty(mtm, "getTypeInfo", ownBefore);
        else delete (mtm as Partial<MetadataTypeManager>).getTypeInfo;
      } catch {
        // Someone locked the property since; the inactive override stays.
      }
    }
    if (fileOpenRef) host.app.workspace.offref(fileOpenRef);
    forgetAll();
    try {
      mtm.trigger("changed", PROPERTY_NAME);
    } catch {
      // A listener failed: open rows keep their inactive pills until Obsidian redraws them.
    }
  };
  try {
    // Descriptors, not reads and assignments: a getter can throw and a setter can ignore the value.
    ownBefore = Object.getOwnPropertyDescriptor(mtm, "getTypeInfo");
    // A menu opened on the old note must not stay up after switching notes.
    fileOpenRef = host.app.workspace.on("file-open", closeAllMenus);
    // Keeps an existing property's flags: a non-configurable one can still take a new value, but not new flags.
    const { configurable = true, enumerable = true, writable = true } = ownBefore ?? {};
    Object.defineProperty(mtm, "getTypeInfo", { value: override, writable, configurable, enumerable });
    mtm.trigger("changed", PROPERTY_NAME);
  } catch (err) {
    try {
      uninstall();
    } catch {
      // The pills and the override are already inactive; what's left must not cost the Notice.
    }
    showMismatch(`setup failed: ${errorText(err)}`);
    return () => {};
  }

  return () => {
    if (active) uninstall();
  };
}
