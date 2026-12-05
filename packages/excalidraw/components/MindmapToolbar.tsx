import { sceneCoordsToViewportCoords } from "@excalidraw/common";
import { isMindmapNode } from "@excalidraw/element";

import React from "react";

import { useApp } from "./App";

import "./MindmapToolbar.scss";

import type { UIAppState } from "../types";

/** buttons under the selected mind map topic, for use without a keyboard */
export const MindmapToolbar = ({ appState }: { appState: UIAppState }) => {
  const app = useApp();
  const selected = app.scene.getSelectedElements(app.state);
  const node = selected.length === 1 ? selected[0] : null;

  if (
    !node ||
    !isMindmapNode(node) ||
    appState.viewModeEnabled ||
    appState.editingTextElement ||
    appState.openDialog ||
    app.state.selectedElementsAreBeingDragged
  ) {
    return null;
  }

  const { x, y } = sceneCoordsToViewportCoords(
    { sceneX: node.x + node.width / 2, sceneY: node.y + node.height },
    app.state,
  );
  const actions = [
    { label: "+ Child", run: () => app.addMindmapTopic(node.id, "child") },
    { label: "+ Sibling", run: () => app.addMindmapTopic(node.id, "sibling") },
    { label: "Edit", run: () => app.editMindmapNode(node.id) },
  ];

  return (
    <div
      className="mindmap-toolbar"
      style={{
        left: x - app.state.offsetLeft,
        top: y - app.state.offsetTop + 14,
      }}
    >
      {actions.map(({ label, run }) => (
        <button key={label} type="button" onClick={run}>
          {label}
        </button>
      ))}
    </div>
  );
};
