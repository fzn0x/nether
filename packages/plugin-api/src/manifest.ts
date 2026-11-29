// A plugin's manifest.json: who it is, the API versions it works with, and
// what it adds, which the app shows before the plugin's code runs
// (ADR 0055). Fields mean what Obsidian's do where they share a name.
import { type JsonObject, isJsonObject } from "./json.ts";
import { isRange, isVersion } from "./version.ts";

/** A name or text, alone or by language tag, as `{ "en": "Copy", "fr": "Copier" }`. */
export type Localized = string | Readonly<Record<string, string>>;

/** The app's menus a command may sit in. */
export const menuNames = ["file", "note", "view", "sync", "settings", "plugins"] as const;
export type MenuName = (typeof menuNames)[number];

/** A command a plugin adds, which its code attaches by `id` when it runs. */
export interface CommandContribution {
  /** Unique in the plugin; the app knows it as `plugin-id:id`. */
  readonly id: string;
  readonly name: Localized;
  /** The menu it sits in, as every command does: Plugins unless it says another. */
  readonly menu: MenuName;
  /** Its shortcuts unless the vault chooses others, as `Mod+Shift+K`. */
  readonly keys: readonly string[];
}

/** How the slash menu offers something a plugin adds, to insert a new one. */
export interface SlashEntry {
  readonly name: Localized;
  /** More words the slash menu finds it by, separated by spaces. */
  readonly keywords?: Localized;
}

/**
 * A code block's language a plugin draws, as `mermaid` for a block fenced
 * with ` ```mermaid `. The code stays as it is written; what the plugin
 * draws shows below it in the editor, and takes its place in HTML.
 */
export interface CodeBlockContribution {
  /** Lowercase here; the app matches a fence's language whatever its case. */
  readonly language: string;
  /** With a name, the slash menu inserts a block in the language, holding `text`. */
  readonly slash?: SlashEntry & { readonly text: string };
}

/**
 * A type of block a plugin adds, which a note's file writes as a code
 * block named `plugin-id/type` holding its attributes as JSON. The
 * slash menu inserts one; the plugin's view shows it.
 */
export interface BlockContribution {
  /** A lowercase letter, then letters, digits and hyphens. */
  readonly type: string;
  readonly slash: SlashEntry;
  /** What a new block holds. */
  readonly attrs: JsonObject;
}

/** Where a panel shows: among the sidebar's tabs, or beside the note open. */
export const panelPlaces = ["sidebar", "note"] as const;
export type PanelPlace = (typeof panelPlaces)[number];

/**
 * A panel a plugin adds. The app gives it its place, its name as a tab or
 * a heading, and its landmark; the plugin's view fills it.
 */
export interface PanelContribution {
  /** Unique in the plugin; the app knows it as `plugin-id:id`. */
  readonly id: string;
  readonly name: Localized;
  readonly place: PanelPlace;
  /** Beside a note, whether it starts folded, to show only when opened. */
  readonly folded: boolean;
}

/**
 * A view a plugin adds, which fills a pane: of the files with one of its
 * extensions, opened in a tab as a note is, or of its own, opened by a
 * command.
 */
export interface ViewContribution {
  /** Unique in the plugin; the app knows it as `plugin-id:id`. */
  readonly id: string;
  readonly name: Localized;
  /** The extensions of the files it opens, lowercase and without the dot, as `canvas`; none for a view of its own. */
  readonly extensions: readonly string[];
}

/**
 * A layout of a database's rows a plugin adds, beside the app's table,
 * board, calendar, timeline, gallery and list (ADR 0056). A database's
 * schema names it `plugin-id/id`; the base beside it shows it as a table.
 */
export interface LayoutContribution {
  /** A lowercase letter, then letters, digits and hyphens. */
  readonly id: string;
  readonly name: Localized;
}

/**
 * The app's types a plugin's property type may store as (ADR 0057): what
 * a note's frontmatter holds, which shows without the plugin.
 */
export const storedTypes = ["text", "number", "checkbox", "date", "url", "multiSelect"] as const;
export type StoredType = (typeof storedTypes)[number];

/**
 * A property type a plugin adds, named `plugin-id/id` where the vault
 * writes it, which stores as one of the app's types.
 */
export interface PropertyTypeContribution {
  /** A lowercase letter, then letters, digits and hyphens. */
  readonly id: string;
  readonly name: Localized;
  readonly stores: StoredType;
}

