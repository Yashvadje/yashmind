/**
 * Mind maps built from ordinary Excalidraw elements.
 *
 * A topic is a rectangle (with bound text) carrying `customData.mindmap`.
 * The tree (parent, order, side) lives on the topics; connectors are locked
 * lines that are entirely derived from the tree by `syncMindmaps()`.
 */
import {
  arrayToMap,
  BOUND_TEXT_PADDING,
  getFontString,
  randomId,
  ROUNDNESS,
} from "@excalidraw/common";
import { pointFrom } from "@excalidraw/math";

import type { LocalPoint } from "@excalidraw/math";

import { newElementWith } from "./mutateElement";
import { newElement, newLinearElement, newTextElement } from "./newElement";
import { measureText } from "./textMeasurements";
import { wrapText } from "./textWrapping";

import type {
  ExcalidrawElement,
  ExcalidrawTextElement,
  FontFamilyValues,
} from "./types";

export type MindmapSide = "left" | "right";

export type MindmapNodeData = {
  type: "node";
  /** null for the central topic */
  parentId: string | null;
  /** position among siblings */
  order: number;
  /** which side of the central topic the branch grows towards */
  side: MindmapSide;
  /** index into MINDMAP_PALETTE; -1 for the central topic */
  color: number;
};

export type MindmapEdgeData = {
  type: "edge";
  childId: string;
};

export const MINDMAP_PALETTE: readonly { stroke: string; fill: string }[] = [
  { stroke: "#e03131", fill: "#ffc9c9" },
  { stroke: "#1971c2", fill: "#a5d8ff" },
  { stroke: "#2f9e44", fill: "#b2f2bb" },
  { stroke: "#f08c00", fill: "#ffec99" },
  { stroke: "#6741d9", fill: "#d0bfff" },
  { stroke: "#0c8599", fill: "#99e9f2" },
  { stroke: "#c2255c", fill: "#fcc2d7" },
];
const ROOT_COLORS = { stroke: "#1e1e1e", fill: "#e9ecef" };

const GAP_X = 64;
const GAP_Y = 18;
const PADDING_X = 18;
const PADDING_Y = 12;
const MIN_WIDTH = 110;
const MAX_TEXT_WIDTH = 320;
const EDGE_SEGMENTS = 16;

type Elements = readonly ExcalidrawElement[];

export const getMindmapNodeData = (
  element: ExcalidrawElement | null | undefined,
): MindmapNodeData | null => {
  const data = element?.customData?.mindmap;
  return data?.type === "node" ? (data as MindmapNodeData) : null;
};

export const isMindmapNode = (element: ExcalidrawElement | null | undefined) =>
  !!getMindmapNodeData(element);

const getMindmapEdgeData = (
  element: ExcalidrawElement,
): MindmapEdgeData | null => {
  const data = element.customData?.mindmap;
  return data?.type === "edge" ? (data as MindmapEdgeData) : null;
};

const withNodeData = (
  element: ExcalidrawElement,
  data: Partial<MindmapNodeData>,
) => ({
  ...element.customData,
  mindmap: { ...getMindmapNodeData(element)!, ...data },
});

const getNodes = (elements: Elements) =>
  elements.filter((el) => !el.isDeleted && isMindmapNode(el));

/** parent id -> children, sorted by sibling order */
const getChildrenIndex = (nodes: Elements) => {
  const index = new Map<string, ExcalidrawElement[]>();
  for (const node of nodes) {
    const { parentId } = getMindmapNodeData(node)!;
    if (parentId) {
      const siblings = index.get(parentId) ?? [];
      siblings.push(node);
      index.set(parentId, siblings);
    }
  }
  for (const siblings of index.values()) {
    siblings.sort(
      (a, b) => getMindmapNodeData(a)!.order - getMindmapNodeData(b)!.order,
    );
  }
  return index;
};

export const getMindmapChildren = (elements: Elements, id: string) =>
  getChildrenIndex(getNodes(elements)).get(id) ?? [];

