import { useEffect, useState } from "react";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

type Row = {
  id: string;
  depth: number;
  label: string;
  note: string;
  hidden: boolean;
};

/** every mind map on the board as an indented, searchable list */
const getRows = (api: ExcalidrawImperativeAPI): Row[] => {
  const elements = api.getSceneElements();
  const labels = new Map<string, string>();
  for (const element of elements) {
    if (element.type === "text" && element.containerId) {
      labels.set(element.containerId, element.originalText);
    }
  }
  const topics = elements.filter(
    (element) => element.customData?.mindmap?.type === "node",
  );
  const ids = new Set(topics.map((topic) => topic.id));
  const data = (topic: typeof topics[number]) => topic.customData!.mindmap;
  const rows: Row[] = [];
  const visit = (parentId: string | null, depth: number) => {
    topics
      .filter((topic) => {
        const parent = data(topic).parentId;
        return parentId ? parent === parentId : !parent || !ids.has(parent);
      })
      .sort((a, b) => data(a).order - data(b).order)
      .forEach((topic) => {
        rows.push({
          id: topic.id,
          depth,
          label: labels.get(topic.id) || "(empty)",
          note: data(topic).note ?? "",
          hidden: !!topic.customData?.mindmapHidden,
        });
        visit(topic.id, depth + 1);
      });
  };
  visit(null, 0);
  return rows;
};

export const Outline = ({ api }: { api: ExcalidrawImperativeAPI }) => {
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState(() => getRows(api));

  useEffect(
    () => api.onChange(() => setRows(getRows(api))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [api],
  );

  const needle = query.trim().toLowerCase();
  const shown = needle
    ? rows.filter((row) =>
        `${row.label} ${row.note}`.toLowerCase().includes(needle),
      )
    : rows;

  return (
    <>
      <input
        type="search"
        placeholder="Search topics and notes"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {!rows.length && <p>No mind map on this board yet.</p>}
      {shown.map((row) => (
        <button
          type="button"
          key={row.id}
          style={{
            paddingLeft: `${0.5 + (needle ? 0 : row.depth)}rem`,
            opacity: row.hidden ? 0.5 : 1,
            whiteSpace: "normal",
            textAlign: "left",
          }}
          title={row.note || undefined}
          onClick={() => {
            const target = api
              .getSceneElements()
              .find((element) => element.id === row.id);
            if (!target || row.hidden) {
              return;
            }
            api.updateScene({
              appState: { selectedElementIds: { [row.id]: true } },
            });
            api.setViewport({ target: [target], fit: "none", animation: true });
          }}
        >
          {row.label}
          {row.note ? " 📝" : ""}
        </button>
      ))}
    </>
  );
};
