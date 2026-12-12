/**
 * What Claude (through the local MCP server) or a pasted outline can do to the
 * board. Everything goes through the editor, so each call is one undo step.
 */
import {
  getMindmapDescendants,
  getNewChildData,
  MINDMAP_LAYOUTS,
  newElementWith,
  newMindmapTopic,
  syncMindmaps,
} from "@excalidraw/element";
import { CaptureUpdateAction, getCommonBounds } from "@excalidraw/excalidraw";

import { insert, uid } from "../scene";

import type { ExcalidrawElement } from "@excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { Skeleton } from "../scene";

export type Topic = {
  text: string;
  task?: "todo" | "done" | "none";
  icon?: string;
  note?: string;
  children?: Topic[];
};

const TASK = /^(☐|☑) /;
const MARKS = { todo: "☐", done: "☑", none: "" } as const;
// the icons offered on the topic toolbar
const ICON = /^(⭐|❗|❓|💡|✅|❌|🔥|📌|🎯|⚠️) /u;

const split = (value: string) => {
  const task = value.match(TASK)?.[1] ?? "";
  const rest = value.replace(TASK, "");
  const icon = rest.match(ICON)?.[1] ?? "";
  return { task, icon, label: rest.replace(ICON, "") };
};

const join = (task: string, icon: string, label: string) =>
  [task, icon, label].filter(Boolean).join(" ");

const topicText = (topic: Topic) =>
  join(MARKS[topic.task ?? "none"], topic.icon ?? "", topic.text);

const isTopic = (element: ExcalidrawElement) =>
  element.customData?.mindmap?.type === "node";

const textsOf = (elements: readonly ExcalidrawElement[]) => {
  const texts = new Map<string, string>();
  for (const element of elements) {
    if (element.type === "text" && element.containerId && !element.isDeleted) {
      texts.set(element.containerId, element.originalText);
    }
  }
  return texts;
};

const commit = (
  api: ExcalidrawImperativeAPI,
  elements: readonly ExcalidrawElement[],
) =>
  api.updateScene({
    elements: syncMindmaps(elements),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });

/** builds `topics` under `parent`, appending to `elements` */
const grow = (
  api: ExcalidrawImperativeAPI,
  elements: ExcalidrawElement[],
  parent: ExcalidrawElement,
  topics: Topic[],
) => {
  for (const topic of topics) {
    const data = {
      ...getNewChildData(elements, parent),
      ...(topic.note && { note: topic.note }),
    };
    const { node } = append(api, elements, data, topic, parent);
    grow(api, elements, node, topic.children ?? []);
  }
};

const append = (
  api: ExcalidrawImperativeAPI,
  elements: ExcalidrawElement[],
  data: Parameters<typeof newMindmapTopic>[2],
  topic: Topic,
  parent?: ExcalidrawElement,
) => {
  const { node, text } = newMindmapTopic(parent?.x ?? 0, parent?.y ?? 0, data, {
    fontFamily: api.getAppState().currentItemFontFamily,
    parent,
  });
  const value = topicText(topic);
  elements.push(
    node,
    newElementWith(text, { text: value, originalText: value }),
  );
  return { node };
};

export const createMindMap = (
  api: ExcalidrawImperativeAPI,
  {
    title,
    topics = [],
    layout,
  }: { title: string; topics?: Topic[]; layout?: string },
) => {
  const before = api.getSceneElementsIncludingDeleted();
  const visible = api.getSceneElements();
  const added: ExcalidrawElement[] = [];
  const { node: root } = append(
    api,
    added,
    {
      type: "node",
      parentId: null,
      order: 0,
      side: "right",
      color: -1,
      ...(MINDMAP_LAYOUTS.includes(layout as any) && { layout: layout as any }),
    },
    { text: title },
  );
  grow(api, added, root, topics);

  // lay the new map out on its own, then set it down clear of what is there
  let map = syncMindmaps(added);
  if (visible.length) {
    const [, top, right] = getCommonBounds(visible);
    const [minX, minY] = getCommonBounds(map);
    const dx = right + 120 - minX;
    const dy = top - minY;
    map = map.map((element) =>
      newElementWith(element, { x: element.x + dx, y: element.y + dy }),
    );
  }
  commit(api, [...before, ...map]);
  api.setViewport({ target: map, fit: "scale-down", animation: true });
  return `Created the mind map "${title}" with ${
    map.filter(isTopic).length - 1
  } topics.`;
};

