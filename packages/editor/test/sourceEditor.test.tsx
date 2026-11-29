// @vitest-environment jsdom
// Source mode where a note only reads (ADR 0089): CodeMirror shows the text
// and takes no change, as below edit access the server takes none.
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { SourceEditor } from "../src/SourceEditor.tsx";

// React's act, outside a test renderer, asks to be told it runs in one.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

function mount(readOnly: boolean): HTMLElement {
  const container = window.document.createElement("div");
  window.document.body.append(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <SourceEditor
        text="# Plans"
        label="Plans, source"
        readOnly={readOnly}
        onChange={() => undefined}
      />,
    );
  });
  cleanups.push(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });
  return container;
}

describe("the source editor", () => {
  it("takes changes, or only reads where the note only reads", () => {
    const editable = mount(false).querySelector('[aria-label="Plans, source"]');
    expect(editable?.getAttribute("contenteditable")).toBe("true");
    const reading = mount(true).querySelector('[aria-label="Plans, source"]');
    expect(reading?.getAttribute("contenteditable")).toBe("false");
    expect(reading?.textContent).toBe("# Plans");
  });
});
