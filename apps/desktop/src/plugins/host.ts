// Runs plugins and answers their calls. A plugin is a manifest
// and its code, which starts when what the manifest declares is first used:
// a command chosen, a code block drawn, a block or a panel shown. A
// built-in plugin's module runs in the page; a plugin from a folder of the
// vault runs in a sandboxed frame, and sends the same messages
// through a port. Its views draw in its worker, and the page shows them
// cleaned. Nether's integrations are built-in plugins that run
// apart as those do, and reach services only through the person's
// connections, which only Nether's own plugins may use.
import { type Answer, readPluginRequest } from "@nether/integrations";
import {
  type BlockViewProps,
  type CodeBlockOutput,
  type Connection,
  type DatabaseImport,
  type DatabaseImported,
  Endpoint,
  type Json,
  type JsonObject,
  type LayoutProps,
  type Localized,
  type Manifest,
  type PaneViewProps,
  type PanelProps,
  type Permission,
  type Plugin,
  type PropertyViewProps,
  type PluginContext,
  type Service,
  type Transport,
  apiVersion,
  connectionServices,
  isJsonObject,
  isService,
  localize,
  pagePair,
  portTransport,
  readManifest,
  satisfies,
  settingValues,
  startPlugin,
} from "@nether/plugin-api";
import type { VaultSettings } from "@nether/storage";
import { canBeShortcut } from "../shortcuts.ts";
import { type HostConnections, PluginStoreAccess, refusedConnections } from "./connections.ts";
import { type FrameOpener, openFrame } from "./frame.ts";
import type { BlockDrawing, BlockRegistry } from "./blocks.ts";
import type {
  CodeBlockDrawing,
  CodeBlockRegistry,
  CodeBlockView,
  SlashOffer,
} from "./codeBlocks.ts";
import type { PanelDrawing, PanelHostView, PanelRegistry } from "./panels.ts";
import type { PaneViewDrawing, PaneViewHost, ViewRegistry } from "./views.ts";
import type { LayoutActions, LayoutDrawing, LayoutHost, LayoutRegistry } from "./layouts.ts";
import type { PropertyTypeDrawing, PropertyTypeRegistry } from "./propertyTypes.ts";
import { type LinkPreviewRegistry, readCard } from "./previews.ts";
import type { PropertyChange, PropertyChangeRegistry, PropertyWatcher } from "./propertyChanges.ts";
import type { CommandRegistry } from "./registry.ts";
import type { ViewRenderer } from "./render.ts";
import { readDatabaseImport } from "./imports.ts";
import { type VaultAccess, fromBase64, pluginPath, toBase64 } from "./vault.ts";

/**
 * What only built-in plugins get, as `context.host`: what cannot cross to a
 * sandboxed plugin, such as a React view. It is not part of the SDK, and
 * has no version.
 */
export interface AppHost {
  readonly codeBlocks: {
    /** Shows `view` below code blocks in a language the manifest declares, in a note open in the app. */
    view(language: string, view: CodeBlockView): void;
  };
  readonly panels: {
    /** Fills a panel the manifest declares with `view`. */
    view(id: string, view: PanelHostView): void;
  };
  readonly views: {
    /** Fills a pane with `view`, for a view the manifest declares. */
    view(id: string, view: PaneViewHost): void;
  };
  readonly layouts: {
    /** Shows a database's rows with `view`, for a layout the manifest declares. */
    view(id: string, view: LayoutHost): void;
  };
  readonly properties: {
    /**
     * Runs `watcher` for each property the app changes on this device, for
     * a plugin that watches them; not for what it writes itself.
     */
    watch(watcher: PropertyWatcher): void;
  };
}

/** A built-in plugin's context: the SDK's, and the host's. */
export interface BuiltinContext extends PluginContext {
  readonly host: AppHost;
}

/** A built-in plugin's module, which may use the host; any SDK plugin is one. */
export interface BuiltinModule {
  activate(context: BuiltinContext): void | Promise<void>;
}

/** A plugin that comes with the app. */
export interface BuiltinPlugin {
  /** As its manifest.json would hold it. */
  readonly manifest: unknown;
  /** Its module, which runs in the page with the host; or `apart`. */
  readonly load?: () => Promise<{ readonly default: BuiltinModule }>;
  /**
   * Its code as one module's text, for a built-in plugin that runs apart,
   * in a sandboxed frame as a vault's plugins do, with no host.
   */
  readonly apart?: () => Promise<string>;
  /** Whether it is off until the vault turns it on, as integrations are. */
  readonly off?: boolean;
  /**
   * Whether its layouts keep the app's own names, as `board`, not
   * `plugin-id/board`: the built-in layouts' plugin.
   */
  readonly appLayouts?: boolean;
  /**
   * Whether its code watches the properties the app changes, as triggers
   * do: it starts at the first change.
   */
  readonly watchesProperties?: boolean;
}

/**
 * A plugin from the vault's `.nether/plugins/<id>/`, which this device
 * approved; it runs in a sandboxed frame, with no host.
 */
export interface FolderPlugin {
  /** As its manifest.json holds it. */
  readonly manifest: unknown;
  /** Its main.js, as approved. */
  readonly code: string;
}

/** The registries plugins add to. */
export interface Registries {
  readonly commands: CommandRegistry;
  readonly codeBlocks: CodeBlockRegistry;
  readonly blocks: BlockRegistry;
  readonly panels: PanelRegistry;
  readonly views: ViewRegistry;
  readonly layouts: LayoutRegistry;
  readonly propertyTypes: PropertyTypeRegistry;
  readonly propertyChanges: PropertyChangeRegistry;
  /** The links plugins preview; none where the app shows no previews of plugins. */
  readonly linkPreviews?: LinkPreviewRegistry;
}

