import { sceneCoordsToViewportCoords } from "@excalidraw/common";
import {
  getMindmapChildren,
  getMindmapDescendants,
  getBoundTextElement,
  getMindmapDropTarget,
  getMindmapNodeData,
  MINDMAP_LAYOUTS,
  isMindmapHidden,
  isMindmapNode,
} from "@excalidraw/element";

import React, { useState } from "react";

import { useApp } from "./App.context";

import "./MindmapToolbar.scss";

import type { UIAppState } from "../types";

const TASK = /^(☐|☑) /;
const ICONS = ["⭐", "❗", "❓", "💡", "✅", "❌", "🔥", "📌", "🎯", "⚠️"];
const ICON = new RegExp(`^(${ICONS.join("|")}) `);

/** text = optional task box, optional icon, then the topic itself */
const splitTopic = (value: string) => {
  const task = value.match(TASK)?.[1] ?? "";
  const rest = value.replace(TASK, "");
  return {
    task,
    icon: rest.match(ICON)?.[1] ?? "",
    label: rest.replace(ICON, ""),
  };
};

const joinTopic = (task: string, icon: string, label: string) =>
  [task, icon, label].filter(Boolean).join(" ");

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
  const [picker, setPicker] = useState<{ id: string; kind: string } | null>(
    null,
  );
  const [draft, setDraft] = useState("");
  const data = node && getMindmapNodeData(node);
  const open = node && picker?.id === node.id ? picker.kind : null;
  const pair =
    selected.length === 2 && selected.every(isMindmapNode) ? selected : null;
  const elementsMap = app.scene.getNonDeletedElementsMap();
  const textOf = (id: string) => {
    const element = elementsMap.get(id);
    return element
      ? getBoundTextElement(element, elementsMap)?.originalText ?? ""
      : "";
  };

  const actions = node
    ? [
        { label: "+ Child", run: () => app.addMindmapTopic(node.id, "child") },
        {
          label: "+ Sibling",
          run: () => app.addMindmapTopic(node.id, "sibling"),
        },
        { label: "Edit", run: () => app.editMindmapNode(node.id) },
        {
          label: "Task",
          // none → to do → done → none
          run: () =>
            app.rewriteMindmapText(node.id, (value) => {
              const { task, icon, label } = splitTopic(value);
              const next = task === "" ? "☐" : task === "☐" ? "☑" : "";
              return joinTopic(next, icon, label);
            }),
        },
        {
          label: "Icon",
          run: () =>
            setPicker(open === "icon" ? null : { id: node.id, kind: "icon" }),
        },
        {
          label: "Note",
          run: () => {
            setDraft(data!.note ?? "");
            setPicker(open === "note" ? null : { id: node.id, kind: "note" });
          },
        },
        {
          label: data!.boundary ? "No border" : "Border",
          run: () =>
            app.updateMindmapNode(node.id, { boundary: !data!.boundary }),
        },
        {
          label: "Link",
          run: () => app.openMindmapLink(),
        },
        ...(!data!.parentId
          ? [
              {
                label: `Layout: ${data!.layout ?? "horizontal"}`,
                run: () =>
                  app.updateMindmapNode(node.id, {
                    layout:
                      MINDMAP_LAYOUTS[
                        (MINDMAP_LAYOUTS.indexOf(data!.layout ?? "horizontal") +
                          1) %
                          MINDMAP_LAYOUTS.length
                      ],
                  }),
              },
            ]
          : []),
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

      {!busy &&
        !dragging &&
        elements
          .filter((el) => isMindmapNode(el) && !isMindmapHidden(el))
          .map((el) => {
            const tasks = getMindmapDescendants(elements, el.id)
              .map((child) => splitTopic(textOf(child.id)).task)
              .filter(Boolean);
            const note = getMindmapNodeData(el)!.note;
            return (
              <React.Fragment key={el.id}>
                {tasks.length > 0 && (
                  <span
                    className="mindmap-progress"
                    style={toScreen(el.x + el.width / 2, el.y + el.height)}
                  >
                    {tasks.filter((task) => task === "☑").length}/{tasks.length}
                  </span>
                )}
                {note && (
                  <button
                    type="button"
                    className="mindmap-note-mark"
                    title={note}
                    style={toScreen(el.x + el.width, el.y)}
                    onClick={() => {
                      app.selectMindmapNode(el.id);
                      setDraft(note);
                      setPicker({ id: el.id, kind: "note" });
                    }}
                  >
                    📝
                  </button>
                )}
              </React.Fragment>
            );
          })}

      {!busy && !dragging && node && (
        <div className="mindmap-toolbar">
          {actions.map(({ label, run }) => (
            <button key={label} type="button" onClick={run}>
              {label}
            </button>
          ))}
          {open === "icon" && (
            <div className="mindmap-popup">
              {["", ...ICONS].map((icon) => (
                <button
                  key={icon || "none"}
                  type="button"
                  onClick={() => {
                    app.rewriteMindmapText(node.id, (value) => {
                      const { task, label } = splitTopic(value);
                      return joinTopic(task, icon, label);
                    });
                    setPicker(null);
                  }}
                >
                  {icon || "None"}
                </button>
              ))}
            </div>
          )}
          {open === "note" && (
            <div
              className="mindmap-popup"
              onKeyDown={(event) => event.stopPropagation()}
            >
              <textarea
                rows={5}
                value={draft}
                placeholder="Notes for this topic"
                onChange={(event) => setDraft(event.target.value)}
              />
              <button
                type="button"
                onClick={() => {
                  app.updateMindmapNode(node.id, {
                    note: draft.trim() || undefined,
                  });
                  setPicker(null);
                }}
              >
                Save note
              </button>
            </div>
          )}
        </div>
      )}

      {!busy && !dragging && pair && (
        <div className="mindmap-toolbar">
          <button
            type="button"
            onClick={() => app.connectMindmapTopics(pair[0].id, pair[1].id)}
          >
            Connect these topics
          </button>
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