/** The kinds of settings field the app draws for a plugin. */
export const settingTypes = ["text", "number", "toggle", "choice"] as const;
export type SettingType = (typeof settingTypes)[number];

/** One of a choice field's options. */
export interface SettingChoice {
  readonly value: string;
  readonly name: Localized;
}

/**
 * A field of a plugin's settings, which the app draws in the plugin's tab
 * of its settings, themed, translated and accessible like its own.
 */
export interface SettingField {
  /** Unique in the plugin, and the key of its value. */
  readonly id: string;
  readonly name: Localized;
  readonly description?: Localized;
  readonly type: SettingType;
  /** Its value until it is changed: a string, a number, true or false, or a choice's value. */
  readonly default: string | number | boolean;
  /** A choice field's options. */
  readonly choices?: readonly SettingChoice[];
}

/**
 * Links a plugin previews (ADR 0090, API 0.1.3): a web link alone on its
 * line, at one of its hosts, shows as a card of the plain fields it
 * answers, which the app draws.
 */
export interface LinkPreviewContribution {
  readonly id: string;
  /** Hosts, lowercase, as `github.com`; `*.example.org` for every host below one. */
  readonly hosts: readonly string[];
  /** Whether its connections' web hosts count too, as a GitHub Enterprise Server's. */
  readonly connections: boolean;
}

/** What a plugin adds. */
export interface Contributions {
  readonly commands: readonly CommandContribution[];
  readonly codeBlocks: readonly CodeBlockContribution[];
  readonly blocks: readonly BlockContribution[];
  readonly panels: readonly PanelContribution[];
  readonly views: readonly ViewContribution[];
  readonly layouts: readonly LayoutContribution[];
  readonly propertyTypes: readonly PropertyTypeContribution[];
  readonly settings: readonly SettingField[];
  readonly linkPreviews: readonly LinkPreviewContribution[];
}

export interface Manifest {
  /** Lowercase words joined by hyphens, as `word-count`. */
  readonly id: string;
  readonly name: Localized;
  /** The plugin's own version, as `1.0.2`. */
  readonly version: string;
  /** The API versions it works with, as `^0.1`. */
  readonly api: string;
  readonly description?: Localized;
  readonly author?: string;
  readonly authorUrl?: string;
  /** What it may reach beyond what the app shows it, which the user approves (ADR 0058). */
  readonly permissions: readonly Permission[];
  readonly contributes: Contributions;
}

/**
 * The services a plugin may reach through the person's connections, which
 * the app keeps (ADR 0090): calendars from ICS feeds and CalDAV servers,
 * Google's Calendar and Drive, GitHub and Slack.
 */
export const services = [
  "ics",
  "caldav",
  "google-calendar",
  "google-drive",
  "github",
  "slack",
] as const;

export type Service = (typeof services)[number];

/** Whether a value is one of the services connections reach. */
export function isService(value: unknown): value is Service {
  return (services as readonly unknown[]).includes(value);
}

/**
 * What a plugin may reach, as its manifest asks: the network, the vault's
 * notes and files to read and to change (ADR 0058), and the person's
 * connections to a service (ADR 0090), which only Nether's own plugins
 * may use for now.
 */
export const permissions = [
  "network",
  "vault:read",
  "vault:write",
  "connection:ics",
  "connection:caldav",
  "connection:google-calendar",
  "connection:google-drive",
  "connection:github",
  "connection:slack",
] as const;

export type Permission = (typeof permissions)[number];

function isPermission(value: unknown): value is Permission {
  return (permissions as readonly unknown[]).includes(value);
}

/** The service a `connection:<service>` permission names; none for another permission. */
export function serviceOf(permission: Permission): Service | undefined {
  const service = permission.startsWith("connection:")
    ? permission.slice("connection:".length)
    : undefined;
  return isService(service) ? service : undefined;
}

/** The services a manifest's permissions let its plugin use connections to, in the app's order. */
export function connectionServices(manifest: Pick<Manifest, "permissions">): readonly Service[] {
  return manifest.permissions.flatMap((permission) => {
    const service = serviceOf(permission);
    return service === undefined ? [] : [service];
  });
}

/** A manifest, or what is wrong with one. */
export type ManifestResult =
  | { readonly manifest: Manifest; readonly problems?: undefined }
  | { readonly manifest?: undefined; readonly problems: readonly string[] };

const pluginIdPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const commandIdPattern = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const languagePattern = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
/** A fence's language, as `mermaid`, `c++` or `objective-c`. */
const codeLanguagePattern = /^[a-z0-9][a-z0-9_+#.-]*$/;
/** A host a link preview names, lowercase, with `*.` before it for every host below. */
const previewHostPattern = /^(?:\*\.)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
/** The second half of a plugin block's type, as `@nether/core` reads it. */
const blockTypePattern = /^[a-z][a-zA-Z0-9-]*$/;

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isLocalized(value: unknown): value is Localized {
  if (typeof value === "string") return value.trim() !== "";
  if (!isObject(value)) return false;
  const entries = Object.entries(value);
  return (
    entries.length > 0 &&
    entries.every(
      ([language, text]) =>
        languagePattern.test(language) && typeof text === "string" && text.trim() !== "",
    )
  );
}

/** Reads `contributes.<field>`, a list of objects, with `read` for each; nothing is an empty list. */
function readList<T>(
  value: unknown,
  field: string,
  problems: string[],
  read: (item: Readonly<Record<string, unknown>>, where: string) => T | undefined,
): T[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    problems.push(`contributes.${field} is not a list.`);
    return [];
  }
  const contributions: T[] = [];
  for (const [at, item] of (value as unknown[]).entries()) {
    const where = `contributes.${field}[${String(at)}]`;
    if (!isObject(item)) {
      problems.push(`${where} is not an object.`);
      continue;
    }
    const contribution = read(item, where);
    if (contribution !== undefined) contributions.push(contribution);
  }
  return contributions;
}

function readCommands(value: unknown, problems: string[]): CommandContribution[] {
  const seen = new Set<string>();
  return readList(value, "commands", problems, (item, where) => {
    const { id, name, menu, keys } = item;
    if (typeof id !== "string" || !commandIdPattern.test(id)) {
      problems.push(`${where}.id is not letters, digits, hyphens and underscores.`);
      return undefined;
    }
    if (seen.has(id)) problems.push(`${where}.id "${id}" is there twice.`);
    seen.add(id);
    if (!isLocalized(name)) problems.push(`${where}.name is not a name.`);
    if (menu !== undefined && !menuNames.includes(menu as MenuName)) {
      problems.push(`${where}.menu is not one of ${menuNames.join(", ")}.`);
    }
    const keyList: unknown = keys ?? [];
    if (!Array.isArray(keyList) || !keyList.every((key) => typeof key === "string")) {
      problems.push(`${where}.keys is not a list of shortcuts.`);
    }
    return {
      id,
      name: isLocalized(name) ? name : id,
      menu: menuNames.includes(menu as MenuName) ? (menu as MenuName) : "plugins",
      keys: Array.isArray(keyList) ? keyList.filter((key) => typeof key === "string") : [],
    };
  });
}

/** A slash entry's name and keywords, when it has a name. */
function readSlash(
  item: Readonly<Record<string, unknown>>,
  where: string,
  problems: string[],
): SlashEntry | undefined {
  const { name, keywords } = item;
  if (keywords !== undefined && !isLocalized(keywords)) {
    problems.push(`${where}.keywords is not text.`);
  }
  if (name === undefined) return undefined;
  if (!isLocalized(name)) {
    problems.push(`${where}.name is not a name.`);
    return undefined;
  }
  return isLocalized(keywords) ? { name, keywords } : { name };
}

function readLinkPreviews(value: unknown, problems: string[]): LinkPreviewContribution[] {
  const seen = new Set<string>();
  return readList(value, "linkPreviews", problems, (item, where) => {
    const { id, hosts, connections } = item;
    if (typeof id !== "string" || !commandIdPattern.test(id)) {
      problems.push(`${where}.id is not letters, digits, hyphens and underscores.`);
      return undefined;
    }
    if (seen.has(id)) problems.push(`${where}.id "${id}" is there twice.`);
    seen.add(id);
    const listed: unknown = hosts ?? [];
    if (
      !Array.isArray(listed) ||
      !listed.every((host) => typeof host === "string" && previewHostPattern.test(host))
    ) {
      problems.push(`${where}.hosts is not a list of hosts in lowercase, as github.com.`);
      return undefined;
    }
    if (connections !== undefined && typeof connections !== "boolean") {
      problems.push(`${where}.connections is not true or false.`);
    }
    if (listed.length === 0 && connections !== true) {
      problems.push(`${where} names no host, and not its connections' either.`);
    }
    return { id, hosts: listed as string[], connections: connections === true };
  });
}

