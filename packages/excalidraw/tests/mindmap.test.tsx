import React from "react";

import { KEYS, arrayToMap } from "@excalidraw/common";
import {
  getMindmapChildren,
  getMindmapNodeData,
  syncMindmaps,
} from "@excalidraw/element";

import { actionCopy, actionDuplicateSelection } from "../actions";
import { createPasteEvent, serializeAsClipboardJSON } from "../clipboard";
import { Excalidraw } from "../index";

import { API } from "./helpers/api";
import { Keyboard } from "./helpers/ui";
import { getTextEditor } from "./queries/dom";
import {
  act,
  fireEvent,
  render,
  unmountComponent,
  waitFor,
} from "./test-utils";

const { h } = window;

const topics = () =>
  h.elements.filter((el) => !el.isDeleted && getMindmapNodeData(el));
const connectors = () =>
  h.elements.filter(
    (el) => !el.isDeleted && el.customData?.mindmap?.type === "edge",
  );
const root = () => topics().find((el) => !getMindmapNodeData(el)!.parentId)!;
const children = (id: string) => getMindmapChildren(h.elements, id);

/** finishes the open text editor with the given key */
const submit = async (value: string, key: string) => {
  const editor = await getTextEditor();
  fireEvent.input(editor, { target: { value } });
  fireEvent.keyDown(editor, { key });
};

describe("mind map", () => {
  beforeEach(async () => {
    unmountComponent();
    localStorage.clear();
    await render(<Excalidraw handleKeyboardGlobally />);

    // central topic + two branches, one with a child
    act(() => h.app.createMindmap());
    await submit("Central", KEYS.TAB);
    await submit("A", KEYS.TAB);
    await submit("A1", KEYS.ENTER);
    API.setSelectedElements([root()]);
    Keyboard.keyPress(KEYS.TAB);
    await submit("B", KEYS.ENTER);
  });

  it("builds a balanced tree with one connector per child", () => {
    expect(topics()).toHaveLength(4);
    expect(connectors()).toHaveLength(3);
    const [a, b] = children(root().id);
    expect(getMindmapNodeData(a)!.side).toBe("right");
    expect(getMindmapNodeData(b)!.side).toBe("left");
    expect(a.x).toBeGreaterThan(root().x + root().width);
    expect(b.x + b.width).toBeLessThan(root().x);
    expect(children(a.id)).toHaveLength(1);
    // already in sync: nothing to change
    const elements = h.elements;
    expect(syncMindmaps(elements)).toBe(elements);
  });

  it("Enter adds a sibling below the selected topic", async () => {
    const [a] = children(root().id);
    API.setSelectedElements([a]);
    Keyboard.keyPress(KEYS.ENTER);
    await submit("C", KEYS.ENTER);
    const right = children(root().id).filter(
      (el) => getMindmapNodeData(el)!.side === "right",
    );
    expect(right).toHaveLength(2);
    expect(right[1].y).toBeGreaterThan(right[0].y);
  });

  it("Delete removes the whole branch and its connectors", () => {
    API.setSelectedElements([children(root().id)[0]]);
    Keyboard.keyPress(KEYS.DELETE);
    expect(topics()).toHaveLength(2);
    expect(connectors()).toHaveLength(1);
    expect(h.state.selectedElementIds).toEqual({ [root().id]: true });
  });

  it("duplicates a branch as an independent sibling", () => {
    API.setSelectedElements([children(root().id)[0]]);
    API.executeAction(actionDuplicateSelection);
    expect(topics()).toHaveLength(6);
    expect(connectors()).toHaveLength(5);
    const main = children(root().id);
    expect(main).toHaveLength(3);
    main
      .filter((el) => getMindmapNodeData(el)!.side === "right")
      .forEach((el) => expect(children(el.id)).toHaveLength(1));
  });

  it("copies the whole branch and pastes it with its own links", async () => {
    const [a] = children(root().id);
    API.setSelectedElements([a]);
    const copied = h.app.scene.getSelectedElements({
      selectedElementIds: { [a.id]: true, [children(a.id)[0].id]: true },
      includeBoundTextElement: true,
    });
    expect(actionCopy.name).toBe("copy");

    document.elementFromPoint = () =>
      document.querySelector("canvas.interactive");
    document.dispatchEvent(
      createPasteEvent({
        types: {
          "text/plain": serializeAsClipboardJSON({
            elements: copied,
            files: null,
          }),
        },
      }),
    );

    await waitFor(() => expect(topics()).toHaveLength(6));
    expect(connectors()).toHaveLength(5);
    const ids = arrayToMap(topics());
    topics().forEach((el) => {
      const { parentId } = getMindmapNodeData(el)!;
      expect(!parentId || ids.has(parentId)).toBe(true);
    });
  });

  it("leaves ordinary shapes alone", () => {
    const rectangle = API.createElement({ type: "rectangle", x: 900 });
    API.setElements([rectangle]);
    API.setSelectedElements([rectangle]);
    Keyboard.keyPress(KEYS.TAB);
    expect(h.elements).toHaveLength(1);
  });
});