/** a topic by id, or by its text (ignoring task boxes and icons) */
const findTopic = (api: ExcalidrawImperativeAPI, wanted: string) => {
  const elements = api.getSceneElements();
  const topics = elements.filter(isTopic);
  const texts = textsOf(elements);
  const label = (element: ExcalidrawElement) =>
    split(texts.get(element.id) ?? "").label.toLowerCase();
  const needle = split(wanted).label.trim().toLowerCase();

  const byId = topics.find((element) => element.id === wanted);
  if (byId) {
    return byId;
  }
  let matches = topics.filter((element) => label(element) === needle);
  if (!matches.length) {
    matches = topics.filter((element) => label(element).includes(needle));
  }
  if (matches.length === 1) {
    return matches[0];
  }
  throw new Error(
    matches.length
      ? `Several topics match "${wanted}". Use an id: ${matches
          .map((element) => `${element.id} (${texts.get(element.id)})`)
          .join(", ")}`
      : `No topic matches "${wanted}". Call get_board to see the topics.`,
  );
};

export const addTopics = (
  api: ExcalidrawImperativeAPI,
  { parent, topics }: { parent: string; topics: Topic[] },
) => {
  const target = findTopic(api, parent);
  const elements = [...api.getSceneElementsIncludingDeleted()];
  grow(api, elements, target, topics);
  commit(api, elements);
  return `Added ${topics.length} topic(s).`;
};

export const updateTopic = (
  api: ExcalidrawImperativeAPI,
  {
    topic,
    ...change
  }: { topic: string } & Partial<
    Pick<Topic, "text" | "task" | "note" | "icon">
  >,
) => {
  const target = findTopic(api, topic);
  commit(
    api,
    api.getSceneElementsIncludingDeleted().map((element) => {
      if (element.id === target.id && change.note !== undefined) {
        return newElementWith(element, {
          customData: {
            ...element.customData,
            mindmap: {
              ...element.customData!.mindmap,
              note: change.note || undefined,
            },
          },
        });
      }
      if (element.type === "text" && element.containerId === target.id) {
        const current = split(element.originalText);
        const value = join(
          change.task ? MARKS[change.task] : current.task,
          change.icon ?? current.icon,
          change.text ?? current.label,
        );
        return newElementWith(element, { text: value, originalText: value });
      }
      return element;
    }),
  );
  return "Updated the topic.";
};

export const removeTopic = (
  api: ExcalidrawImperativeAPI,
  { topic }: { topic: string },
) => {
  const target = findTopic(api, topic);
  const branch = new Set([
    target.id,
    ...getMindmapDescendants(api.getSceneElements(), target.id).map(
      (element) => element.id,
    ),
  ]);
  commit(
    api,
    api
      .getSceneElementsIncludingDeleted()
      .map((element) =>
        branch.has(element.id) ||
        (element.type === "text" && branch.has(element.containerId!))
          ? newElementWith(element, { isDeleted: true })
          : element,
      ),
  );
  return `Removed ${branch.size} topic(s). Ctrl+Z brings them back.`;
};

