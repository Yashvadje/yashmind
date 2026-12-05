import { sceneCoordsToViewportCoords } from "@excalidraw/common";
import {
  getMindmapChildren,
  getMindmapDescendants,
  getMindmapDropTarget,
  getMindmapNodeData,
  isMindmapHidden,
  isMindmapNode,
} from "@excalidraw/element";

import React from "react";

import { useApp } from "./App.context";

import "./MindmapToolbar.scss";

import type { UIAppState } from "../types";

/**
 * On-canvas mind map controls: a button bar for the selected topic (for use
 * without a keyboard), badges on collapsed topics, the drop target while
 * dragging, and the way out of focus mode.
 */
export const MindmapToolbar = ({ appState }: { appState: UIAppState }) => {
  const app = useApp();
  const elements = app.scene.getNonDeletedElements();
  const { zoom, offsetLeft, offsetTop } = app.state;
  const toScreen = (sceneX: number, sceneY: number) => {
    const { x, y } = sceneCoordsToViewportCoords({ sceneX, sceneY }, app.state);
    return { left: x - offsetLeft, top: y - offsetTop };
  };

  const selected = app.scene.getSelectedElements(app.state);
  const node =
    selected.length === 1 && isMindmapNode(selected[0]) ? selected[0] : null;
  const dragging = app.state.selectedElementsAreBeingDragged;
  const busy =
    appState.viewModeEnabled ||
    appState.editingTextElement ||
    appState.openDialog;

  const target =
    node && dragging ? getMindmapDropTarget(elements, node.id) : null;
  const hasChildren = !!node && !!getMindmapChildren(elements, node.id).length;
  const collapsed = !!node && !!getMindmapNodeData(node)!.collapsed;
  const focused = !!app.mindmapFocusId;

  const actions = node
    ? [
        { label: "+ Child", run: () => app.addMindmapTopic(node.id, "child") },
        {
          label: "+ Sibling",
          run: () => app.addMindmapTopic(node.id, "sibling"),
        },
        { label: "Edit", run: () => app.editMindmapNode(node.id) },
        ...(hasChildren
          ? [
              {
                label: collapsed ? "Expand" : "Collapse",
                run: () => app.toggleMindmapCollapse(node.id),
              },
            ]
          : []),
        {
          label: focused ? "Show all" : "Focus",
          run: () => app.focusMindmapBranch(focused ? null : node.id),
        },
      ]
    : [];

  return (
    <>
      {target && (
        <div
          className="mindmap-drop-target"
          style={{
            ...toScreen(target.x, target.y),
            width: target.width * zoom.value,
            height: target.height * zoom.value,
          }}
        />
      )}

      {!busy &&
        !dragging &&
        elements
          .filter(
            (el) => getMindmapNodeData(el)?.collapsed && !isMindmapHidden(el),
          )
          .map((el) => {
            const data = getMindmapNodeData(el)!;
            const count = getMindmapDescendants(elements, el.id).length;
            const left = data.parentId && data.side === "left";
            return (
              count > 0 && (
                <button
                  key={el.id}
                  type="button"
                  className="mindmap-badge"
                  title="Expand branch"
                  style={{
                    ...toScreen(
                      left ? el.x : el.x + el.width,
                      el.y + el.height / 2,
                    ),
                    borderColor: el.strokeColor,
                    transform: `translate(${
                      left ? "calc(-100% - 4px)" : "4px"
                    }, -50%)`,
                  }}
                  onClick={() => app.toggleMindmapCollapse(el.id)}
                >
                  +{count}
                </button>
              )
            );
          })}

      {!busy && !dragging && node && (
        <div className="mindmap-toolbar">
          {actions.map(({ label, run }) => (
            <button key={label} type="button" onClick={run}>
              {label}
            </button>
          ))}
        </div>
      )}

      {focused && !node && (
        <div className="mindmap-toolbar">
          <button type="button" onClick={() => app.focusMindmapBranch(null)}>
            Show all
          </button>
        </div>
      )}
    </>
  );
};