function readCodeBlocks(value: unknown, problems: string[]): CodeBlockContribution[] {
  const seen = new Set<string>();
  return readList(value, "codeBlocks", problems, (item, where) => {
    const { language, text } = item;
    if (typeof language !== "string" || !codeLanguagePattern.test(language)) {
      problems.push(`${where}.language is not a code block's language in lowercase, as mermaid.`);
      return undefined;
    }
    if (seen.has(language)) problems.push(`${where}.language "${language}" is there twice.`);
    seen.add(language);
    if (text !== undefined && typeof text !== "string") problems.push(`${where}.text is not text.`);
    const slash = readSlash(item, where, problems);
    return slash === undefined
      ? { language }
      : { language, slash: { ...slash, text: typeof text === "string" ? text : "" } };
  });
}

function readBlocks(value: unknown, problems: string[]): BlockContribution[] {
  const seen = new Set<string>();
  return readList(value, "blocks", problems, (item, where) => {
    const { type, attrs } = item;
    if (typeof type !== "string" || !blockTypePattern.test(type)) {
      problems.push(`${where}.type is not a lowercase letter, then letters, digits and hyphens.`);
      return undefined;
    }
    if (seen.has(type)) problems.push(`${where}.type "${type}" is there twice.`);
    seen.add(type);
    if (attrs !== undefined && !isJsonObject(attrs)) {
      problems.push(`${where}.attrs is not a JSON object.`);
    }
    const slash = readSlash(item, where, problems);
    if (slash === undefined) {
      if (item.name === undefined) problems.push(`${where}.name is not a name.`);
      return undefined;
    }
    return { type, slash, attrs: isJsonObject(attrs) ? attrs : {} };
  });
}

function readPanels(value: unknown, problems: string[]): PanelContribution[] {
  const seen = new Set<string>();
  return readList(value, "panels", problems, (item, where) => {
    const { id, name, place, folded } = item;
    if (typeof id !== "string" || !commandIdPattern.test(id)) {
      problems.push(`${where}.id is not letters, digits, hyphens and underscores.`);
      return undefined;
    }
    if (seen.has(id)) problems.push(`${where}.id "${id}" is there twice.`);
    seen.add(id);
    if (!isLocalized(name)) problems.push(`${where}.name is not a name.`);
    if (!panelPlaces.includes(place as PanelPlace)) {
      problems.push(`${where}.place is not one of ${panelPlaces.join(", ")}.`);
    }
    if (folded !== undefined && typeof folded !== "boolean") {
      problems.push(`${where}.folded is not true or false.`);
    }
    return {
      id,
      name: isLocalized(name) ? name : id,
      place: panelPlaces.includes(place as PanelPlace) ? (place as PanelPlace) : "sidebar",
      folded: folded === true,
    };
  });
}

/** A file's extension a view opens: lowercase letters and digits, as `canvas`. */
const extensionPattern = /^[a-z0-9]+$/;

function readViews(value: unknown, problems: string[]): ViewContribution[] {
  const seen = new Set<string>();
  return readList(value, "views", problems, (item, where) => {
    const { id, name, extensions } = item;
    if (typeof id !== "string" || !commandIdPattern.test(id)) {
      problems.push(`${where}.id is not letters, digits, hyphens and underscores.`);
      return undefined;
    }
    if (seen.has(id)) problems.push(`${where}.id "${id}" is there twice.`);
    seen.add(id);
    if (!isLocalized(name)) problems.push(`${where}.name is not a name.`);
    const list: unknown = extensions ?? [];
    if (
      !Array.isArray(list) ||
      !list.every((extension) => typeof extension === "string" && extensionPattern.test(extension))
    ) {
      problems.push(`${where}.extensions is not a list of extensions, as canvas.`);
      return undefined;
    }
    // A note is the app's own.
    if (list.includes("md")) problems.push(`${where}.extensions has md, which notes are.`);
    return { id, name: isLocalized(name) ? name : id, extensions: list as string[] };
  });
}

function readLayouts(value: unknown, problems: string[]): LayoutContribution[] {
  const seen = new Set<string>();
  return readList(value, "layouts", problems, (item, where) => {
    const { id, name } = item;
    if (typeof id !== "string" || !blockTypePattern.test(id)) {
      problems.push(`${where}.id is not a lowercase letter, then letters, digits and hyphens.`);
      return undefined;
    }
    if (seen.has(id)) problems.push(`${where}.id "${id}" is there twice.`);
    seen.add(id);
    if (!isLocalized(name)) problems.push(`${where}.name is not a name.`);
    return { id, name: isLocalized(name) ? name : id };
  });
}

