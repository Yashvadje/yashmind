import {
  CaptureUpdateAction,
  getCommonBounds,
  loadFromBlob,
} from "@excalidraw/excalidraw";
import { duplicateElements } from "@excalidraw/element";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

/** shows the whole board, so earlier work never looks as if it vanished */
export const showAll = (api: ExcalidrawImperativeAPI) => {
  const elements = api.getSceneElements();
  if (elements.length) {
    api.setViewport({
      target: elements,
      fit: "scale-down",
      animation: true,
      offsets: { ui: true },
    });
  }
};

/**
 * Adds saved drawings (.excalidraw, or PNG / SVG exports with the drawing
 * embedded) to the current board, side by side, to the right of what is there.
 */
export const importDrawings = async (
  api: ExcalidrawImperativeAPI,
  files: readonly File[],
) => {
  const failed: string[] = [];
  const added: ExcalidrawElement[] = [];

  for (const file of files) {
    let scene;
    try {
      scene = await loadFromBlob(file, null, null);
    } catch {
      failed.push(file.name);
      continue;
    }
    const incoming = scene.elements.filter((element) => !element.isDeleted);
    if (!incoming.length) {
      failed.push(file.name);
      continue;
    }

    const board = [...api.getSceneElements(), ...added];
    const [minX, minY] = getCommonBounds(incoming);
    let dx = 0;
    let dy = 0;
    if (board.length) {
      const [, top, right] = getCommonBounds(board);
      dx = right + 120 - minX;
      dy = top - minY;
    }
    // fresh ids, so importing the same drawing twice gives two copies
    const { duplicatedElements } = duplicateElements({
      type: "everything",
      elements: incoming,
      overrides: ({ origElement }) => ({
        x: origElement.x + dx,
        y: origElement.y + dy,
        index: null,
      }),
    });
    api.addFiles(Object.values(scene.files ?? {}));
    added.push(...duplicatedElements);
  }

  if (added.length) {
    api.updateScene({
      elements: [...api.getSceneElementsIncludingDeleted(), ...added],
      appState: {
        selectedElementIds: Object.fromEntries(
          added
            .filter((element) => !element.locked)
            .map((element) => [element.id, true as const]),
        ),
        selectedGroupIds: {},
      },
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    api.setActiveTool({ type: "selection" });
    showAll(api);
  }

  const done = files.length - failed.length;
  return [
    done ? `Added ${done} drawing${done > 1 ? "s" : ""} to this board.` : "",
    failed.length ? `Could not read: ${failed.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(" ");
};