/** the board as text: mind maps as outlines, then everything else written */
export const getBoard = (api: ExcalidrawImperativeAPI) => {
  const elements = api.getSceneElements();
  const texts = textsOf(elements);
  const topics = elements.filter(isTopic);
  const ids = new Set(topics.map((element) => element.id));
  const data = (element: ExcalidrawElement) => element.customData!.mindmap;
  const lines: string[] = [];
  const visit = (element: ExcalidrawElement, depth: number) => {
    const { note } = data(element);
    lines.push(
      `${"  ".repeat(depth)}- ${texts.get(element.id) || "(empty)"} [id: ${
        element.id
      }]${note ? ` (note: ${note})` : ""}`,
    );
    topics
      .filter((child) => data(child).parentId === element.id)
      .sort((a, b) => data(a).order - data(b).order)
      .forEach((child) => visit(child, depth + 1));
  };
  topics
    .filter((element) => !ids.has(data(element).parentId))
    .forEach((root) => {
      lines.push("Mind map:");
      visit(root, 0);
    });

  const other = elements.flatMap((element) =>
    element.type === "text" && !ids.has(element.containerId!)
      ? [`- ${element.originalText}`]
      : [],
  );
  if (other.length) {
    lines.push("Other text on the board:", ...other);
  }
  return lines.join("\n") || "The board is empty.";
};

const COLORS = ["#ffec99", "#a5d8ff", "#b2f2bb", "#ffc9c9", "#d0bfff"];

/** where to start drawing something new: right of what is already there */
const freeSpot = (api: ExcalidrawImperativeAPI) => {
  const elements = api.getSceneElements();
  if (!elements.length) {
    return { x: 100, y: 100 };
  }
  const [, top, right] = getCommonBounds(elements);
  return { x: right + 120, y: top };
};

/** columns of cards, e.g. a to-do board */
export const addBoard = (
  api: ExcalidrawImperativeAPI,
  { columns }: { columns: { title: string; cards: string[] }[] },
) => {
  const origin = freeSpot(api);
  const items: Skeleton[] = [];
  columns.forEach((column, i) => {
    const x = origin.x + i * 280;
    let y = origin.y;
    const groupIds = [uid("column")];
    const card = (label: string, fontSize: number, color: string) => {
      const height = Math.max(
        60,
        Math.ceil((label.length * fontSize * 0.55) / 210) * fontSize * 1.25 +
          32,
      );
      items.push({
        type: "rectangle",
        x,
        y,
        width: 240,
        height,
        groupIds,
        backgroundColor: color,
        fillStyle: "solid",
        strokeWidth: 1,
        roughness: 0,
        roundness: { type: 3 },
        label: { text: label, fontSize },
      } as Skeleton);
      y += height + 12;
    };
    card(column.title, 22, "#e9ecef");
    column.cards.forEach((label) => card(label, 16, COLORS[i % COLORS.length]));
  });
  insert(api, items, { scrollTo: true });
  return `Added a board with ${columns.length} column(s).`;
};

type Node = {
  id: string;
  label: string;
  shape?: "rectangle" | "ellipse" | "diamond";
};
type Edge = { from: string; to: string; label?: string };