function readPropertyTypes(value: unknown, problems: string[]): PropertyTypeContribution[] {
  const seen = new Set<string>();
  return readList(value, "propertyTypes", problems, (item, where) => {
    const { id, name, stores } = item;
    if (typeof id !== "string" || !blockTypePattern.test(id)) {
      problems.push(`${where}.id is not a lowercase letter, then letters, digits and hyphens.`);
      return undefined;
    }
    if (seen.has(id)) problems.push(`${where}.id "${id}" is there twice.`);
    seen.add(id);
    if (!isLocalized(name)) problems.push(`${where}.name is not a name.`);
    if (!storedTypes.includes(stores as StoredType)) {
      problems.push(`${where}.stores is not one of ${storedTypes.join(", ")}.`);
      return undefined;
    }
    return { id, name: isLocalized(name) ? name : id, stores: stores as StoredType };
  });
}

/** A field's value when it is not set, by its type. */
function defaultOf(
  type: SettingType,
  choices: readonly SettingChoice[],
): string | number | boolean {
  switch (type) {
    case "text":
      return "";
    case "number":
      return 0;
    case "toggle":
      return false;
    case "choice":
      return choices[0]?.value ?? "";
  }
}

/** Whether a value suits a field: of its type, and one of its choices. */
function suits(field: Pick<SettingField, "type" | "choices">, value: unknown): boolean {
  switch (field.type) {
    case "text":
      return typeof value === "string";
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "toggle":
      return typeof value === "boolean";
    case "choice":
      return (field.choices ?? []).some((choice) => choice.value === value);
  }
}

function readChoices(value: unknown, where: string, problems: string[]): SettingChoice[] {
  if (!Array.isArray(value) || value.length === 0) {
    problems.push(`${where}.choices is not a list of choices.`);
    return [];
  }
  const choices: SettingChoice[] = [];
  for (const [at, item] of (value as unknown[]).entries()) {
    const choice = isObject(item) ? item : {};
    if (typeof choice.value !== "string" || !isLocalized(choice.name)) {
      problems.push(`${where}.choices[${String(at)}] is not a value with a name.`);
      continue;
    }
    choices.push({ value: choice.value, name: choice.name });
  }
  return choices;
}

function readSettings(value: unknown, problems: string[]): SettingField[] {
  const seen = new Set<string>();
  return readList(value, "settings", problems, (item, where) => {
    const { id, name, description, type } = item;
    if (typeof id !== "string" || !commandIdPattern.test(id)) {
      problems.push(`${where}.id is not letters, digits, hyphens and underscores.`);
      return undefined;
    }
    if (seen.has(id)) problems.push(`${where}.id "${id}" is there twice.`);
    seen.add(id);
    if (!isLocalized(name)) problems.push(`${where}.name is not a name.`);
    if (description !== undefined && !isLocalized(description)) {
      problems.push(`${where}.description is not text.`);
    }
    if (!settingTypes.includes(type as SettingType)) {
      problems.push(`${where}.type is not one of ${settingTypes.join(", ")}.`);
      return undefined;
    }
    const kind = type as SettingType;
    const choices = kind === "choice" ? readChoices(item.choices, where, problems) : [];
    const field = { type: kind, choices };
    if (item.default !== undefined && !suits(field, item.default)) {
      problems.push(`${where}.default does not suit a ${kind} field.`);
    }
    return {
      id,
      name: isLocalized(name) ? name : id,
      ...(isLocalized(description) ? { description } : {}),
      type: kind,
      default: suits(field, item.default)
        ? (item.default as string | number | boolean)
        : defaultOf(kind, choices),
      ...(kind === "choice" ? { choices } : {}),
    };
  });
}

/**
 * A plugin's settings as its fields read them: each stored value that
 * suits its field, and the field's default for the rest. What is stored
 * for no field is left out.
 */
export function settingValues(
  fields: readonly SettingField[],
  stored: unknown,
): Readonly<Record<string, string | number | boolean>> {
  const values: Record<string, string | number | boolean> = {};
  const from = isObject(stored) ? stored : {};
  for (const field of fields) {
    const value: unknown = from[field.id];
    values[field.id] = suits(field, value) ? (value as string | number | boolean) : field.default;
  }
  return values;
}

