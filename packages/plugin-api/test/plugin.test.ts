import { describe, expect, it } from "vitest";
import type { Json } from "../src/json.ts";
import { type PluginContext, definePlugin, startPlugin } from "../src/plugin.ts";
import { Endpoint, pagePair } from "../src/protocol.ts";
import { apiVersion } from "../src/version.ts";

/** The app's end, answering as the app would, and recording what it was told. */
function fakeApp(
  hello: Json = {
    id: "word-count",
    api: apiVersion,
    language: "fr",
    direction: "ltr",
    settings: { goal: 500 },
  },
) {
  const [appSide, pluginSide] = pagePair();
  const app = new Endpoint(appSide);
  const registered = new Map<string, number>();
  const told: string[] = [];
  app.handle("hello", (api) => {
    told.push(`hello ${api as string}`);
    return hello;
  });
  app.handle("commands.register", (id, callback) => {
    if (id === "undeclared") throw new Error("The manifest declares no command undeclared.");
    registered.set(id as string, callback as number);
    told.push(`register ${id as string}`);
    return null;
  });
  app.handle("commands.unregister", (id) => {
    registered.delete(id as string);
    told.push(`unregister ${id as string}`);
    return null;
  });
  app.handle("codeBlocks.register", (language, callback) => {
    registered.set(`block ${language as string}`, callback as number);
    told.push(`register block ${language as string}`);
    return null;
  });
  app.handle("codeBlocks.unregister", (language) => {
    registered.delete(`block ${language as string}`);
    told.push(`unregister block ${language as string}`);
    return null;
  });
  app.handle("blocks.register", (type, callback) => {
    registered.set(`view ${type as string}`, callback as number);
    told.push(`register view ${type as string}`);
    return null;
  });
  app.handle("views.register", (id, callback) => {
    registered.set(`view-of ${id as string}`, callback as number);
    return null;
  });
  app.handle("propertyTypes.register", (id, callback) => {
    registered.set(`property ${id as string}`, callback as number);
    return null;
  });
  app.handle("propertyTypes.set", (slot, value) => {
    told.push(`set ${slot as string} ${JSON.stringify(value)}`);
    return null;
  });
  app.handle("layouts.register", (id, callback) => {
    registered.set(`layout ${id as string}`, callback as number);
    return null;
  });
  for (const method of ["layouts.open", "layouts.set", "layouts.options"]) {
    app.handle(method, (...args) => {
      told.push(`${method} ${JSON.stringify(args)}`);
      return null;
    });
  }
  app.handle("views.open", (id) => {
    told.push(`open ${id as string}`);
    return null;
  });
  app.handle("panels.register", (id, callback) => {
    registered.set(`panel ${id as string}`, callback as number);
    told.push(`register panel ${id as string}`);
    return null;
  });
  app.handle("blocks.change", (slot, attrs) => {
    told.push(`change ${slot as string} ${JSON.stringify(attrs)}`);
    return null;
  });
  app.handle("ready", () => {
    told.push("ready");
    return null;
  });
  return { app, pluginSide, registered, told };
}