export interface HostOptions {
  /** The app's language and its direction, which plugins are told. */
  readonly language: string;
  readonly direction: "ltr" | "rtl";
  /** The app's end and the plugin's of a connection: within the page, unless a test says otherwise. */
  readonly connect?: () => readonly [Transport, Transport];
  /** Told when a plugin cannot start, or one of its commands fails. */
  readonly onError?: (plugin: string, message: string) => void;
  /** Asked to open a plugin's view of its own, `plugin-id:view`, in the pane. */
  readonly onOpenView?: (id: string) => void;
  /** Opens a plugin from a folder's frame: a sandboxed frame, unless a test says otherwise. */
  readonly openFrame?: FrameOpener;
  /** How long a plugin from a folder may take to start, in milliseconds. */
  readonly startTime?: number;
  /** The vault open, as plugins that ask for it reach it. */
  readonly vault?: () => VaultAccess | undefined;
  /** The person's connections, which Nether's own plugins reach as they ask. */
  readonly connections?: HostConnections;
  /** The vault's settings on this device, where plugins keep their stores. */
  readonly settings?: () => VaultSettings | undefined;
  /**
   * Shows the person a database a plugin asks to import, and makes it if
   * they agree; undefined when they do not.
   */
  readonly onImportDatabase?: (
    database: DatabaseImport,
    plugin: { readonly id: string; readonly name: string },
  ) => Promise<DatabaseImported | undefined>;
}

/**
 * Where a plugin's code comes from: the app, in the page; or run in a
 * frame, from a folder of the vault or, for a built-in plugin that runs
 * apart, from the app.
 */
type Source =
  | {
      readonly kind: "builtin";
      readonly load: () => Promise<{ readonly default: BuiltinModule }>;
    }
  | {
      readonly kind: "frame";
      readonly code: string | (() => Promise<string>);
      readonly network: boolean;
      /** Whether it is Nether's own, which may use connections. */
      readonly builtin: boolean;
    };

/** Whether a plugin's code is Nether's own, which may use the person's connections. */
function isOwn(source: Source): boolean {
  return source.kind === "builtin" || source.builtin;
}

/** A plugin running: the app's end of its connection, and what stops it. */
interface Running {
  readonly app: Endpoint;
  stop(): void;
}

interface Added {
  readonly manifest: Manifest;
  readonly source: Source;
  /** What takes away what its manifest declares. */
  readonly removers: (() => void)[];
  /** The commands its code attached, each to the callback that runs it. */
  readonly attached: Map<string, number>;
  /** The code block languages its code attached, each to the callback that draws it. */
  readonly drawers: Map<string, number>;
  /** The live views of code blocks its code attached through the host, by language. */
  readonly views: Map<string, CodeBlockView>;
  /** The block types its code attached views to, each to the callback that runs the view. */
  readonly blockViews: Map<string, number>;
  /** The panels its code attached views to, by ID: a callback, or a live view through the host. */
  readonly panelViews: Map<string, number | PanelHostView>;
  /** The views of panes its code attached, by ID: a callback, or a live view through the host. */
  readonly paneViews: Map<string, number | PaneViewHost>;
  /** The layouts its code attached views to, by ID: a callback, or a live view through the host. */
  readonly layoutViews: Map<string, number | LayoutHost>;
  /** The property types its code attached views to, each to the callback that runs the view. */
  readonly propertyViews: Map<string, number>;
  /** The link previews its code attached, each to the callback that answers it. */
  readonly previewers: Map<string, number>;
  /** What its code runs for each property the app changes, if it watches them. */
  watcher?: PropertyWatcher | undefined;
  /** Its connection, once its code has been asked for. */
  running?: Promise<Running> | undefined;
  /** What it keeps on the device, once it first asks. */
  store?: PluginStoreAccess | undefined;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Where a plugin's view mounts, by the slot named for it. */
interface Slot {
  readonly plugin: string;
  readonly element: HTMLElement;
  /** Told what a block's view changes the block to. */
  readonly onChange?: (attrs: JsonObject) => void;
  /** What a layout's view changes in its database. */
  readonly layout?: LayoutActions;
  /** Told what a property type's view sets its value to. */
  readonly setValue?: (value: Json) => void;
  /** For a plugin from a folder, what shows what its worker draws. */
  renderer?: ViewRenderer;
}

/** A property type's view's props as they cross to a plugin. */
function propertyProps(props: PropertyViewProps): Json {
  return { key: props.key, value: props.value, editable: props.editable, theme: props.theme };
}

/** A layout's props as they cross to a plugin. */
function layoutProps(props: LayoutProps): Json {
  return {
    view: { name: props.view.name, options: props.view.options },
    rows: props.rows.map((row) => ({ id: row.id, title: row.title, values: row.values })),
    ...(props.groups === undefined
      ? {}
      : { groups: props.groups.map((group) => ({ value: group.value, rows: [...group.rows] })) }),
    properties: props.properties.map((property) => ({
      key: property.key,
      name: property.name,
      type: property.type,
    })),
    editable: props.editable,
    theme: props.theme,
  };
}

/** A block view's props as they cross to a plugin. */
function blockProps(props: BlockViewProps): Json {
  return { attrs: props.attrs, editable: props.editable, theme: props.theme };
}

/** A note as it crosses to a plugin, with its day when it is a daily note. */
function noteJson(note: NonNullable<PanelProps["note"]>): Json {
  return {
    id: note.id,
    title: note.title,
    path: note.path,
    ...(note.day === undefined ? {} : { day: note.day }),
  };
}

/** A panel's props as they cross to a plugin. */
function panelProps(props: PanelProps): Json {
  const { note } = props;
  return { theme: props.theme, ...(note === undefined ? {} : { note: noteJson(note) }) };
}

/** A pane's view's props as they cross to a plugin. */
function paneProps(props: PaneViewProps): Json {
  const { file } = props;
  return { theme: props.theme, ...(file === undefined ? {} : { file: { path: file.path } }) };
}

/**
 * What a plugin that runs apart drew, cleaned for the page:
 * links kept only to its connections' web hosts, for Nether's own.
 */
async function cleaned(
  output: CodeBlockOutput,
  network: boolean,
  links: readonly string[],
): Promise<CodeBlockOutput> {
  if (output === null || !("html" in output)) return output;
  const { cleanHtml } = await import("./clean.ts");
  return { ...output, html: cleanHtml(output.html, network, links) };
}

/** What a plugin drew, as the SDK says it may be. */
function readOutput(value: Json): CodeBlockOutput {
  if (value === null) return null;
  if (typeof value === "object" && !Array.isArray(value)) {
    const { html, error, actions } = value as {
      readonly html?: Json;
      readonly error?: Json;
      readonly actions?: Json;
    };
    if (typeof html === "string") {
      // At most four buttons, each with an ID and a label.
      const offered = (Array.isArray(actions) ? actions : []).flatMap((action) =>
        isJsonObject(action) &&
        typeof action.id === "string" &&
        typeof action.name === "string" &&
        action.id !== "" &&
        action.name.trim() !== ""
          ? [{ id: action.id, name: action.name.trim().slice(0, 60) }]
          : [],
      );
      return offered.length === 0 ? { html } : { html, actions: offered.slice(0, 4) };
    }
    if (typeof error === "string") return { error };
  }
  throw new Error("Its code block gave neither HTML nor an error.");
}

export class PluginHost {
  readonly #registries: Registries;
  /** Each plugin's connections' web hosts, as last read, and when. */
  readonly #hosts = new Map<string, { readonly at: number; readonly hosts: readonly string[] }>();
  readonly #options: HostOptions;
  readonly #plugins = new Map<string, Added>();
  readonly #slots = new Map<string, Slot>();
  #nextSlot = 0;
  /** Each plugin's settings as the vault keeps them, read through its fields when it starts. */
  readonly #stored = new Map<string, unknown>();