/** Reads a manifest as parsed from its JSON, or says everything wrong with it. */
export function readManifest(value: unknown): ManifestResult {
  if (!isObject(value)) return { problems: ["The manifest is not an object."] };
  const problems: string[] = [];
  const { id, name, version, api, description, author, authorUrl, contributes } = value;
  const asked = value.permissions;
  if (typeof id !== "string" || !pluginIdPattern.test(id)) {
    problems.push("id is not lowercase words joined by hyphens.");
  }
  if (!isLocalized(name)) problems.push("name is not a name.");
  if (typeof version !== "string" || !isVersion(version)) {
    problems.push("version is not a version, as 1.0.0.");
  }
  if (typeof api !== "string" || !isRange(api)) {
    problems.push("api is not a range of versions, as ^0.1.");
  }
  if (description !== undefined && !isLocalized(description)) {
    problems.push("description is not text.");
  }
  if (author !== undefined && typeof author !== "string") problems.push("author is not text.");
  if (authorUrl !== undefined && typeof authorUrl !== "string") {
    problems.push("authorUrl is not text.");
  }
  if (
    asked !== undefined &&
    (!Array.isArray(asked) ||
      !asked.every(isPermission) ||
      new Set<unknown>(asked).size !== asked.length)
  ) {
    problems.push(`permissions are not some of ${permissions.join(", ")}, each once.`);
  }
  if (contributes !== undefined && !isObject(contributes)) {
    problems.push("contributes is not an object.");
  }
  const commands = readCommands(isObject(contributes) ? contributes.commands : undefined, problems);
  const codeBlocks = readCodeBlocks(
    isObject(contributes) ? contributes.codeBlocks : undefined,
    problems,
  );
  const blocks = readBlocks(isObject(contributes) ? contributes.blocks : undefined, problems);
  const panels = readPanels(isObject(contributes) ? contributes.panels : undefined, problems);
  const views = readViews(isObject(contributes) ? contributes.views : undefined, problems);
  const layouts = readLayouts(isObject(contributes) ? contributes.layouts : undefined, problems);
  const propertyTypes = readPropertyTypes(
    isObject(contributes) ? contributes.propertyTypes : undefined,
    problems,
  );
  const settings = readSettings(isObject(contributes) ? contributes.settings : undefined, problems);
  const linkPreviews = readLinkPreviews(
    isObject(contributes) ? contributes.linkPreviews : undefined,
    problems,
  );
  // A plugin block's type and a layout's name start with its plugin's ID, which must then start with a letter.
  if (blocks.length > 0 && typeof id === "string" && !/^[a-z]/.test(id)) {
    problems.push("id starts with a digit, which a plugin that adds blocks cannot.");
  }
  if (layouts.length > 0 && typeof id === "string" && !/^[a-z]/.test(id)) {
    problems.push("id starts with a digit, which a plugin that adds layouts cannot.");
  }
  if (propertyTypes.length > 0 && typeof id === "string" && !/^[a-z]/.test(id)) {
    problems.push("id starts with a digit, which a plugin that adds property types cannot.");
  }
  if (problems.length > 0) return { problems };
  return {
    manifest: {
      id: id as string,
      name: name as Localized,
      version: version as string,
      api: api as string,
      ...(description === undefined ? {} : { description: description as Localized }),
      ...(author === undefined ? {} : { author: author as string }),
      ...(authorUrl === undefined ? {} : { authorUrl: authorUrl as string }),
      // In the order the app names them, whatever order the manifest has.
      permissions: permissions.filter((each) => (asked as unknown[] | undefined)?.includes(each)),
      contributes: {
        commands,
        codeBlocks,
        blocks,
        panels,
        views,
        layouts,
        propertyTypes,
        settings,
        linkPreviews,
      },
    },
  };
}

/** Whether a link preview names a host, as `github.com` or `*.example.org` names it. */
export function previewsHost(hosts: readonly string[], host: string): boolean {
  const lower = host.toLowerCase();
  return hosts.some((each) =>
    each.startsWith("*.") ? lower.endsWith(each.slice(1)) : lower === each,
  );
}

/**
 * The text for a language: its own, else its main language's (`pt` for
 * `pt-BR`), else English, else the first there is.
 */
export function localize(text: Localized, language: string): string {
  if (typeof text === "string") return text;
  const lower = new Map(Object.entries(text).map(([tag, value]) => [tag.toLowerCase(), value]));
  const wanted = language.toLowerCase();
  return (
    lower.get(wanted) ??
    lower.get(wanted.split("-")[0] ?? wanted) ??
    lower.get("en") ??
    Object.values(text)[0] ??
    ""
  );
}