export const getMindmapDescendants = (elements: Elements, id: string) => {
  const index = getChildrenIndex(getNodes(elements));
  const seen = new Set<string>([id]);
  const result: ExcalidrawElement[] = [];
  const queue = [id];
  while (queue.length) {
    for (const child of index.get(queue.shift()!) ?? []) {
      if (!seen.has(child.id)) {
        seen.add(child.id);
        result.push(child);
        queue.push(child.id);
      }
    }
  }
  return result;
};

export const getMindmapParent = (
  elements: Elements,
  element: ExcalidrawElement,
) => {
  const parentId = getMindmapNodeData(element)?.parentId;
  return (
    elements.find(
      (el) => el.id === parentId && !el.isDeleted && isMindmapNode(el),
    ) ?? null
  );
};

export const getMindmapRoot = (
  elements: Elements,
  element: ExcalidrawElement,
) => {
  const seen = new Set<string>();
  let current = element;
  let parent = getMindmapParent(elements, current);
  while (parent && !seen.has(parent.id)) {
    seen.add(current.id);
    current = parent;
    parent = getMindmapParent(elements, current);
  }
  return current;
};

/** adds every descendant of the selected topics to the selection */
export const expandMindmapSelection = <T extends Record<string, boolean>>(
  elements: Elements,
  selectedElementIds: T,
): T => {
  let next: Record<string, boolean> | null = null;
  for (const element of elements) {
    if (selectedElementIds[element.id] && isMindmapNode(element)) {
      for (const child of getMindmapDescendants(elements, element.id)) {
        if (!selectedElementIds[child.id]) {
          next = next ?? { ...selectedElementIds };
          next[child.id] = true;
        }
      }
    }
  }
  return (next as T | null) ?? selectedElementIds;
};

// -----------------------------------------------------------------------------
// creation
// -----------------------------------------------------------------------------

type TopicOptions = {
  fontFamily: FontFamilyValues;
  roughness: number;
};

const getColors = (color: number) =>
  color < 0 ? ROOT_COLORS : MINDMAP_PALETTE[color % MINDMAP_PALETTE.length];

const getFontSize = (data: MindmapNodeData) => (data.parentId ? 20 : 28);

/** an empty topic plus its (empty) bound text */
export const newMindmapTopic = (
  x: number,
  y: number,
  data: MindmapNodeData,
  { fontFamily, roughness }: TopicOptions,
) => {
  const colors = getColors(data.color);
  const textId = randomId();
  const fontSize = getFontSize(data);
  const height = fontSize * 1.25 + PADDING_Y * 2;

  const node = newElement({
    type: "rectangle",
    x,
    y,
    width: MIN_WIDTH,
    height,
    strokeColor: colors.stroke,
    backgroundColor: colors.fill,
    fillStyle: "solid",
    strokeWidth: data.parentId ? 2 : 4,
    roughness,
    roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
    boundElements: [{ type: "text", id: textId }],
    customData: { mindmap: data },
  });

  const text = {
    ...newTextElement({
      x: x + MIN_WIDTH / 2,
      y: y + height / 2,
      text: "",
      fontSize,
      fontFamily,
      textAlign: "center",
      verticalAlign: "middle",
      containerId: node.id,
      strokeColor: ROOT_COLORS.stroke,
    }),
    id: textId,
  };

  return { node, text };
};

/** where a new child of `parent` goes: its data, relative to the tree */
export const getNewChildData = (
  elements: Elements,
  parent: ExcalidrawElement,
): MindmapNodeData => {
  const parentData = getMindmapNodeData(parent)!;
  const siblings = getMindmapChildren(elements, parent.id);
  const order = siblings.length
    ? getMindmapNodeData(siblings[siblings.length - 1])!.order + 1
    : 0;

  if (parentData.parentId) {
    return {
      type: "node",
      parentId: parent.id,
      order,
      side: parentData.side,
      color: parentData.color,
    };
  }

  // main branches alternate sides and cycle through the palette
  const right = siblings.filter(
    (el) => getMindmapNodeData(el)!.side === "right",
  ).length;
  const used = siblings.map((el) => getMindmapNodeData(el)!.color);
  const usage = MINDMAP_PALETTE.map(
    (_, i) => used.filter((color) => color === i).length,
  );
  return {
    type: "node",
    parentId: parent.id,
    order,
    side: right <= siblings.length - right ? "right" : "left",
    color: usage.indexOf(Math.min(...usage)),
  };
};

