import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { DEFAULT_LEVELS } from "../src/levels";
import { installPriorityWidget, PRIORITY_TYPE } from "../src/widget";

const { notices, menus, FakeMenu } = vi.hoisted(() => {
  const menus: FakeMenu[] = [];
  /** A dropdown that records whether it's open, and what clicking each item does. */
  class FakeMenu {
    open = false;
    readonly clicks: (() => void)[] = [];
    private hidden = () => {};
    setUseNativeMenu(): this {
      return this;
    }
    onHide(callback: () => void): void {
      this.hidden = callback;
    }
    addItem(build: (item: object) => void): this {
      const item = {
        setTitle: () => item,
        setChecked: () => item,
        onClick: (click: () => void) => {
          this.clicks.push(click);
          return item;
        },
      };
      build(item);
      return this;
    }
    showAtPosition(): this {
      this.open = true;
      menus.push(this);
      return this;
    }
    hide(): this {
      this.open = false;
      this.hidden();
      return this;
    }
  }
  return { notices: [] as string[], menus, FakeMenu };
});
vi.mock("obsidian", () => ({
  Menu: FakeMenu,
  Notice: class {
    constructor(message: string) {
      notices.push(message);
    }
  },
  PluginSettingTab: class {},
  Setting: class {},
}));

beforeEach(() => {
  notices.length = 0;
  menus.length = 0;
  vi.stubGlobal("createDiv", () => ({}));
  vi.stubGlobal("createFragment", (build: (frag: FakeElement) => void) => build(new FakeElement()));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

/** The parts of an Obsidian element that a pill uses. It counts as attached to the document. */
class FakeElement extends EventTarget {
  readonly isConnected = true;
  readonly dataset = {};
  readonly style = { setProperty: () => {}, removeProperty: () => {} };
  readonly children: FakeElement[] = [];
  createSpan(): FakeElement {
    const child = new FakeElement();
    this.children.push(child);
    return child;
  }
  empty(): void {}
  addClass(): void {}
  setText(): void {}
  getBoundingClientRect() {
    return { left: 0, bottom: 0 };
  }
}

interface ResultClasses {
  Base: new () => object;
  Text: new () => object;
  Checkbox: new () => object;
}

/** Render results as in Obsidian 1.15: a shared base class, and one class per type. */
function results(): ResultClasses {
  class Base {
    focus(): void {
      this.onFocus();
    }
    onFocus(): void {}
  }
  class Text extends Base {
    setValue(): void {}
    commit(): void {}
  }
  class Checkbox extends Base {
    setValue(): void {}
  }
  return { Base, Text, Checkbox };
}

function appWith({ Text, Checkbox }: Omit<ResultClasses, "Base">) {
  const widget = (type: string, render: () => object) => ({ type, name: () => type, icon: "", validate: () => true, render });
  const text = widget("text", () => new Text());
  const checkbox = widget("checkbox", () => new Checkbox());
  const manager = {
    registeredTypeWidgets: { text, checkbox },
    getTypeInfo(_key: string, value?: unknown) {
      const native = typeof value === "boolean" ? checkbox : text;
      return { expected: native, inferred: native };
    },
    trigger: () => {},
  };
  const app = { metadataTypeManager: manager, workspace: { on: () => ({}), offref: () => {} } } as unknown as App;
  const widgetFor = (value: unknown) => manager.getTypeInfo("priority", value).inferred;
  return { app, widgetFor, typeOf: (value: unknown) => widgetFor(value).type };
}

const install = (app: App) => installPriorityWidget({ app, settings: { levels: [...DEFAULT_LEVELS] } });
const addMethod = (target: new () => object, name: string): void => {
  Object.defineProperty(target.prototype, name, { value: () => {}, configurable: true });
};

describe("finishPopoverEdit", () => {
  it("closes an open dropdown, whose items then write nothing", () => {
    const { app, widgetFor } = appWith(results());
    install(app);
    const render = widgetFor("2 - High").render as unknown as (
      el: FakeElement,
      value: unknown,
      context: object,
    ) => { finishPopoverEdit(): void };
    const el = new FakeElement();
    const onChange = vi.fn();
    const pill = render(el, "2 - High", { onChange });
    const open = () => {
      el.children[0]?.dispatchEvent(new Event("click"));
      return menus.at(-1);
    };

    const closed = open();
    expect(closed?.open).toBe(true);
    pill.finishPopoverEdit();
    expect(closed?.open).toBe(false);
    closed?.clicks[0]?.();
    expect(onChange).not.toHaveBeenCalled();

    open()?.clicks[0]?.();
    expect(onChange).toHaveBeenCalledExactlyOnceWith("0 - top");
  });
});

describe("the startup check", () => {
  it("accepts results like 1.15's, and gives the native field back on uninstall", () => {
    const { app, typeOf } = appWith(results());
    const uninstall = install(app);
    expect(typeOf("2 - High")).toBe(PRIORITY_TYPE);
    expect(notices).toEqual([]);
    uninstall();
    expect(typeOf("2 - High")).toBe("text");
  });

  it("accepts results like 1.16's, which add finishPopoverEdit", () => {
    const classes = results();
    addMethod(classes.Base, "finishPopoverEdit");
    const { app, typeOf } = appWith(classes);
    install(app);
    expect(typeOf("2 - High")).toBe(PRIORITY_TYPE);
    expect(notices).toEqual([]);
  });

  it.each([
    ["their base class", ["Base"]],
    ["each of their classes", ["Text", "Checkbox"]],
  ] as const)("keeps the native field, with one message, when %s has a method the pill lacks", (_where, targets) => {
    const classes = results();
    for (const target of targets) addMethod(classes[target], "nextVersionMethod");
    const { app, typeOf } = appWith(classes);
    const uninstall = install(app);
    expect(typeOf("2 - High")).toBe("text");
    expect(typeOf(true)).toBe("checkbox");
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("nextVersionMethod()");
    uninstall();
    expect(typeOf("2 - High")).toBe("text");
  });

  it("notices a shared method that is set on each result instead of a class", () => {
    const { Text, Checkbox } = results();
    const { app, typeOf } = appWith({
      Text: class extends Text {
        nextVersionMethod = () => {};
      },
      Checkbox: class extends Checkbox {
        nextVersionMethod = () => {};
      },
    });
    install(app);
    expect(typeOf("2 - High")).toBe("text");
    expect(notices).toHaveLength(1);
  });

  it.each([
    ["a new method", "Checkbox", "nextVersionMethod"],
    ["its own version of a method every object has", "Text", "toString"],
  ] as const)("accepts %s that only one result has", (_what, target, name) => {
    const classes = results();
    addMethod(classes[target], name);
    const { app, typeOf } = appWith(classes);
    install(app);
    expect(typeOf("2 - High")).toBe(PRIORITY_TYPE);
    expect(notices).toEqual([]);
  });
});