describe("startPlugin", () => {
  it("says hello, activates the plugin with the app's answer, and says when it is ready", async () => {
    const { app, pluginSide, told } = fakeApp();
    let seen: unknown;
    const endpoint = await startPlugin(
      definePlugin({
        activate(context) {
          seen = { id: context.id, language: context.language, direction: context.direction };
        },
      }),
      pluginSide,
    );
    expect(seen).toEqual({ id: "word-count", language: "fr", direction: "ltr" });
    expect(told).toEqual([`hello ${apiVersion}`, "ready"]);
    endpoint.close();
    app.close();
  });

  it("registers commands the app runs by their callback, until they are disposed", async () => {
    const { app, pluginSide, registered, told } = fakeApp();
    let counted = 0;
    let disposable: { dispose(): Promise<void> } | undefined;
    const endpoint = await startPlugin(
      definePlugin({
        async activate(context) {
          disposable = await context.commands.register("count", () => {
            counted++;
          });
        },
      }),
      pluginSide,
    );
    const callback = registered.get("count");
    expect(callback).toBeTypeOf("number");
    await app.call("callback", callback ?? 0);
    await app.call("callback", callback ?? 0);
    expect(counted).toBe(2);
    await disposable?.dispose();
    await disposable?.dispose();
    expect(told.filter((line) => line.startsWith("unregister"))).toEqual(["unregister count"]);
    await expect(app.call("callback", callback ?? 0)).rejects.toThrow(
      "The plugin has no such callback.",
    );
    await expect(app.call("callback", "not a number")).rejects.toThrow(
      "The plugin has no such callback.",
    );
    endpoint.close();
    app.close();
  });

  it("draws code blocks the app asks for, with what the app says about each", async () => {
    const { app, pluginSide, registered, told } = fakeApp();
    let disposable: { dispose(): Promise<void> } | undefined;
    const endpoint = await startPlugin(
      definePlugin({
        async activate(context) {
          disposable = await context.codeBlocks.register("abc", (source, block) =>
            source === ""
              ? null
              : source === "bad"
                ? { error: "Not ABC." }
                : { html: `<b>${source}</b> ${block.language} ${block.theme} ${block.target}` },
          );
        },
      }),
      pluginSide,
    );
    const callback = registered.get("block abc") ?? 0;
    const block = { language: "abc", info: "abc x=1", theme: "dark", target: "editor" };
    expect(await app.call("callback", callback, "X:1", block)).toEqual({
      html: "<b>X:1</b> abc dark editor",
    });
    expect(await app.call("callback", callback, "bad", block)).toEqual({ error: "Not ABC." });
    expect(await app.call("callback", callback, "", block)).toBeNull();
    // Whatever else the app passes as the code is no code.
    expect(await app.call("callback", callback, 3, block)).toBeNull();
    await disposable?.dispose();
    expect(told).toContain("unregister block abc");
    endpoint.close();
    app.close();
  });

  it("offers actions below a code block's HTML, and runs the one the person clicks", async () => {
    const { app, pluginSide, registered } = fakeApp();
    const ran: string[] = [];
    const endpoint = await startPlugin(
      definePlugin({
        async activate(context) {
          await context.codeBlocks.register(
            "abc",
            (source) => ({
              html: `<b>${source}</b>`,
              actions: [{ id: "import", name: "Import as database" }],
            }),
            (action, source, note) => {
              ran.push(`${action} ${source} ${note?.path ?? "no note"}`);
            },
          );
          await context.codeBlocks.register("plain", () => ({ html: "<i>x</i>" }));
        },
      }),
      pluginSide,
    );
    const block = { language: "abc", info: "abc", theme: "light", target: "editor" };
    const abc = registered.get("block abc") ?? 0;
    expect(await app.call("callback", abc, "X", block)).toEqual({
      html: "<b>X</b>",
      actions: [{ id: "import", name: "Import as database" }],
    });
    const note = { id: "n1", title: "Plan", path: "Plan.md" };
    expect(await app.call("callback", abc, { act: "import" }, "X", note)).toBeNull();
    expect(await app.call("callback", abc, { act: "import" }, "Y", null)).toBeNull();
    expect(ran).toEqual(["import X Plan.md", "import Y no note"]);
    // A block registered with no actions refuses one.
    const plain = registered.get("block plain") ?? 0;
    await expect(app.call("callback", plain, { act: "import" }, "X", null)).rejects.toThrow(
      "The code block has no actions.",
    );
    endpoint.close();
    app.close();
  });

  it("hands the app a database to import, and reads what it did or that it was declined", async () => {
    const { app, pluginSide } = fakeApp();
    const asked: Json[] = [];
    let answer: Json = { path: "Issues.md", made: 2, changed: 1 };
    app.handle("vault.importDatabase", (database) => {
      asked.push(database ?? null);
      return answer;
    });
    let reached: PluginContext["vault"] | undefined;
    const endpoint = await startPlugin(
      definePlugin({
        activate(context) {
          reached = context.vault;
        },
      }),
      pluginSide,
    );
    if (reached === undefined) throw new Error("No vault.");
    const database = {
      name: "Issues",
      source: "https://github.com/fzn0x/nether/issues",
      match: "url",
      properties: [
        { key: "url", type: "url" as const },
        { key: "labels", type: "multiSelect" as const, options: ["bug"] },
      ],
      rows: [
        { title: "One", values: { url: "https://x/1", labels: ["bug"] }, text: "Body." },
        { title: "Two", values: { url: "https://x/2", labels: [] } },
      ],
    };
    expect(await reached.importDatabase(database)).toEqual({
      path: "Issues.md",
      made: 2,
      changed: 1,
    });
    expect(asked).toEqual([database]);
    answer = null;
    expect(await reached.importDatabase(database)).toBeUndefined();
    answer = { path: "Issues.md" };
    await expect(reached.importDatabase(database)).rejects.toThrow(
      "The app did not say what it imported.",
    );
    endpoint.close();
    app.close();
  });

  it("mounts a block's view in the element its slot names, updates it and unmounts it", async () => {
    const { app, pluginSide, registered, told } = fakeApp();
    const element = { textContent: "" } as HTMLElement;
    const seen: string[] = [];
    let change: ((attrs: { readonly count: number }) => Promise<void>) | undefined;
    const endpoint = await startPlugin(
      definePlugin({
        async activate(context) {
          await context.blocks.register("tally", {
            mount(into, props, block) {
              into.textContent = `${JSON.stringify(props.attrs)} ${String(props.editable)}`;
              change = (attrs) => block.setAttrs(attrs);
              return {
                update(next) {
                  seen.push(`update ${JSON.stringify(next.attrs)}`);
                },
                unmount() {
                  seen.push("unmount");
                },
              };
            },
          });
          await context.blocks.register("plain", {
            mount(into) {
              into.textContent = "plain";
            },
          });
        },
      }),
      pluginSide,
      { element: (slot) => (slot === "s1" || slot === "s2" ? element : undefined) },
    );
    const tally = registered.get("view tally") ?? 0;
    const props = { attrs: { count: 1 }, editable: true, theme: "light" };
    await app.call("callback", tally, "mount", "s1", props);
    expect(element.textContent).toBe('{"count":1} true');
    await change?.({ count: 2 });
    expect(told).toContain('change s1 {"count":2}');
    await app.call("callback", tally, "update", "s1", { ...props, attrs: { count: 2 } });
    await app.call("callback", tally, "unmount", "s1");
    // Once unmounted, the view hears nothing more.
    await app.call("callback", tally, "update", "s1", props);
    expect(seen).toEqual(['update {"count":2}', "unmount"]);
    // A view that returns nothing mounts, updates and unmounts all the same.
    const plain = registered.get("view plain") ?? 0;
    await app.call("callback", plain, "mount", "s2", props);
    expect(element.textContent).toBe("plain");
    await app.call("callback", plain, "update", "s2", props);
    await app.call("callback", plain, "unmount", "s2");
    await expect(app.call("callback", tally, "mount", "elsewhere", props)).rejects.toThrow(
      "The app gave the view no element.",
    );
    await expect(app.call("callback", tally, "mount", 3, props)).rejects.toThrow(
      "The app named no view.",
    );
    await expect(app.call("callback", tally, "dance", "s1", props)).rejects.toThrow(
      'A view cannot "dance".',
    );
    endpoint.close();
    app.close();
  });

  it("mounts a panel's view, tells it of the note it is beside, and unmounts it", async () => {
    const { app, pluginSide, registered } = fakeApp();
    const element = { textContent: "" } as HTMLElement;
    const seen: string[] = [];
    const endpoint = await startPlugin(
      definePlugin({
        async activate(context) {
          await context.panels.register("words", {
            mount(into, props) {
              into.textContent = props.note?.title ?? "";
              return {
                update(next) {
                  seen.push(next.note?.title ?? "");
                },
                unmount() {
                  seen.push("unmount");
                },
              };
            },
          });
        },
      }),
      pluginSide,
      { element: () => element },
    );
    const words = registered.get("panel words") ?? 0;
    const beside = (title: string) => ({
      theme: "dark",
      note: { id: "n1", title, path: `${title}.md` },
    });
    await app.call("callback", words, "mount", "p1", beside("Roadmap"));
    expect(element.textContent).toBe("Roadmap");
    await app.call("callback", words, "update", "p1", beside("Ideas"));
    await app.call("callback", words, "unmount", "p1");
    expect(seen).toEqual(["Ideas", "unmount"]);
    endpoint.close();
    app.close();
  });

  it("mounts a pane's view of a file, and asks the app to open a view of its own", async () => {
    const { app, pluginSide, registered, told } = fakeApp();
    const element = { textContent: "" } as HTMLElement;
    let openStats: (() => Promise<void>) | undefined;
    const endpoint = await startPlugin(
      definePlugin({
        async activate(context) {
          await context.views.register("sheet", {
            mount(into, props) {
              into.textContent = props.file?.path ?? "";
              return undefined;
            },
          });
          openStats = () => context.views.open("stats");
        },
      }),
      pluginSide,
      { element: () => element },
    );
    const sheet = registered.get("view-of sheet") ?? 0;
    await app.call("callback", sheet, "mount", "v1", { theme: "light", file: { path: "a.csv" } });
    expect(element.textContent).toBe("a.csv");
    await app.call("callback", sheet, "unmount", "v1");
    await openStats?.();
    expect(told).toContain("open stats");
    endpoint.close();
    app.close();
  });

  it("mounts a layout's view of a database's rows, which changes them through the app", async () => {
    const { app, pluginSide, registered, told } = fakeApp();
    const element = { textContent: "" } as HTMLElement;
    let database: import("../src/plugin.ts").LaidOut | undefined;
    const endpoint = await startPlugin(
      definePlugin({
        async activate(context) {
          await context.layouts.register("pins", {
            mount(into, props, laidOut) {
              into.textContent = props.rows.map((row) => row.title).join(", ");
              database = laidOut;
              return undefined;
            },
          });
        },
      }),
      pluginSide,
      { element: () => element },
    );
    await app.call("callback", registered.get("layout pins") ?? 0, "mount", "l1", {
      view: { name: "Map", options: {} },
      rows: [
        { id: "r1", title: "Paris", values: {} },
        { id: "r2", title: "Lyon", values: {} },
      ],
      properties: [],
      editable: true,
      theme: "light",
    });
    expect(element.textContent).toBe("Paris, Lyon");
    await database?.openRow("r1");
    await database?.setValue("r2", "visited", true);
    await database?.setOptions({ zoom: 5 });
    expect(told.filter((line) => line.startsWith("layouts."))).toEqual([
      'layouts.open ["l1","r1"]',
      'layouts.set ["l1","r2","visited",true]',
      'layouts.options ["l1",{"zoom":5}]',
    ]);
    endpoint.close();
    app.close();
  });

  it("mounts a property type's view of a value, which sets it through the app", async () => {
    const { app, pluginSide, registered, told } = fakeApp();
    const element = { textContent: "" } as HTMLElement;
    let setValue: ((value: number) => Promise<void>) | undefined;
    const endpoint = await startPlugin(
      definePlugin({
        async activate(context) {
          await context.propertyTypes.register("rating", {
            mount(into, props, property) {
              into.textContent = "*".repeat(typeof props.value === "number" ? props.value : 0);
              setValue = (value) => property.setValue(value);
              return undefined;
            },
          });
        },
      }),
      pluginSide,
      { element: () => element },
    );
    await app.call("callback", registered.get("property rating") ?? 0, "mount", "p1", {
      key: "rating",
      value: 3,
      editable: true,
      theme: "light",
    });
    expect(element.textContent).toBe("***");
    await setValue?.(4);
    expect(told).toContain("set p1 4");
    endpoint.close();
    app.close();
  });

  it("lets the surface go of a view's element once it unmounts, or fails to mount", async () => {
    const { app, pluginSide, registered } = fakeApp();
    const released: string[] = [];
    const endpoint = await startPlugin(
      definePlugin({
        async activate(context) {
          await context.blocks.register("tally", {
            mount: (_element, props) => {
              if (props.attrs.fail === true) throw new Error("It cannot draw that.");
              return {
                unmount() {
                  throw new Error("It cannot let go.");
                },
              };
            },
          });
        },
      }),
      pluginSide,
      {
        element: () => ({ textContent: "" }) as HTMLElement,
        release: (slot) => {
          released.push(slot);
        },
      },
    );
    const tally = registered.get("view tally") ?? 0;
    const props = { attrs: {}, editable: true, theme: "light" };
    await app.call("callback", tally, "mount", "s1", props);
    await expect(app.call("callback", tally, "unmount", "s1")).rejects.toThrow("It cannot let go.");
    await expect(
      app.call("callback", tally, "mount", "s2", { ...props, attrs: { fail: true } }),
    ).rejects.toThrow("It cannot draw that.");
    expect(released).toEqual(["s1", "s2"]);
    endpoint.close();
    app.close();
  });

  it("reaches the vault through the app, and hears of the notes that change", async () => {
    const { app, pluginSide, told } = fakeApp();
    app.handle("vault.notes", () => [
      { id: "n1", path: "Ideas.md", title: "Ideas" },
      { id: 2, path: "Odd.md" },
    ]);
    app.handle("vault.read", (path) => `# ${path as string}\n`);
    app.handle("vault.files", () => ["pic.png", 3]);
    app.handle("vault.readFile", () => btoa("png"));
    app.handle("vault.write", (path, text) => {
      told.push(`write ${path as string} ${text as string}`);
      return null;
    });
    app.handle("vault.remove", (path) => {
      told.push(`remove ${path as string}`);
      return null;
    });
    app.handle("vault.writeFile", (path, data) => {
      told.push(`writeFile ${path as string} ${atob(data as string)}`);
      return "attachments/pic 1.png";
    });
    app.handle("vault.watch", () => {
      told.push("watch");
      return null;
    });
    app.handle("vault.unwatch", () => {
      told.push("unwatch");
      return null;
    });
    let reached: PluginContext["vault"] | undefined;
    const endpoint = await startPlugin(
      definePlugin({
        activate(context) {
          reached = context.vault;
        },
      }),
      pluginSide,
    );
    if (reached === undefined) throw new Error("No vault.");
    // What does not read as a note or a path is left out.
    expect(await reached.notes()).toEqual([{ id: "n1", path: "Ideas.md", title: "Ideas" }]);
    expect(await reached.read("Ideas.md")).toBe("# Ideas.md\n");
    expect(await reached.files()).toEqual(["pic.png"]);
    expect(new TextDecoder().decode(await reached.readFile("pic.png"))).toBe("png");
    await reached.write("Ideas.md", "More.");
    await reached.remove("Ideas.md");
    expect(await reached.writeFile("attachments/pic.png", new TextEncoder().encode("png"))).toBe(
      "attachments/pic 1.png",
    );
    const heard: string[] = [];
    const first = await reached.onChange((paths) => heard.push(`first ${paths.join()}`));
    const second = await reached.onChange((paths) => heard.push(`second ${paths.join()}`));
    await app.call("vault.changed", ["Ideas.md", 4]);
    await first.dispose();
    await first.dispose();
    await app.call("vault.changed", ["Plan.md"]);
    await second.dispose();
    expect(heard).toEqual(["first Ideas.md", "second Ideas.md", "second Plan.md"]);
    expect(told.filter((each) => !each.startsWith("hello") && each !== "ready")).toEqual([
      "write Ideas.md More.",
      "remove Ideas.md",
      "writeFile attachments/pic.png png",
      "watch",
      "unwatch",
    ]);
    endpoint.close();
    app.close();
  });

  it("previews links with plain fields, and does a preview's action for its note", async () => {
    const { app, pluginSide, registered } = fakeApp();
    app.handle("linkPreviews.register", (id, callback) => {
      registered.set(`preview ${id as string}`, callback as number);
      return null;
    });
    const acted: string[] = [];
    const endpoint = await startPlugin(
      definePlugin({
        async activate(context) {
          await context.linkPreviews.register("issues", {
            preview: (url) =>
              url.endsWith("/1")
                ? {
                    title: "#1 Crash",
                    site: "fzn0x/nether",
                    state: "open",
                    facts: [{ name: "Author", value: "octocat" }],
                    actions: [{ id: "copy", name: "Copy into the note" }],
                  }
                : undefined,
            act(action, url, note) {
              acted.push(`${action} ${url} ${note?.path ?? "none"}`);
            },
          });
        },
      }),
      pluginSide,
    );
    const callback = registered.get("preview issues");
    if (callback === undefined) throw new Error("Nothing registered.");
    const url = "https://github.com/fzn0x/nether/issues/1";
    expect(await app.call("callback", callback, "preview", url)).toEqual({
      title: "#1 Crash",
      site: "fzn0x/nether",
      state: "open",
      facts: [{ name: "Author", value: "octocat" }],
      actions: [{ id: "copy", name: "Copy into the note" }],
    });
    expect(await app.call("callback", callback, "preview", `${url}0`)).toBeNull();
    await app.call("callback", callback, "act", "copy", url, {
      id: "n1",
      title: "Ideas",
      path: "Ideas.md",
    });
    await app.call("callback", callback, "act", "copy", url, null);
    expect(acted).toEqual([`copy ${url} Ideas.md`, `copy ${url} none`]);
    await expect(app.call("callback", callback, "odd")).rejects.toThrow(
      "The app asked the link preview for no such thing.",
    );
    endpoint.close();
    app.close();
  });

  it("lists the person's connections, asks for one, and hears when they change", async () => {
    const { app, pluginSide, told } = fakeApp();
    const work = {
      id: "c1",
      service: "ics",
      name: "Work",
      address: "calendar.example.org",
      where: "device",
    };
    app.handle("connections.list", () => [
      { ...work, account: "ada", web: "example.org" },
      { ...work, id: "c2", service: "dropbox" },
      { ...work, id: "c3", where: "cloud" },
      "odd",
    ]);
    for (const method of ["connections.add", "connections.watch", "connections.unwatch"]) {
      app.handle(method, (...args) => {
        told.push(`${method} ${JSON.stringify(args)}`);
        return null;
      });
    }
    let reached: PluginContext["connections"] | undefined;
    const endpoint = await startPlugin(
      definePlugin({
        activate(context) {
          reached = context.connections;
        },
      }),
      pluginSide,
    );
    if (reached === undefined) throw new Error("No connections.");
    // What does not read as a connection of a known service is left out.
    expect(await reached.list()).toEqual([{ ...work, account: "ada", web: "example.org" }]);
    await reached.add("ics");
    const heard: string[] = [];
    const first = await reached.onChange((each) => heard.push(`first ${String(each.length)}`));
    const second = await reached.onChange((each) => heard.push(`second ${String(each.length)}`));
    await app.call("connections.changed", [work]);
    await first.dispose();
    await first.dispose();
    await app.call("connections.changed", null);
    await second.dispose();
    expect(heard).toEqual(["first 1", "second 1", "second 0"]);
    expect(told.filter((each) => each.startsWith("connections"))).toEqual([
      'connections.add ["ics"]',
      "connections.watch []",
      "connections.unwatch []",
    ]);
    endpoint.close();
    app.close();
  });

  it("asks the app whether a connection may reach another origin, and reads only true as yes", async () => {
    const { app, pluginSide, told } = fakeApp();
    const answers: Json[] = [true, false, "yes"];
    app.handle("connections.allow", (...args) => {
      told.push(`allow ${JSON.stringify(args)}`);
      return answers.shift() ?? null;
    });
    let reached: PluginContext["connections"] | undefined;
    const endpoint = await startPlugin(
      definePlugin({
        activate(context) {
          reached = context.connections;
        },
      }),
      pluginSide,
    );
    if (reached === undefined) throw new Error("No connections.");
    const origin = "https://p42-caldav.icloud.com";
    expect(await reached.allow("c1", origin)).toBe(true);
    expect(await reached.allow("c1", origin)).toBe(false);
    expect(await reached.allow("c1", origin)).toBe(false);
    expect(told.filter((each) => each.startsWith("allow"))).toEqual(
      Array.from({ length: 3 }, () => `allow ["c1","${origin}"]`),
    );
    endpoint.close();
    app.close();
  });

  it("sends requests through the app, and reads its answers as text or bytes", async () => {
    const { app, pluginSide } = fakeApp();
    const sent: Json[] = [];
    app.handle("http.fetch", (request) => {
      sent.push(request ?? null);
      const as = (request as { as?: string } | null)?.as;
      return as === "bytes"
        ? { status: 200, headers: { "content-type": "image/png", odd: 3 }, base64: btoa("png") }
        : { status: 207, headers: { etag: '"1"' }, text: "BEGIN:VCALENDAR" };
    });
    let http: PluginContext["http"] | undefined;
    const endpoint = await startPlugin(
      definePlugin({
        activate(context) {
          http = context.http;
        },
      }),
      pluginSide,
    );
    if (http === undefined) throw new Error("No requests.");
    expect(await http.fetch({ connection: "c1" })).toEqual({
      status: 207,
      headers: { etag: '"1"' },
      text: "BEGIN:VCALENDAR",
    });
    const bytes = await http.fetch({
      connection: "c1",
      url: "/pic.png",
      method: "REPORT",
      headers: { depth: "1" },
      body: "<x/>",
      as: "bytes",
    });
    expect(bytes.headers).toEqual({ "content-type": "image/png" });
    expect(new TextDecoder().decode(bytes.bytes)).toBe("png");
    expect(sent).toEqual([
      { connection: "c1", url: "", method: "GET", headers: {}, as: "text" },
      {
        connection: "c1",
        url: "/pic.png",
        method: "REPORT",
        headers: { depth: "1" },
        body: "<x/>",
        as: "bytes",
      },
    ]);
    app.handle("http.fetch", () => ({ status: "ok" }));
    await expect(http.fetch({ connection: "c1" })).rejects.toThrow(
      "The app gave no answer to the request.",
    );
    endpoint.close();
    app.close();
  });

  it("keeps values on the device through the app", async () => {
    const { app, pluginSide } = fakeApp();
    const kept = new Map<string, Json>();
    app.handle("store.get", (key) =>
      kept.has(key as string) ? { value: kept.get(key as string) ?? null } : {},
    );
    app.handle("store.set", (key, value) => {
      kept.set(key as string, value ?? null);
      return null;
    });
    app.handle("store.delete", (key) => {
      kept.delete(key as string);
      return null;
    });
    app.handle("store.keys", () => [...kept.keys(), 4]);
    let store: PluginContext["store"] | undefined;
    const endpoint = await startPlugin(
      definePlugin({
        activate(context) {
          store = context.store;
        },
      }),
      pluginSide,
    );
    if (store === undefined) throw new Error("No store.");
    expect(await store.get("events")).toBeUndefined();
    await store.set("events", [{ title: "Standup" }]);
    await store.set("empty", null);
    expect(await store.get("events")).toEqual([{ title: "Standup" }]);
    expect(await store.get("empty")).toBeNull();
    expect(await store.keys()).toEqual(["events", "empty"]);
    await store.delete("events");
    expect(await store.keys()).toEqual(["empty"]);
    endpoint.close();
    app.close();
  });

  it("says when the app gives no note or no file", async () => {
    const { app, pluginSide } = fakeApp();
    app.handle("vault.read", () => null);
    app.handle("vault.readFile", () => null);
    app.handle("vault.writeFile", () => null);
    let reached: PluginContext["vault"] | undefined;
    const endpoint = await startPlugin(
      definePlugin({
        activate(context) {
          reached = context.vault;
        },
      }),
      pluginSide,
    );
    await expect(reached?.read("Ideas.md")).rejects.toThrow("The app gave no note.");
    await expect(reached?.readFile("pic.png")).rejects.toThrow("The app gave no file.");
    await expect(reached?.writeFile("pic.png", new Uint8Array([1]))).rejects.toThrow(
      "The app kept no file.",
    );
    endpoint.close();
    app.close();
  });

  it("has no element for a view when the app gives it no surface", async () => {
    const { app, pluginSide, registered } = fakeApp();
    const endpoint = await startPlugin(
      definePlugin({
        async activate(context) {
          await context.blocks.register("tally", { mount: () => undefined });
        },
      }),
      pluginSide,
    );
    await expect(
      app.call("callback", registered.get("view tally") ?? 0, "mount", "s1", {}),
    ).rejects.toThrow("The app gave the view no element.");
    endpoint.close();
    app.close();
  });

  it("starts with the settings the app gives, and hears when they change", async () => {
    const { app, pluginSide } = fakeApp();
    const heard: unknown[] = [];
    let settings: { values(): unknown } | undefined;
    let stop: (() => Promise<void>) | undefined;
    const endpoint = await startPlugin(
      definePlugin({
        activate(context) {
          settings = context.settings;
          const first = context.settings.onChange((values) => heard.push(values));
          stop = () => first.dispose();
          context.settings.onChange((values) => heard.push(`again ${JSON.stringify(values)}`));
        },
      }),
      pluginSide,
    );
    expect(settings?.values()).toEqual({ goal: 500 });
    await app.call("settings.changed", { goal: 750 });
    expect(settings?.values()).toEqual({ goal: 750 });
    expect(heard).toEqual([{ goal: 750 }, 'again {"goal":750}']);
    await stop?.();
    await app.call("settings.changed", { goal: 1000 });
    expect(heard).toEqual([{ goal: 750 }, 'again {"goal":750}', 'again {"goal":1000}']);
    await expect(app.call("settings.changed", [1])).rejects.toThrow("Settings are a JSON object.");
    endpoint.close();
    app.close();
  });

  it("passes on the app's refusal of a command its manifest does not declare", async () => {
    const { app, pluginSide } = fakeApp();
    await expect(
      startPlugin(
        definePlugin({
          async activate(context) {
            await context.commands.register("undeclared", () => undefined);
          },
        }),
        pluginSide,
      ),
    ).rejects.toThrow("The manifest declares no command undeclared.");
    app.close();
  });

  it("stops when the app speaks another version of the API, or gives no answer it can read", async () => {
    const other = fakeApp({
      id: "a",
      api: "9.0.0",
      language: "en",
      direction: "ltr",
      settings: {},
    });
    await expect(
      startPlugin(definePlugin({ activate: () => undefined }), other.pluginSide),
    ).rejects.toThrow(`The plugin was built for API ${apiVersion}, and the app speaks 9.0.0.`);
    other.app.close();
    const garbled = fakeApp({
      id: "a",
      api: apiVersion,
      language: "en",
      direction: "up",
      settings: {},
    });
    await expect(
      startPlugin(definePlugin({ activate: () => undefined }), garbled.pluginSide),
    ).rejects.toThrow("The app did not say who the plugin is.");
    garbled.app.close();
  });
});