export const getNewSiblingData = (
  elements: Elements,
  node: ExcalidrawElement,
): MindmapNodeData => {
  const data = getMindmapNodeData(node)!;
  const parent = getMindmapParent(elements, node)!;
  const next = {
    ...getNewChildData(elements, parent),
    order: data.order + 0.5,
  };
  // stay on the same side, right below the current topic
  next.side = data.side;
  return next;
};

// -----------------------------------------------------------------------------
// drag & drop
// -----------------------------------------------------------------------------

/**
 * Called after a topic has been dragged: dropping it onto another topic moves
 * the branch there, otherwise its new position picks the side and the order.
 */
export const dropMindmapNode = (
  elements: Elements,
  nodeId: string,
): ExcalidrawElement[] => {
  const nodes = getNodes(elements);
  const node = nodes.find((el) => el.id === nodeId);
  const parent = node && getMindmapParent(elements, node);
  if (!node || !parent) {
    return elements as ExcalidrawElement[];
  }

  const branch = new Set([
    node.id,
    ...getMindmapDescendants(elements, node.id).map((el) => el.id),
  ]);
  const centerX = node.x + node.width / 2;
  const centerY = node.y + node.height / 2;

  const target = nodes.find(
    (el) =>
      !branch.has(el.id) &&
      centerX >= el.x &&
      centerX <= el.x + el.width &&
      centerY >= el.y &&
      centerY <= el.y + el.height,
  );
  const newParent = target ?? parent;
  const root = getMindmapRoot(elements, newParent);
  const newParentData = getMindmapNodeData(newParent)!;

  let { side, color } = getMindmapNodeData(node)!;
  if (!newParentData.parentId) {
    side = centerX < root.x + root.width / 2 ? "left" : "right";
    if (target) {
      color = getNewChildData(elements, newParent).color;
    }
  } else {
    side = newParentData.side;
    color = newParentData.color;
  }

  const siblings = getMindmapChildren(elements, newParent.id).filter(
    (el) => el.id !== node.id,
  );
  const below = siblings.find(
    (el) =>
      getMindmapNodeData(el)!.side === side && el.y + el.height / 2 > centerY,
  );
  const order = below
    ? getMindmapNodeData(below)!.order - 0.5
    : (siblings.length
        ? getMindmapNodeData(siblings[siblings.length - 1])!.order
        : -1) + 1;

  return elements.map((el) => {
    if (!branch.has(el.id) || !isMindmapNode(el)) {
      return el;
    }
    return newElementWith(el, {
      customData: withNodeData(
        el,
        el.id === node.id
          ? { parentId: newParent.id, order, side, color }
          : { side, color },
      ),
    });
  });
};

// -----------------------------------------------------------------------------
// layout & sync
// -----------------------------------------------------------------------------

type Box = { x: number; y: number; width: number; height: number };

const getTopicSize = (text: ExcalidrawTextElement) => {
  const font = getFontString(text);
  const wrapped = wrapText(text.originalText, font, MAX_TEXT_WIDTH);
  const metrics = measureText(wrapped, font, text.lineHeight);
  return {
    wrapped,
    textWidth: metrics.width,
    textHeight: metrics.height,
    width: Math.ceil(
      Math.max(
        MIN_WIDTH,
        metrics.width + PADDING_X * 2 + BOUND_TEXT_PADDING * 2,
      ),
    ),
    height: Math.ceil(metrics.height + PADDING_Y * 2),
  };
};

