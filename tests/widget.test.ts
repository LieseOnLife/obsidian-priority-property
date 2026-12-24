import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import { DEFAULT_LEVELS } from "../src/levels";
import { installPriorityWidget, PRIORITY_TYPE } from "../src/widget";

const { notices } = vi.hoisted(() => ({ notices: [] as string[] }));
vi.mock("obsidian", () => ({
  Menu: class {},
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
  vi.stubGlobal("createDiv", () => ({}));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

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
  return { app, typeOf: (value: unknown) => manager.getTypeInfo("priority", value).inferred.type };
}

const install = (app: App) => installPriorityWidget({ app, settings: { levels: [...DEFAULT_LEVELS] } });
const addMethod = (target: new () => object, name: string): void => {
  Object.defineProperty(target.prototype, name, { value: () => {}, configurable: true });
};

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
    install(app)();
    expect(typeOf("2 - High")).toBe("text");
    expect(typeOf(true)).toBe("checkbox");
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("nextVersionMethod()");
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

  it("accepts a new method that only one result has", () => {
    const classes = results();
    addMethod(classes.Checkbox, "nextVersionMethod");
    const { app, typeOf } = appWith(classes);
    install(app);
    expect(typeOf("2 - High")).toBe(PRIORITY_TYPE);
    expect(notices).toEqual([]);
  });
});
