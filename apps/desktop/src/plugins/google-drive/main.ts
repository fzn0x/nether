// The Google Drive plugin (ADR 0090): a link to a Google Doc, a Sheet or a
// Drive file, alone on its line, previews as its name, its kind, its owner
// and when it changed, from `files.get`; and **Copy into the note** puts a
// Doc there as Markdown, a Sheet's first sheet as a table, or any other
// file of up to 20 MB into the vault's attachments folder, embedded, each
// under the link, which stays above it. It is one of Nether's integrations:
// a built-in plugin that runs apart, in the sandbox, written only against
// the public SDK, reaching Drive only through the app's connections.
import { definePlugin } from "@nether/plugin-api";
import { docMarkdown, fetchFile, fileBytes, readLink, sheetCsv } from "./drive.ts";
import { cardOf, copies, csvTable, fileName, placeUnder } from "./view.ts";

/** The folder, from the vault's, the app puts pasted files in, which a copied file goes in too. */
export const attachmentsFolder = "attachments";

export default definePlugin({
  async activate(context) {
    const reach = context;

    const fileOf = async (url: string) => {
      const id = readLink(url);
      return id === undefined ? undefined : fetchFile(reach, id);
    };

    await context.linkPreviews.register("files", {
      async preview(url) {
        const found = await fileOf(url);
        return found === undefined ? undefined : cardOf(found.file, context.language);
      },
      async act(action, url, note) {
        if (action !== "copy" || note === undefined) return;
        const found = await fileOf(url);
        if (found === undefined) return;
        const { file, connection } = found;
        const kind = copies(file);
        let copied: string;
        if (kind === "doc") {
          copied = await docMarkdown(reach, connection, file);
        } else if (kind === "sheet") {
          copied = csvTable(await sheetCsv(reach, connection, file));
        } else if (kind === "file") {
          const bytes = await fileBytes(reach, connection, file);
          const path = await context.vault.writeFile(
            `${attachmentsFolder}/${fileName(file.name)}`,
            bytes,
          );
          copied = `![[${path}]]`;
        } else {
          return;
        }
        const text = await context.vault.read(note.path);
        await context.vault.write(note.path, placeUnder(text, url, copied));
      },
    });
  },
});