/** two-sided horizontal tree; the central topic stays where it is */
const layoutTree = (
  root: ExcalidrawElement,
  index: Map<string, ExcalidrawElement[]>,
  boxes: Map<string, Box>,
) => {
  const heights = new Map<string, number>();
  const visited = new Set<string>();

  const stackHeight = (nodes: ExcalidrawElement[]) =>
    nodes.reduce((sum, node) => sum + measure(node), 0) +
    GAP_Y * Math.max(0, nodes.length - 1);

  const measure = (node: ExcalidrawElement): number => {
    let height = heights.get(node.id);
    if (height === undefined) {
      height = Math.max(
        boxes.get(node.id)!.height,
        stackHeight(index.get(node.id) ?? []),
      );
      heights.set(node.id, height);
    }
    return height;
  };

  const place = (
    parent: ExcalidrawElement,
    children: ExcalidrawElement[],
    side: MindmapSide,
  ) => {
    const parentBox = boxes.get(parent.id)!;
    let top = parentBox.y + parentBox.height / 2 - stackHeight(children) / 2;
    for (const child of children) {
      if (visited.has(child.id)) {
        continue;
      }
      visited.add(child.id);
      const box = boxes.get(child.id)!;
      box.x =
        side === "right"
          ? parentBox.x + parentBox.width + GAP_X
          : parentBox.x - GAP_X - box.width;
      box.y = top + (measure(child) - box.height) / 2;
      top += measure(child) + GAP_Y;
      place(child, index.get(child.id) ?? [], side);
    }
  };

  const main = index.get(root.id) ?? [];
  for (const side of ["right", "left"] as const) {
    place(
      root,
      main.filter((el) => getMindmapNodeData(el)!.side === side),
      side,
    );
  }
};

const getEdgeGeometry = (parent: Box, child: Box) => {
  const toRight = child.x + child.width / 2 >= parent.x + parent.width / 2;
  const startX = toRight ? parent.x + parent.width : parent.x;
  const startY = parent.y + parent.height / 2;
  const dx = (toRight ? child.x : child.x + child.width) - startX;
  const dy = child.y + child.height / 2 - startY;

  // cubic bezier with horizontal tangents at both ends
  const points: LocalPoint[] = [];
  for (let i = 0; i <= EDGE_SEGMENTS; i++) {
    const t = i / EDGE_SEGMENTS;
    const x =
      dx * (1.5 * t * (1 - t) * (1 - t) + 1.5 * t * t * (1 - t) + t * t * t);
    const y = dy * (3 * t * t * (1 - t) + t * t * t);
    points.push(pointFrom<LocalPoint>(x, y));
  }
  return {
    x: startX,
    y: startY,
    points,
    width: Math.abs(dx),
    height: Math.abs(dy),
  };
};

const differs = (a: number, b: number) => Math.abs(a - b) > 0.5;

/**
 * Brings every mind map in line with its tree: sizes topics to their text,
 * lays them out and creates / updates / removes connectors.
 *
 * Returns the very same array when nothing had to change.
 *
 * `layout: false` only redraws connectors (used while dragging).
 */