/** a flowchart, laid out in levels */
export const addDiagram = (
  api: ExcalidrawImperativeAPI,
  {
    nodes,
    edges = [],
    direction = "down",
  }: { nodes: Node[]; edges?: Edge[]; direction?: "down" | "right" },
) => {
  const level = new Map(nodes.map((node) => [node.id, 0]));
  for (const edge of edges) {
    if (!level.has(edge.from) || !level.has(edge.to)) {
      throw new Error(`Edge ${edge.from} -> ${edge.to} names an unknown node`);
    }
  }
  // arrows that loop back must not push their target further down
  const back = new Set<Edge>();
  const seen = new Map<string, "open" | "done">();
  const walk = (id: string) => {
    seen.set(id, "open");
    for (const edge of edges.filter((item) => item.from === id)) {
      if (seen.get(edge.to) === "open") {
        back.add(edge);
      } else if (!seen.has(edge.to)) {
        walk(edge.to);
      }
    }
    seen.set(id, "done");
  };
  nodes.forEach((node) => seen.has(node.id) || walk(node.id));
  // longest path over what is left
  for (let pass = 0; pass < nodes.length; pass++) {
    for (const edge of edges) {
      if (!back.has(edge)) {
        level.set(
          edge.to,
          Math.max(level.get(edge.to)!, level.get(edge.from)! + 1),
        );
      }
    }
  }

  const origin = freeSpot(api);
  const down = direction === "down";
  const width = 200;
  const boxes = new Map<
    string,
    { x: number; y: number; width: number; height: number; key: string }
  >();
  const used = new Map<number, number>();
  const widest = Math.max(
    ...[...level.values()].map(
      (value) => [...level.values()].filter((other) => other === value).length,
    ),
  );
  for (const node of nodes) {
    const rank = level.get(node.id)!;
    const index = used.get(rank) ?? 0;
    used.set(rank, index + 1);
    const count = [...level.values()].filter((other) => other === rank).length;
    const offset = index + (widest - count) / 2;
    boxes.set(node.id, {
      x: origin.x + (down ? offset * 260 : rank * 300),
      y: origin.y + (down ? rank * 170 : offset * 140),
      width,
      height: node.shape === "diamond" ? 100 : 70,
      key: uid("node"),
    });
  }

  const items: Skeleton[] = nodes.map((node) => {
    const { key, ...box } = boxes.get(node.id)!;
    return {
      id: key,
      type: node.shape ?? "rectangle",
      ...box,
      strokeWidth: 1,
      roughness: 0,
      label: { text: node.label, fontSize: 18 },
    } as Skeleton;
  });
  for (const edge of edges) {
    const from = boxes.get(edge.from)!;
    const to = boxes.get(edge.to)!;
    const x = from.x + (down ? from.width / 2 : from.width);
    const y = from.y + (down ? from.height : from.height / 2);
    const dx = to.x + (down ? to.width / 2 : 0) - x;
    const dy = to.y + (down ? 0 : to.height / 2) - y;
    items.push({
      type: "arrow",
      x,
      y,
      width: dx,
      height: dy,
      points: [
        [0, 0],
        [dx, dy],
      ],
      start: { id: from.key },
      end: { id: to.key },
      strokeWidth: 1,
      roughness: 0,
      ...(edge.label && { label: { text: edge.label, fontSize: 14 } }),
    } as unknown as Skeleton);
  }
  insert(api, items, { scrollTo: true });
  return `Added a diagram with ${nodes.length} shapes.`;
};

export const COMMANDS: Record<
  string,
  (api: ExcalidrawImperativeAPI, args: any) => string
> = {
  create_mind_map: createMindMap,
  add_topics: addTopics,
  update_topic: updateTopic,
  remove_topic: removeTopic,
  get_board: getBoard,
  add_board: addBoard,
  add_diagram: addDiagram,
};

/** an indented or bulleted list, as pasted from a chat or notes app */
export const parseOutline = (value: string) => {
  const roots: Topic[] = [];
  const stack: { indent: number; topic: Topic }[] = [];
  for (const line of value.replace(/\t/g, "    ").split("\n")) {
    const match = line.match(/^( *)(?:#{1,6} +|[-*•] +|\d+[.)] +)?(.*)$/)!;
    let text = match[2].trim();
    if (!text) {
      continue;
    }
    let task: Topic["task"];
    const box = text.match(/^(\[[ xX]?\]|☐|☑) */);
    if (box) {
      task = /x|☑/i.test(box[1]) ? "done" : "todo";
      text = text.slice(box[0].length);
    }
    const heading = line.match(/^ *(#{1,6}) /)?.[1].length;
    // headings sit above any list item below them
    const indent = heading ? heading - 10 : match[1].length;
    const topic: Topic = { text, ...(task && { task }), children: [] };
    while (stack.length && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    (stack[stack.length - 1]?.topic.children ?? roots).push(topic);
    stack.push({ indent, topic });
  }
  return roots.length === 1
    ? { title: roots[0].text, topics: roots[0].children! }
    : { title: "My list", topics: roots };
};
