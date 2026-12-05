import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  viewportCoordsToSceneCoords,
} from "@excalidraw/excalidraw";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

export type Skeleton = NonNullable<
  Parameters<typeof convertToExcalidrawElements>[0]
>[number];

/** scene coordinates of the middle of the screen */
export const viewCenter = (api: ExcalidrawImperativeAPI) => {
  const state = api.getAppState();
  return viewportCoordsToSceneCoords(
    {
      clientX: state.offsetLeft + state.width / 2,
      clientY: state.offsetTop + state.height / 2,
    },
    state,
  );
};

/** adds new elements, selects them and records one undo step */
export const insert = (
  api: ExcalidrawImperativeAPI,
  skeletons: Skeleton[],
  { select = true, scrollTo = false } = {},
) => {
  const added = convertToExcalidrawElements(skeletons);
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...added],
    ...(select && {
      appState: {
        selectedElementIds: Object.fromEntries(
          added
            .filter(
              (element) => !("containerId" in element) || !element.containerId,
            )
            .map((element) => [element.id, true as const]),
        ),
        selectedGroupIds: {},
      },
    }),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  api.setActiveTool({ type: "selection" });
  if (scrollTo) {
    api.setViewport({ target: added, fit: "scale-down", animation: true });
  }
  return added;
};

let counter = 0;
export const uid = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`;
