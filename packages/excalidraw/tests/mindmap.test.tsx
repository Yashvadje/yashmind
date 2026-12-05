import React from "react";

import { KEYS, arrayToMap } from "@excalidraw/common";
import {
  getMindmapChildren,
  getMindmapNodeData,
  syncMindmaps,
} from "@excalidraw/element";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

import { actionCopy, actionDuplicateSelection } from "../actions";
import {
  actionChangeStrokeColor,
  actionChangeStrokeStyle,
} from "../actions/actionProperties";
import { createPasteEvent, serializeAsClipboardJSON } from "../clipboard";
import { Excalidraw } from "../index";

import { API } from "./helpers/api";
import { Keyboard, Pointer } from "./helpers/ui";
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
  h.elements.filter(
    (el) => !el.isDeleted && getMindmapNodeData(el),
  ) as NonDeletedExcalidrawElement[];
const connectors = () =>
  h.elements.filter(
    (el) => !el.isDeleted && el.customData?.mindmap?.type === "edge",
  ) as NonDeletedExcalidrawElement[];
const root = () => topics().find((el) => !getMindmapNodeData(el)!.parentId)!;
const children = (id: string) =>
  getMindmapChildren(h.elements, id) as NonDeletedExcalidrawElement[];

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

  const main = () => children(root().id)[0];
  const sub = () => children(main().id)[0];
  const edgeOf = (id: string) =>
    connectors().find((el) => el.customData!.mindmap.childId === id)!;
  const press = (key: string, modifiers: object = {}) =>
    fireEvent.keyDown(document, { key, ...modifiers });

  it("draws thin, clean borders and unlocked branch lines", () => {
    topics().forEach((el) => {
      expect(el.strokeWidth).toBe(1);
      expect(el.roughness).toBe(0);
    });
    connectors().forEach((el) => {
      expect(el.strokeWidth).toBe(1);
      expect(el.locked).toBe(false);
    });
  });

  it("restyles the whole branch from one of its lines", () => {
    API.setSelectedElements([edgeOf(main().id)]);
    act(() => {
      h.app.actionManager.executeAction(
        actionChangeStrokeStyle,
        "api",
        "dashed",
      );
    });
    expect(edgeOf(main().id).strokeStyle).toBe("dashed");
    expect(edgeOf(sub().id).strokeStyle).toBe("dashed");
    expect(edgeOf(children(root().id)[1].id).strokeStyle).toBe("solid");
  });

  it("recolours subtopics and lines with their topic", () => {
    API.setSelectedElements([main()]);
    act(() => {
      h.app.actionManager.executeAction(actionChangeStrokeColor, "api", {
        color: "#123456",
      });
    });
    expect(sub().strokeColor).toBe("#123456");
    expect(edgeOf(sub().id).strokeColor).toBe("#123456");
    expect(children(root().id)[1].strokeColor).not.toBe("#123456");
  });

  it("starts renaming when you type on a selected topic", async () => {
    API.setSelectedElements([main()]);
    press("Z", { shiftKey: true });
    const editor = await getTextEditor();
    expect(editor.value).toBe("Z");
  });

  it("collapses without losing anything, and expands again", () => {
    const hiddenId = sub().id;
    API.setSelectedElements([main()]);
    press(".", { ctrlKey: true });
    const hidden = h.elements.find((el) => el.id === hiddenId)!;
    expect(hidden.isDeleted).toBe(false);
    expect(hidden.opacity).toBe(0);
    expect(hidden.locked).toBe(true);
    expect(edgeOf(hiddenId).opacity).toBe(0);
    press(".", { ctrlKey: true });
    expect(sub().opacity).toBe(100);
    expect(sub().locked).toBe(false);
    expect(edgeOf(hiddenId).opacity).toBe(100);
  });

  it("moves topics with Ctrl + arrows", () => {
    const topicId = sub().id;
    const parentOf = () =>
      getMindmapNodeData(topics().find((el) => el.id === topicId))!.parentId;
    API.setSelectedElements([sub()]);
    press("ArrowLeft", { ctrlKey: true });
    expect(parentOf()).toBe(root().id);
    const mainId = main().id;
    press("ArrowRight", { ctrlKey: true });
    expect(parentOf()).toBe(mainId);
  });

  it("leaves zoom shortcuts like Shift+1 alone", () => {
    API.setSelectedElements([main()]);
    press("1", { shiftKey: true, code: "Digit1" });
    expect(h.state.editingTextElement).toBe(null);
  });

  it("focus fades everything outside the branch, Escape ends it", () => {
    API.setSelectedElements([main()]);
    press(".", { altKey: true, code: "Period" });
    expect(h.app.mindmapFocusId).toBe(main().id);
    press("Escape");
    expect(h.app.mindmapFocusId).toBe(null);
  });

  const center = (id: string) => {
    const el = topics().find((el) => el.id === id)!;
    const { scrollX, scrollY } = h.state;
    return [el.x + el.width / 2 + scrollX, el.y + el.height / 2 + scrollY];
  };

  it("highlights the drop target while dragging, then moves the branch", () => {
    const dragged = sub().id;
    const target = children(root().id)[1].id;
    API.setSelectedElements([]);
    const mouse = new Pointer("mouse");
    mouse.downAt(...(center(dragged) as [number, number]));
    mouse.moveTo(...(center(target) as [number, number]));
    expect(document.querySelector(".mindmap-drop-target")).not.toBe(null);
    mouse.up();
    expect(document.querySelector(".mindmap-drop-target")).toBe(null);
    const moved = topics().find((el) => el.id === dragged)!;
    expect(getMindmapNodeData(moved)!.parentId).toBe(target);
  });

  it("renames on a second tap with a finger", async () => {
    API.setSelectedElements([]);
    const finger = new Pointer("touch");
    const [x, y] = center(main().id);
    finger.clickAt(x, y);
    expect(h.state.editingTextElement).toBe(null);
    finger.clickAt(x, y);
    await waitFor(() => expect(h.state.editingTextElement).not.toBe(null));
  });
});