export const syncMindmaps = (
  elements: Elements,
  { layout = true }: { layout?: boolean } = {},
): ExcalidrawElement[] => {
  const nodes = getNodes(elements);
  const hasEdges = elements.some(
    (el) => !el.isDeleted && getMindmapEdgeData(el),
  );
  if (!nodes.length && !hasEdges) {
    return elements as ExcalidrawElement[];
  }

  const elementsMap = arrayToMap(elements);
  const nodesMap = arrayToMap(nodes);
  const index = getChildrenIndex(nodes);
  const updates = new Map<string, ExcalidrawElement>();
  const boxes = new Map<string, Box>();
  const texts = new Map<
    string,
    { text: ExcalidrawTextElement; size: ReturnType<typeof getTopicSize> }
  >();

  for (const node of nodes) {
    const box = {
      x: node.x,
      y: node.y,
      width: node.width,
      height: node.height,
    };
    const textId = node.boundElements?.find((el) => el.type === "text")?.id;
    const text = textId ? elementsMap.get(textId) : null;
    if (layout && text && !text.isDeleted && text.type === "text") {
      const size = getTopicSize(text);
      texts.set(node.id, { text, size });
      // grow around the center so the central topic doesn't wander
      box.x += (box.width - size.width) / 2;
      box.y += (box.height - size.height) / 2;
      box.width = size.width;
      box.height = size.height;
    }
    boxes.set(node.id, box);
  }

  if (layout) {
    for (const node of nodes) {
      const { parentId } = getMindmapNodeData(node)!;
      if (!parentId || !nodesMap.has(parentId)) {
        layoutTree(node, index, boxes);
      }
    }
  }

  for (const node of nodes) {
    const box = boxes.get(node.id)!;
    if (
      differs(node.x, box.x) ||
      differs(node.y, box.y) ||
      differs(node.width, box.width) ||
      differs(node.height, box.height)
    ) {
      updates.set(node.id, newElementWith(node, { ...box }));
    }

    const bound = texts.get(node.id);
    if (bound) {
      const { text, size } = bound;
      const x = box.x + (box.width - size.textWidth) / 2;
      const y = box.y + (box.height - size.textHeight) / 2;
      if (
        text.text !== size.wrapped ||
        differs(text.x, x) ||
        differs(text.y, y) ||
        differs(text.width, size.textWidth) ||
        differs(text.height, size.textHeight)
      ) {
        updates.set(
          text.id,
          newElementWith(text, {
            text: size.wrapped,
            x,
            y,
            width: size.textWidth,
            height: size.textHeight,
          }),
        );
      }
    }
  }

  // connectors
  const edges = new Map<string, ExcalidrawElement>();
  for (const element of elements) {
    const data = !element.isDeleted && getMindmapEdgeData(element);
    if (!data) {
      continue;
    }
    const child = nodesMap.get(data.childId);
    const parentId = child && getMindmapNodeData(child)!.parentId;
    if (parentId && nodesMap.has(parentId) && !edges.has(data.childId)) {
      edges.set(data.childId, element);
    } else {
      updates.set(element.id, newElementWith(element, { isDeleted: true }));
    }
  }

  const newEdges: ExcalidrawElement[] = [];
  for (const node of nodes) {
    const data = getMindmapNodeData(node)!;
    if (!data.parentId || !nodesMap.has(data.parentId)) {
      continue;
    }
    const geometry = getEdgeGeometry(
      boxes.get(data.parentId)!,
      boxes.get(node.id)!,
    );
    const strokeColor = getColors(data.color).stroke;
    const edge = edges.get(node.id);

    if (!edge || edge.type !== "line") {
      newEdges.push(
        newLinearElement({
          type: "line",
          ...geometry,
          strokeColor,
          strokeWidth: 2,
          roughness: 0,
          locked: true,
          customData: { mindmap: { type: "edge", childId: node.id } },
        }),
      );
      continue;
    }

    const last = edge.points[edge.points.length - 1];
    const nextLast = geometry.points[geometry.points.length - 1];
    if (
      edge.strokeColor !== strokeColor ||
      differs(edge.x, geometry.x) ||
      differs(edge.y, geometry.y) ||
      differs(last[0], nextLast[0]) ||
      differs(last[1], nextLast[1])
    ) {
      updates.set(edge.id, newElementWith(edge, { ...geometry, strokeColor }));
    }
  }

  if (!updates.size && !newEdges.length) {
    return elements as ExcalidrawElement[];
  }

  // connectors go underneath the topics
  const next = elements.map((el) => updates.get(el.id) ?? el);
  if (newEdges.length) {
    const firstNode = next.findIndex((el) => isMindmapNode(el));
    next.splice(Math.max(0, firstNode), 0, ...newEdges);
  }
  return next;
};