  constructor(registries: Registries, options: HostOptions) {
    this.#registries = registries;
    this.#options = options;
  }

  /**
   * Adds a built-in plugin: what its manifest declares is there at once,
   * and its code loads when one is first used. Returns what is wrong with
   * it, which keeps it out.
   */
  add(builtin: BuiltinPlugin): readonly string[] {
    const { manifest, problems } = readManifest(builtin.manifest);
    if (manifest === undefined) return problems;
    // One that runs apart is drawn and cleaned as a vault's plugin is, with no host.
    if (builtin.apart !== undefined) {
      const network = manifest.permissions.includes("network");
      return this.#add(
        manifest,
        { kind: "frame", code: builtin.apart, network, builtin: true },
        false,
      );
    }
    if (builtin.load === undefined) return ["It has no code."];
    return this.#add(
      manifest,
      { kind: "builtin", load: builtin.load },
      builtin.appLayouts === true,
      builtin.watchesProperties === true,
    );
  }

  /**
   * Adds a plugin from a folder of the vault, which this device approved:
   * as a built-in one, but its code runs in a sandboxed frame, with the
   * network only if it asks for it, and what it draws is cleaned. One that
   * asks for the person's connections does not run.
   */
  addFolder(folder: FolderPlugin): readonly string[] {
    const { manifest, problems } = readManifest(folder.manifest);
    if (manifest === undefined) return problems;
    const refused = refusedConnections(manifest);
    if (refused !== undefined) return [refused];
    const network = manifest.permissions.includes("network");
    return this.#add(
      manifest,
      { kind: "frame", code: folder.code, network, builtin: false },
      false,
    );
  }

  #add(
    manifest: Manifest,
    source: Source,
    appLayouts: boolean,
    watches = false,
  ): readonly string[] {
    if (this.#plugins.has(manifest.id)) return [`A plugin ${manifest.id} is there already.`];
    if (!satisfies(apiVersion, manifest.api)) {
      return [`It works with API ${manifest.api}, and the app speaks ${apiVersion}.`];
    }
    const { language } = this.#options;
    const offer = (name: Localized, keywords: Localized | undefined): SlashOffer => ({
      name: () => localize(name, language),
      keywords: () => (keywords === undefined ? "" : localize(keywords, language)),
    });
    const taken = [
      ...manifest.contributes.codeBlocks.flatMap((block) => {
        const other = this.#registries.codeBlocks.get(block.language);
        return other === undefined
          ? []
          : [`The plugin ${other.plugin} draws ${block.language} code blocks already.`];
      }),
      ...manifest.contributes.views.flatMap((view) =>
        view.extensions.flatMap((extension) => {
          const other = this.#registries.views.forFile(`a.${extension}`);
          return other === undefined
            ? []
            : [`The plugin ${other.plugin} opens .${extension} files already.`];
        }),
      ),
    ];
    if (taken.length > 0) return taken;
    const plugin: Added = {
      manifest,
      source,
      removers: [],
      attached: new Map(),
      drawers: new Map(),
      views: new Map(),
      blockViews: new Map(),
      panelViews: new Map(),
      paneViews: new Map(),
      layoutViews: new Map(),
      propertyViews: new Map(),
      previewers: new Map(),
    };
    this.#plugins.set(manifest.id, plugin);
    for (const block of manifest.contributes.codeBlocks) {
      const { slash } = block;
      plugin.removers.push(
        this.#registries.codeBlocks.add({
          language: block.language,
          plugin: manifest.id,
          ...(slash === undefined
            ? {}
            : { slash: { ...offer(slash.name, slash.keywords), text: slash.text } }),
          load: () => this.#drawing(plugin, block.language),
        }),
      );
    }
    for (const { type, slash, attrs } of manifest.contributes.blocks) {
      plugin.removers.push(
        this.#registries.blocks.add({
          type: `${manifest.id}/${type}`,
          plugin: manifest.id,
          slash: offer(slash.name, slash.keywords),
          attrs,
          load: () => this.#blockDrawing(plugin, type),
        }),
      );
    }
    for (const panel of manifest.contributes.panels) {
      plugin.removers.push(
        this.#registries.panels.add({
          id: `${manifest.id}:${panel.id}`,
          plugin: manifest.id,
          place: panel.place,
          folded: panel.folded,
          name: () => localize(panel.name, language),
          load: () => this.#panelDrawing(plugin, panel.id),
        }),
      );
    }
    for (const view of manifest.contributes.views) {
      plugin.removers.push(
        this.#registries.views.add({
          id: `${manifest.id}:${view.id}`,
          plugin: manifest.id,
          extensions: view.extensions,
          name: () => localize(view.name, language),
          load: () => this.#paneDrawing(plugin, view.id),
        }),
      );
    }
    for (const layout of manifest.contributes.layouts) {
      plugin.removers.push(
        this.#registries.layouts.add({
          layout: appLayouts ? layout.id : `${manifest.id}/${layout.id}`,
          plugin: manifest.id,
          name: () => localize(layout.name, language),
          load: () => this.#layoutDrawing(plugin, layout.id),
        }),
      );
    }
    for (const property of manifest.contributes.propertyTypes) {
      plugin.removers.push(
        this.#registries.propertyTypes.add({
          type: `${manifest.id}/${property.id}`,
          plugin: manifest.id,
          stores: property.stores,
          name: () => localize(property.name, language),
          load: () => this.#propertyDrawing(plugin, property.id),
        }),
      );
    }
    const previews = this.#registries.linkPreviews;
    for (const entry of manifest.contributes.linkPreviews) {
      if (previews === undefined) break;
      plugin.removers.push(
        previews.add({
          id: `${manifest.id}:${entry.id}`,
          plugin: manifest.id,
          hosts: entry.hosts,
          ...(entry.connections ? { connectionHosts: () => this.#webHosts(plugin) } : {}),
          preview: async (url) =>
            readCard(await this.#answerPreview(plugin, entry.id, ["preview", url])),
          act: async (action, url, note) => {
            await this.#answerPreview(plugin, entry.id, [
              "act",
              action,
              url,
              note === undefined ? null : noteJson(note),
            ]);
          },
        }),
      );
    }
    for (const command of manifest.contributes.commands) {
      plugin.removers.push(
        this.#registries.commands.add({
          id: `${manifest.id}:${command.id}`,
          name: () => localize(command.name, language),
          menu: command.menu,
          keys: command.keys.filter(canBeShortcut),
          plugin: manifest.id,
          ...(source.kind === "frame" && !source.builtin ? { fromVault: true } : {}),
          enabled: () => true,
          run: () => {
            void this.#run(plugin, command.id);
          },
        }),
      );
    }
    if (watches) {
      plugin.removers.push(
        this.#registries.propertyChanges.add(manifest.id, (change) =>
          this.#watching(plugin, change),
        ),
      );
    }
    return [];
  }

  /**
   * A plugin's settings, as the vault keeps them: a plugin that starts
   * later starts with them, and one running is told of them.
   */
  setSettings(id: string, stored: unknown): void {
    this.#stored.set(id, stored);
    const plugin = this.#plugins.get(id);
    if (plugin?.running === undefined) return;
    const values = settingValues(plugin.manifest.contributes.settings, stored);
    plugin.running
      .then(({ app }) => app.call("settings.changed", values))
      .catch((error: unknown) => {
        this.#options.onError?.(id, errorText(error));
      });
  }

  /** The plugins added, by ID. */
  ids(): readonly string[] {
    return [...this.#plugins.keys()];
  }

  /** Stops a plugin, and takes away what it added. */
  remove(id: string): void {
    const plugin = this.#plugins.get(id);
    if (plugin === undefined) return;
    this.#plugins.delete(id);
    for (const remove of plugin.removers) remove();
    void plugin.running?.then(
      (running) => {
        running.stop();
      },
      () => undefined,
    );
  }

  /** Stops every plugin. */
  close(): void {
    for (const id of this.ids()) this.remove(id);
  }

  /** Starts a plugin for a link it previews, and asks its code. */
  async #answerPreview(plugin: Added, id: string, args: Json[]): Promise<Json> {
    const { app } = await this.#start(plugin);
    const callback = plugin.previewers.get(id);
    if (callback === undefined) throw new Error(`Its code did not attach the link preview ${id}.`);
    return app.call("callback", callback, ...args);
  }

  /**
   * The web hosts of the connections Nether's own plugin asked for, as
   * `github.com` or an Enterprise Server's, whose links it previews, and
   * which the cleaning of what it draws keeps links to.
   */
  async #webHosts(plugin: Added): Promise<readonly string[]> {
    const asked = new Set<string>(connectionServices(plugin.manifest));
    const connections = this.#options.connections;
    if (asked.size === 0 || !isOwn(plugin.source) || connections === undefined) return [];
    // Read again after a while, not for each link a note shows.
    const known = this.#hosts.get(plugin.manifest.id);
    if (known !== undefined && Date.now() - known.at < 30_000) return known.hosts;
    const listed = await connections.list().catch(() => []);
    const hosts = [
      ...new Set(
        listed.flatMap((each) =>
          asked.has(each.service) && each.web !== undefined ? [each.web.toLowerCase()] : [],
        ),
      ),
    ];
    this.#hosts.set(plugin.manifest.id, { at: Date.now(), hosts });
    return hosts;
  }

  async #run(plugin: Added, command: string): Promise<void> {
    try {
      const { app } = await this.#start(plugin);
      const callback = plugin.attached.get(command);
      if (callback === undefined) throw new Error(`Its code did not attach ${command}.`);
      await app.call("callback", callback);
    } catch (error) {
      this.#options.onError?.(plugin.manifest.id, errorText(error));
    }
  }

  /** Starts a plugin that watches the properties the app changes, and tells it of one. */
  async #watching(plugin: Added, change: PropertyChange): Promise<void> {
    await this.#start(plugin);
    const watcher = plugin.watcher;
    if (watcher === undefined) throw new Error("Its code did not watch the properties.");
    await watcher(change);
  }

  /** Starts a plugin for a code block, and gives what its code attached to draw the block's language. */
  async #drawing(plugin: Added, language: string): Promise<CodeBlockDrawing> {
    const { app } = await this.#start(plugin);
    const view = plugin.views.get(language);
    const missing = () => new Error(`Its code did not attach ${language} code blocks.`);
    if (view === undefined && !plugin.drawers.has(language)) throw missing();
    return {
      ...(view === undefined ? {} : { view }),
      ...(plugin.drawers.has(language)
        ? {
            render: async (source, { info, theme, target, note }) => {
              // Looked up for each block, so that the plugin can take it away again.
              const callback = plugin.drawers.get(language);
              if (callback === undefined) throw missing();
              const context = {
                language,
                info,
                theme,
                target,
                ...(note === undefined ? {} : { note: noteJson(note) }),
              };
              const output = readOutput(await app.call("callback", callback, source, context));
              const from = plugin.source;
              return from.kind === "frame"
                ? cleaned(output, from.network, await this.#webHosts(plugin))
                : output;
            },
            act: async (action, source, note) => {
              const callback = plugin.drawers.get(language);
              if (callback === undefined) throw missing();
              await app.call(
                "callback",
                callback,
                { act: action },
                source,
                note === undefined ? null : noteJson(note),
              );
            },
          }
        : {}),
    };
  }

  /** Starts a plugin for a block, and gives what mounts its view of the block's type. */
  async #blockDrawing(plugin: Added, type: string): Promise<BlockDrawing> {
    const { app } = await this.#start(plugin);
    const missing = () => new Error(`Its code did not attach a view of ${type} blocks.`);
    if (!plugin.blockViews.has(type)) throw missing();
    return {
      mount: (element, props, onChange) => {
        // Looked up for each block, so that the plugin can take it away again.
        const callback = plugin.blockViews.get(type);
        if (callback === undefined) return Promise.reject(missing());
        return this.#mount(app, plugin, callback, element, blockProps, props, { onChange });
      },
    };
  }

  /** Starts a plugin for a panel, and gives what fills it. */
  async #panelDrawing(plugin: Added, panel: string): Promise<PanelDrawing> {
    const { app } = await this.#start(plugin);
    const missing = () => new Error(`Its code did not attach a view of the ${panel} panel.`);
    const view = plugin.panelViews.get(panel);
    if (view === undefined) throw missing();
    if (typeof view !== "number") return { view };
    return {
      mount: (element, props) => {
        const callback = plugin.panelViews.get(panel);
        if (typeof callback !== "number") return Promise.reject(missing());
        return this.#mount(app, plugin, callback, element, panelProps, props);
      },
    };
  }

  /** Starts a plugin for a view of a pane, and gives what fills it. */
  async #paneDrawing(plugin: Added, id: string): Promise<PaneViewDrawing> {
    const { app } = await this.#start(plugin);
    const missing = () => new Error(`Its code did not attach the ${id} view.`);
    const view = plugin.paneViews.get(id);
    if (view === undefined) throw missing();
    if (typeof view !== "number") return { view };
    return {
      mount: (element, props) => {
        const callback = plugin.paneViews.get(id);
        if (typeof callback !== "number") return Promise.reject(missing());
        return this.#mount(app, plugin, callback, element, paneProps, props);
      },
    };
  }

  /** Starts a plugin for a database's view of its layout, and gives what shows it. */
  async #layoutDrawing(plugin: Added, id: string): Promise<LayoutDrawing> {
    const { app } = await this.#start(plugin);
    const missing = () => new Error(`Its code did not attach the ${id} layout.`);
    const view = plugin.layoutViews.get(id);
    if (view === undefined) throw missing();
    if (typeof view !== "number") return { view };
    return {
      mount: (element, props, actions) => {
        const callback = plugin.layoutViews.get(id);
        if (typeof callback !== "number") return Promise.reject(missing());
        return this.#mount(app, plugin, callback, element, layoutProps, props, {
          layout: actions,
        });
      },
    };
  }

  /** Starts a plugin for a value of a property type of its own, and gives what shows it. */
  async #propertyDrawing(plugin: Added, id: string): Promise<PropertyTypeDrawing> {
    const { app } = await this.#start(plugin);
    const missing = () => new Error(`Its code did not attach a view of the ${id} type.`);
    if (!plugin.propertyViews.has(id)) throw missing();
    return {
      mount: (element, props, onChange) => {
        const callback = plugin.propertyViews.get(id);
        if (callback === undefined) return Promise.reject(missing());
        return this.#mount(app, plugin, callback, element, propertyProps, props, {
          setValue: onChange,
        });
      },
    };
  }

  /**
   * Mounts a plugin's view in `element`, through a slot named for it, and
   * gives what updates and unmounts it.
   */
  async #mount<P>(
    app: Endpoint,
    plugin: Added,
    callback: number,
    element: HTMLElement,
    toJson: (props: P) => Json,
    props: P,
    told: Pick<Slot, "onChange" | "layout" | "setValue"> = {},
  ): Promise<{ update(props: P): Promise<void>; unmount(): void }> {
    const id = plugin.manifest.id;
    const slot = `${id}:${String(++this.#nextSlot)}`;
    const at: Slot = { plugin: id, element, ...told };
    this.#slots.set(slot, at);
    const { source } = plugin;
    try {
      if (source.kind === "frame") {
        // What its worker draws, the page shows cleaned.
        const { renderView } = await import("./render.ts");
        at.renderer = renderView(element, {
          network: source.network,
          send: (event) => {
            app.call("views.event", slot, event).catch(() => undefined);
          },
          onRefused: (message) => this.#options.onError?.(id, message),
        });
      }
      await app.call("callback", callback, "mount", slot, toJson(props));
    } catch (error) {
      this.#slots.delete(slot);
      at.renderer?.dispose();
      throw error;
    }
    return {
      update: async (next) => {
        if (!this.#slots.has(slot)) return;
        await app.call("callback", callback, "update", slot, toJson(next));
      },
      unmount: () => {
        if (!this.#slots.delete(slot)) return;
        at.renderer?.dispose();
        // A plugin already stopped has nothing to unmount.
        app.call("callback", callback, "unmount", slot).catch(() => undefined);
      },
    };
  }

  #start(plugin: Added): Promise<Running> {
    plugin.running ??= this.#connect(plugin).catch((error: unknown) => {
      // The next time it is needed, it is tried again.
      plugin.running = undefined;
      throw error;
    });
    return plugin.running;
  }

  #connect(plugin: Added): Promise<Running> {
    const { source } = plugin;
    return source.kind === "frame"
      ? this.#connectFrame(plugin, source)
      : this.#connectBuiltin(plugin, source);
  }

  /** Runs a built-in plugin's module in the page, with the host. */
  async #connectBuiltin(
    plugin: Added,
    source: Extract<Source, { kind: "builtin" }>,
  ): Promise<Running> {
    const [appSide, pluginSide] = (this.#options.connect ?? pagePair)();
    const { app, isReady, host, release } = this.#answer(plugin, appSide);
    const { id } = plugin.manifest;
    try {
      const { default: builtin } = await source.load();
      // Besides what crosses as messages, a built-in plugin gets the host.
      const withHost: Plugin = { activate: (context) => builtin.activate({ ...context, host }) };
      // A built-in plugin's end runs here, in the page, and its views mount
      // in the elements the app makes for them.
      const surface = {
        element: (slot: string) => {
          const at = this.#slots.get(slot);
          return at?.plugin === id ? at.element : undefined;
        },
      };
      const [end] = await Promise.all([startPlugin(withHost, pluginSide, surface), isReady]);
      return {
        app,
        stop() {
          release();
          app.close();
          end.close();
        },
      };
    } catch (error) {
      release();
      app.close();
      throw error;
    }
  }

  /**
   * Runs a plugin from a folder in a sandboxed frame of its own: it is
   * running once it says it is ready; what goes wrong in the frame before
   * then, or its taking too long, stops it.
   */
  async #connectFrame(plugin: Added, source: Extract<Source, { kind: "frame" }>): Promise<Running> {
    const { id } = plugin.manifest;
    let started = false;
    let fail: (error: Error) => void = () => undefined;
    const failed = new Promise<never>((_resolve, reject) => {
      fail = reject;
    });
    // Only what goes wrong before it starts stops it.
    failed.catch(() => undefined);
    // A built-in plugin that runs apart has its code fetched from the app when it starts.
    const code = typeof source.code === "string" ? source.code : await source.code();
    const frame = (this.#options.openFrame ?? openFrame)({
      code,
      network: source.network,
      onFailure: (message) => {
        if (started) this.#options.onError?.(id, message);
        else fail(new Error(message));
      },
    });
    const { app, isReady, release } = this.#answer(plugin, portTransport(frame.port));
    const timer = setTimeout(() => {
      fail(new Error("It did not start in time."));
    }, this.#options.startTime ?? 10_000);
    try {
      await Promise.race([isReady, failed]);
    } catch (error) {
      release();
      app.close();
      frame.close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
    started = true;
    return {
      app,
      stop() {
        release();
        app.close();
        frame.close();
      },
    };
  }

  /**
   * Answers a plugin's calls at the app's end of its connection: what it
   * attaches, what its views change, and what it reads and writes of the
   * vault. Gives that end, what settles once the plugin says it is ready,
   * the host a built-in plugin gets, and what lets go of what it watches.
   */
  #answer(
    plugin: Added,
    transport: Transport,
  ): {
    readonly app: Endpoint;
    readonly isReady: Promise<void>;
    readonly host: AppHost;
    readonly release: () => void;
  } {
    const app = new Endpoint(transport);
    const { id, contributes } = plugin.manifest;
    /** Checks that the manifest declares `value` among `ids`, to attach to it. */
    const declared = (ids: ReadonlySet<string>, what: string, value: unknown): string => {
      if (typeof value !== "string" || !ids.has(value)) {
        throw new Error(`The manifest declares no ${what} ${JSON.stringify(value)}.`);
      }
      return value;
    };
    const commands = new Set(contributes.commands.map((command) => command.id));
    const languages = new Set(contributes.codeBlocks.map((block) => block.language));
    const types = new Set(contributes.blocks.map((block) => block.type));
    const panels = new Set(contributes.panels.map((panel) => panel.id));
    const views = new Set(contributes.views.map((view) => view.id));
    const layouts = new Set(contributes.layouts.map((layout) => layout.id));
    const propertyTypes = new Set(contributes.propertyTypes.map((property) => property.id));
    const previewIds = new Set(contributes.linkPreviews.map((preview) => preview.id));
    // Those of their own, with no extensions, which a plugin may open.
    const ownViews = new Set(
      contributes.views.filter((view) => view.extensions.length === 0).map((view) => view.id),
    );
    let ready: () => void = () => undefined;
    const isReady = new Promise<void>((resolve) => {
      ready = resolve;
    });
    /** Handles `<kind>.register` and `<kind>.unregister` for what the manifest declares. */
    const attachable = (
      kind: string,
      ids: ReadonlySet<string>,
      what: string,
      attached: Map<string, number | PanelHostView | PaneViewHost | LayoutHost>,
    ) => {
      app.handle(`${kind}.register`, (value, callback) => {
        const at = declared(ids, what, value);
        if (typeof callback !== "number") throw new Error(`A ${what} needs a callback.`);
        attached.set(at, callback);
        return null;
      });
      app.handle(`${kind}.unregister`, (value) => {
        if (typeof value === "string") attached.delete(value);
        return null;
      });
    };
    app.handle("hello", () => ({
      id,
      api: apiVersion,
      language: this.#options.language,
      direction: this.#options.direction,
      settings: settingValues(contributes.settings, this.#stored.get(id)),
    }));
    attachable("commands", commands, "command", plugin.attached);
    attachable("codeBlocks", languages, "code block", plugin.drawers);
    attachable("blocks", types, "block", plugin.blockViews);
    attachable("panels", panels, "panel", plugin.panelViews);
    attachable("views", views, "view", plugin.paneViews);
    attachable("layouts", layouts, "layout", plugin.layoutViews);
    attachable("propertyTypes", propertyTypes, "property type", plugin.propertyViews);
    attachable("linkPreviews", previewIds, "link preview", plugin.previewers);
    app.handle("propertyTypes.set", (slot, value) => {
      const at = typeof slot === "string" ? this.#slots.get(slot) : undefined;
      // A plugin sets only the values its own views show.
      if (at?.plugin !== id || at.setValue === undefined) {
        throw new Error("The plugin shows no such value.");
      }
      at.setValue(value ?? null);
      return null;
    });
    /** The database a slot's layout shows, for this plugin only. */
    const laidOut = (slot: unknown): LayoutActions => {
      const at = typeof slot === "string" ? this.#slots.get(slot) : undefined;
      if (at?.plugin !== id || at.layout === undefined) {
        throw new Error("The plugin shows no such layout.");
      }
      return at.layout;
    };
    app.handle("layouts.open", (slot, row) => {
      if (typeof row !== "string") throw new Error("A row is its note's ID.");
      laidOut(slot).openRow(row);
      return null;
    });
    app.handle("layouts.set", (slot, row, key, value) => {
      if (typeof row !== "string" || typeof key !== "string") {
        throw new Error("A row's value needs its row and its key.");
      }
      laidOut(slot).setValue(row, key, value ?? null);
      return null;
    });
    app.handle("layouts.options", (slot, options) => {
      if (!isJsonObject(options)) throw new Error("A layout's options are a JSON object.");
      laidOut(slot).setOptions(options);
      return null;
    });
    app.handle("views.draw", (slot, changes) => {
      const at = typeof slot === "string" ? this.#slots.get(slot) : undefined;
      // A plugin draws only in its own views, and only one from a folder draws this way.
      if (at?.plugin !== id || at.renderer === undefined) {
        throw new Error("The plugin shows no such view.");
      }
      at.renderer.apply(changes);
      return null;
    });
    app.handle("views.open", (view) => {
      const at = declared(ownViews, "view of its own", view);
      this.#options.onOpenView?.(`${id}:${at}`);
      return null;
    });
    app.handle("blocks.change", (slot, attrs) => {
      const at = typeof slot === "string" ? this.#slots.get(slot) : undefined;
      // A plugin changes only the blocks its own views show.
      if (at?.plugin !== id || at.onChange === undefined) {
        throw new Error("The plugin shows no such block.");
      }
      if (!isJsonObject(attrs)) throw new Error("A block holds a JSON object.");
      at.onChange(attrs);
      return null;
    });
    /** The vault, for a plugin whose manifest asks for `permission`. */
    const reach = (permission: Permission): VaultAccess => {
      if (!plugin.manifest.permissions.includes(permission)) {
        throw new Error(`The plugin did not ask for ${permission}.`);
      }
      const vault = this.#options.vault?.();
      if (vault === undefined) throw new Error("No vault is open for the plugin.");
      return vault;
    };
    app.handle("vault.notes", () =>
      reach("vault:read")
        .notes()
        .map((note) => ({ id: note.id, path: note.path, title: note.title })),
    );
    app.handle("vault.read", (path) => reach("vault:read").read(pluginPath(path, true)));
    app.handle("vault.files", () => [...reach("vault:read").files()]);
    app.handle("vault.readFile", async (path) =>
      toBase64(await reach("vault:read").readFile(pluginPath(path, false))),
    );
    app.handle("vault.write", async (path, text) => {
      const vault = reach("vault:write");
      if (typeof text !== "string") throw new Error("A note's text is text.");
      await vault.write(pluginPath(path, true), text);
      return null;
    });
    app.handle("vault.writeFile", async (path, data) => {
      const vault = reach("vault:write");
      return vault.writeFile(pluginPath(path, false), fromBase64(data));
    });
    app.handle("vault.remove", async (path) => {
      await reach("vault:write").remove(pluginPath(path, true), id);
      return null;
    });
    app.handle("vault.importDatabase", async (value): Promise<Json> => {
      reach("vault:write");
      const database = readDatabaseImport(value);
      const run = this.#options.onImportDatabase;
      if (run === undefined) throw new Error("This app imports no databases for plugins.");
      const name = localize(plugin.manifest.name, this.#options.language);
      const done = await run(database, { id, name });
      return done === undefined
        ? null
        : { path: done.path, made: done.made, changed: done.changed };
    });
    let unwatch: (() => void) | undefined;
    app.handle("vault.watch", () => {
      const vault = reach("vault:read");
      unwatch ??= vault.subscribe((paths) => {
        app.call("vault.changed", [...paths]).catch(() => undefined);
      });
      return null;
    });
    app.handle("vault.unwatch", () => {
      unwatch?.();
      unwatch = undefined;
      return null;
    });
    /** The services the plugin may reach through connections: Nether's own plugins, as they ask. */
    const services = (): ReadonlySet<Service> => {
      const asked = connectionServices(plugin.manifest);
      if (asked.length === 0) throw new Error("The plugin did not ask for any connection.");
      if (!isOwn(plugin.source)) {
        throw new Error(refusedConnections(plugin.manifest) ?? "The plugin may use no connection.");
      }
      return new Set(asked);
    };
    const connections = (): HostConnections => {
      const reached = this.#options.connections;
      if (reached === undefined) throw new Error("This app keeps no connections.");
      return reached;
    };
    /** The connections to the services the plugin asked for, as it sees them. */
    const listed = async (): Promise<Connection[]> => {
      const allowed = services();
      return (await connections().list()).filter((each) => allowed.has(each.service));
    };
    const listJson = async (): Promise<Json> =>
      (await listed()).map((each) => ({
        id: each.id,
        service: each.service,
        name: each.name,
        address: each.address,
        where: each.where,
        ...(each.account === undefined ? {} : { account: each.account }),
        ...(each.web === undefined ? {} : { web: each.web }),
      }));
    app.handle("connections.list", listJson);
    app.handle("connections.add", (service) => {
      if (!isService(service) || !services().has(service)) {
        throw new Error(`The plugin did not ask for connections to ${JSON.stringify(service)}.`);
      }
      connections().add(service);
      return null;
    });
    let unwatchConnections: (() => void) | undefined;
    app.handle("connections.watch", () => {
      services();
      unwatchConnections ??= connections().subscribe(() => {
        listJson()
          .then((list) => app.call("connections.changed", list))
          .catch(() => undefined);
      });
      return null;
    });
    app.handle("connections.unwatch", () => {
      unwatchConnections?.();
      unwatchConnections = undefined;
      return null;
    });
    app.handle("connections.allow", async (connection, origin) => {
      if (typeof connection !== "string" || typeof origin !== "string") {
        throw new Error("A connection is allowed an origin by their texts.");
      }
      if (!(await listed()).some((each) => each.id === connection)) {
        throw new Error("The plugin has no such connection.");
      }
      return connections().allow(connection, origin);
    });
    // What the plugin asked for is stopped with it.
    const requests = new AbortController();
    app.handle("http.fetch", async (value): Promise<Json> => {
      const request = readPluginRequest(value);
      if (!(await listed()).some((each) => each.id === request.connection)) {
        throw new Error("The plugin has no such connection.");
      }
      const answer: Answer = await connections().fetch(request, requests.signal);
      return { ...answer, headers: { ...answer.headers } };
    });
    /** What the plugin keeps on this device for the vault. */
    const store = (): PluginStoreAccess => {
      const settings = this.#options.settings;
      if (settings === undefined) throw new Error("This app keeps nothing for plugins.");
      plugin.store ??= new PluginStoreAccess(settings, id);
      return plugin.store;
    };
    const storeKey = (key: unknown): string => {
      if (typeof key !== "string" || key === "") throw new Error("A key is text.");
      return key;
    };
    app.handle("store.get", async (key): Promise<Json> => {
      const value = await store().get(storeKey(key));
      return value === undefined ? {} : { value };
    });
    app.handle("store.set", async (key, value) => {
      await store().set(storeKey(key), value ?? null);
      return null;
    });
    app.handle("store.delete", async (key) => {
      await store().delete(storeKey(key));
      return null;
    });
    app.handle("store.keys", async () => [...(await store().keys())]);
    app.handle("ready", () => {
      ready();
      return null;
    });
    const host: AppHost = {
      codeBlocks: {
        view: (language, view) => {
          plugin.views.set(declared(languages, "code block", language), view);
        },
      },
      panels: {
        view: (panel, view) => {
          plugin.panelViews.set(declared(panels, "panel", panel), view);
        },
      },
      views: {
        view: (pane, view) => {
          plugin.paneViews.set(declared(views, "view", pane), view);
        },
      },
      layouts: {
        view: (layout, view) => {
          plugin.layoutViews.set(declared(layouts, "layout", layout), view);
        },
      },
      properties: {
        watch: (watcher) => {
          plugin.watcher = watcher;
        },
      },
    };
    const release = () => {
      unwatch?.();
      unwatch = undefined;
      unwatchConnections?.();
      unwatchConnections = undefined;
      requests.abort();
    };
    return { app, isReady, host, release };
  }
}
