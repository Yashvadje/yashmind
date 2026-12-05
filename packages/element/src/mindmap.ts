import type { FontFamily } from "@excalidraw/common";

/**
 * Mind maps built from ordinary Excalidraw elements.
 *
 * A topic is a rectangle (with bound text) carrying `customData.mindmap`.
 * The tree (parent, order, side) lives on the topics. Branch lines are derived
 * from it by `syncMindmaps()`: their colour is the child's border colour and
 * their width / dash style is stored on the child, so they survive re-creation.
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

import type { ExcalidrawElement, ExcalidrawTextElement } from "./types";

export type MindmapSide = "left" | "right";

export const MINDMAP_LAYOUTS = [
  "horizontal",
  "down",
  "radial",
  "list",
  "free",
] as const;
export type MindmapLayout = typeof MINDMAP_LAYOUTS[number];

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
  collapsed?: boolean;
  /** how the whole map is arranged; read from the central topic only */
  layout?: MindmapLayout;
  note?: string;
  /** draw a border around this topic and everything below it */
  boundary?: boolean;
  /** how the line leading to this topic is drawn */
  line?: {
    width?: ExcalidrawElement["strokeWidth"];
    style?: ExcalidrawElement["strokeStyle"];
  };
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

type MindmapBoundaryData = { type: "boundary"; nodeId: string };

const getMindmapBoundaryData = (
  element: ExcalidrawElement,
): MindmapBoundaryData | null => {
  const data = element.customData?.mindmap;
  return data?.type === "boundary" ? (data as MindmapBoundaryData) : null;
};

export const getMindmapLayout = (
  elements: Elements,
  element: ExcalidrawElement,
): MindmapLayout =>
  getMindmapNodeData(getMindmapRoot(elements, element))?.layout ?? "horizontal";

export const setMindmapNodeData = (
  elements: Elements,
  nodeId: string,
  patch: Partial<Pick<MindmapNodeData, "layout" | "note" | "boundary">>,
): ExcalidrawElement[] =>
  elements.map((el) =>
    el.id === nodeId && isMindmapNode(el)
      ? newElementWith(el, { customData: withNodeData(el, patch) })
      : el,
  );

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

type TopicStyle = Pick<
  ExcalidrawElement,
  | "strokeColor"
  | "backgroundColor"
  | "fillStyle"
  | "strokeWidth"
  | "strokeStyle"
  | "roughness"
>;

type TopicOptions = {
  fontFamily: FontFamily;
  /** subtopics look like the topic they hang from */
  parent?: ExcalidrawElement | null;
};

const getTopicStyle = (
  data: MindmapNodeData,
  parent: ExcalidrawElement | null | undefined,
): TopicStyle => {
  if (parent && getMindmapNodeData(parent)?.parentId) {
    return {
      strokeColor: parent.strokeColor,
      backgroundColor: parent.backgroundColor,
      fillStyle: parent.fillStyle,
      strokeWidth: parent.strokeWidth,
      strokeStyle: parent.strokeStyle,
      roughness: parent.roughness,
    };
  }
  const colors = getColors(data.color);
  return {
    strokeColor: colors.stroke,
    backgroundColor: colors.fill,
    fillStyle: "solid",
    strokeWidth: 1,
    strokeStyle: "solid",
    // clean, thin borders (no doubled hand-drawn strokes)
    roughness: 0,
  };
};

const getColors = (color: number) =>
  color < 0 ? ROOT_COLORS : MINDMAP_PALETTE[color % MINDMAP_PALETTE.length];

const getFontSize = (data: MindmapNodeData) => (data.parentId ? 20 : 28);

/** an empty topic plus its (empty) bound text */
export const newMindmapTopic = (
  x: number,
  y: number,
  data: MindmapNodeData,
  { fontFamily, parent }: TopicOptions,
) => {
  const textId = randomId();
  const fontSize = getFontSize(data);
  const height = fontSize * 1.25 + PADDING_Y * 2;

  const node = newElement({
    type: "rectangle",
    x,
    y,
    width: MIN_WIDTH,
    height,
    ...getTopicStyle(data, parent),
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
      ...(parentData.line && { line: parentData.line }),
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
// collapsing
// -----------------------------------------------------------------------------

/** topics that sit somewhere below a collapsed topic */
const getCollapsedAway = (
  nodes: Elements,
  index: Map<string, ExcalidrawElement[]>,
) => {
  const hidden = new Set<string>();
  const visit = (id: string) => {
    for (const child of index.get(id) ?? []) {
      if (!hidden.has(child.id)) {
        hidden.add(child.id);
        visit(child.id);
      }
    }
  };
  for (const node of nodes) {
    if (getMindmapNodeData(node)!.collapsed) {
      visit(node.id);
    }
  }
  return hidden;
};

export const isMindmapHidden = (element: ExcalidrawElement) =>
  !!element.customData?.mindmapHidden;

export const setMindmapCollapsed = (
  elements: Elements,
  nodeId: string,
  collapsed: boolean,
): ExcalidrawElement[] =>
  elements.map((el) =>
    el.id === nodeId &&
    isMindmapNode(el) &&
    !!getMindmapNodeData(el)!.collapsed !== collapsed
      ? newElementWith(el, { customData: withNodeData(el, { collapsed }) })
      : el,
  );

/**
 * Hidden elements stay in the drawing (so nothing is lost on save), but are
 * made invisible and untouchable.
 */
const withVisibility = (element: ExcalidrawElement, hidden: boolean) => {
  if (hidden) {
    if (isMindmapHidden(element)) {
      return element.opacity === 0 && element.locked
        ? element
        : newElementWith(element, { opacity: 0, locked: true });
    }
    return newElementWith(element, {
      opacity: 0,
      locked: true,
      customData: {
        ...element.customData,
        mindmapHidden: { opacity: element.opacity },
      },
    });
  }
  if (!isMindmapHidden(element)) {
    return element;
  }
  const { mindmapHidden, ...customData } = element.customData!;
  return newElementWith(element, {
    opacity: mindmapHidden.opacity,
    locked: false,
    customData,
  });
};

// -----------------------------------------------------------------------------
// rearranging
// -----------------------------------------------------------------------------

/** hangs a branch elsewhere; it takes on the colours of its new parent */
const moveBranch = (
  elements: Elements,
  nodeId: string,
  newParentId: string,
  order: number,
  side: MindmapSide,
): ExcalidrawElement[] => {
  const nodes = getNodes(elements);
  const node = nodes.find((el) => el.id === nodeId)!;
  const newParent = nodes.find((el) => el.id === newParentId)!;
  const parentData = getMindmapNodeData(newParent)!;
  const changesParent = getMindmapNodeData(node)!.parentId !== newParentId;
  const branch = new Set([
    nodeId,
    ...getMindmapDescendants(elements, nodeId).map((el) => el.id),
  ]);

  let style: TopicStyle | null = null;
  let { color, line } = getMindmapNodeData(node)!;
  if (changesParent) {
    if (parentData.parentId) {
      color = parentData.color;
      line = parentData.line;
      style = getTopicStyle(parentData, newParent);
    } else if (getMindmapNodeData(node)!.parentId !== newParentId) {
      // promoted to a main branch: gets its own colour
      color = getNewChildData(elements, newParent).color;
      line = undefined;
      style = getTopicStyle({ ...parentData, color }, null);
    }
  }

  return elements.map((el) => {
    if (!branch.has(el.id) || !isMindmapNode(el)) {
      return el.id === newParentId && parentData.collapsed
        ? newElementWith(el, {
            customData: withNodeData(el, { collapsed: false }),
          })
        : el;
    }
    return newElementWith(el, {
      ...style,
      customData: withNodeData(el, {
        side,
        color,
        line,
        ...(el.id === nodeId && { parentId: newParentId, order }),
      }),
    });
  });
};

const getLastOrder = (siblings: Elements) =>
  siblings.length
    ? getMindmapNodeData(siblings[siblings.length - 1])!.order
    : -1;

/** the topic a dragged branch would be attached to if released now */
export const getMindmapDropTarget = (elements: Elements, nodeId: string) => {
  const nodes = getNodes(elements);
  const node = nodes.find((el) => el.id === nodeId);
  if (!node || !getMindmapNodeData(node)!.parentId) {
    return null;
  }
  const branch = new Set([
    node.id,
    ...getMindmapDescendants(elements, node.id).map((el) => el.id),
  ]);
  const centerX = node.x + node.width / 2;
  const centerY = node.y + node.height / 2;
  return (
    nodes.find(
      (el) =>
        !branch.has(el.id) &&
        !isMindmapHidden(el) &&
        centerX >= el.x &&
        centerX <= el.x + el.width &&
        centerY >= el.y &&
        centerY <= el.y + el.height,
    ) ?? null
  );
};

/**
 * Called after a topic has been dragged: dropping it onto another topic moves
 * the branch there, otherwise its new position picks the side and the order.
 */
export const dropMindmapNode = (
  elements: Elements,
  nodeId: string,
): ExcalidrawElement[] => {
  const node = getNodes(elements).find((el) => el.id === nodeId);
  const parent = node && getMindmapParent(elements, node);
  if (!node || !parent) {
    return elements as ExcalidrawElement[];
  }

  const target = getMindmapDropTarget(elements, nodeId);
  const layout = getMindmapLayout(elements, node);
  // in a free-form map topics simply stay where they are put
  if (!target && layout === "free") {
    return elements as ExcalidrawElement[];
  }
  const newParent = target ?? parent;
  const root = getMindmapRoot(elements, newParent);
  const newParentData = getMindmapNodeData(newParent)!;
  const centerX = node.x + node.width / 2;
  const centerY = node.y + node.height / 2;

  const side = newParentData.parentId
    ? newParentData.side
    : centerX < root.x + root.width / 2
    ? "left"
    : "right";

  const siblings = getMindmapChildren(elements, newParent.id).filter(
    (el) => el.id !== node.id,
  );
  const below = siblings.find((el) =>
    layout === "down"
      ? el.x + el.width / 2 > centerX
      : layout === "horizontal"
      ? getMindmapNodeData(el)!.side === side && el.y + el.height / 2 > centerY
      : el.y + el.height / 2 > centerY,
  );
  const order = below
    ? getMindmapNodeData(below)!.order - 0.5
    : getLastOrder(siblings) + 1;

  return moveBranch(elements, node.id, newParent.id, order, side);
};

/**
 * Keyboard rearranging: up / down reorders; towards the parent moves a level
 * up (or switches sides for a main branch); away from it moves the topic under
 * the sibling above.
 */
export const shiftMindmapNode = (
  elements: Elements,
  nodeId: string,
  direction: "up" | "down" | "left" | "right",
): ExcalidrawElement[] => {
  const unchanged = elements as ExcalidrawElement[];
  const node = getNodes(elements).find((el) => el.id === nodeId);
  const parent = node && getMindmapParent(elements, node);
  if (!node || !parent) {
    return unchanged;
  }
  const data = getMindmapNodeData(node)!;
  const parentData = getMindmapNodeData(parent)!;
  const siblings = getMindmapChildren(elements, parent.id).filter(
    (el) => getMindmapNodeData(el)!.side === data.side,
  );
  const position = siblings.findIndex((el) => el.id === nodeId);

  if (direction === "up" || direction === "down") {
    const other = siblings[position + (direction === "up" ? -1 : 1)];
    if (!other) {
      return unchanged;
    }
    const otherOrder = getMindmapNodeData(other)!.order;
    return elements.map((el) =>
      el.id === node.id || el.id === other.id
        ? newElementWith(el, {
            customData: withNodeData(el, {
              order: el.id === node.id ? otherOrder : data.order,
            }),
          })
        : el,
    );
  }

  if (direction !== data.side) {
    const grandparent = getMindmapParent(elements, parent);
    if (grandparent) {
      return moveBranch(
        elements,
        nodeId,
        grandparent.id,
        parentData.order + 0.5,
        parentData.side,
      );
    }
    return moveBranch(elements, nodeId, parent.id, data.order, direction);
  }

  const above = siblings[position - 1];
  if (!above) {
    return unchanged;
  }
  return moveBranch(
    elements,
    nodeId,
    above.id,
    getLastOrder(getMindmapChildren(elements, above.id)) + 1,
    data.side,
  );
};

// -----------------------------------------------------------------------------
// styling a branch
// -----------------------------------------------------------------------------

type BranchStyle = {
  strokeColor?: string;
  backgroundColor?: string;
  width?: ExcalidrawElement["strokeWidth"];
  style?: ExcalidrawElement["strokeStyle"];
};

/**
 * Spreads a style change made by the user down the branch: recolouring a topic
 * or its line recolours everything below it; changing a line's width or dash
 * style applies to the lines below it too.
 */
export const propagateMindmapStyle = (
  prevElements: Elements,
  nextElements: Elements,
): ExcalidrawElement[] => {
  const unchanged = nextElements as ExcalidrawElement[];
  const nodes = getNodes(nextElements);
  if (!nodes.length) {
    return unchanged;
  }
  const prev = arrayToMap(prevElements);
  const changes = new Map<string, BranchStyle>();

  for (const element of nextElements) {
    const before = prev.get(element.id);
    if (!before || before === element || element.isDeleted) {
      continue;
    }
    const edge = getMindmapEdgeData(element);
    if (!edge && !isMindmapNode(element)) {
      continue;
    }
    const change: BranchStyle = {};
    if (before.strokeColor !== element.strokeColor) {
      change.strokeColor = element.strokeColor;
    }
    if (edge) {
      if (before.strokeWidth !== element.strokeWidth) {
        change.width = element.strokeWidth;
      }
      if (before.strokeStyle !== element.strokeStyle) {
        change.style = element.strokeStyle;
      }
    } else if (before.backgroundColor !== element.backgroundColor) {
      change.backgroundColor = element.backgroundColor;
    }
    if (Object.keys(change).length) {
      const id = edge ? edge.childId : element.id;
      changes.set(id, { ...changes.get(id), ...change });
    }
  }
  if (!changes.size) {
    return unchanged;
  }

  const index = getChildrenIndex(nodes);
  const nodesMap = arrayToMap(nodes);
  const applied = new Map<string, BranchStyle>();
  const visit = (node: ExcalidrawElement, inherited: BranchStyle) => {
    if (applied.has(node.id)) {
      return;
    }
    const effective = { ...inherited, ...changes.get(node.id) };
    applied.set(node.id, effective);
    // restyling the central topic must not repaint the whole map
    const passOn = getMindmapNodeData(node)!.parentId ? effective : {};
    for (const child of index.get(node.id) ?? []) {
      visit(child, passOn);
    }
  };
  for (const node of nodes) {
    const { parentId } = getMindmapNodeData(node)!;
    if (!parentId || !nodesMap.has(parentId)) {
      visit(node, {});
    }
  }

  return nextElements.map((el) => {
    const style = applied.get(el.id);
    if (!style || !Object.keys(style).length) {
      return el;
    }
    const { strokeColor, backgroundColor, width, style: dash } = style;
    const line = getMindmapNodeData(el)!.line;
    return newElementWith(el, {
      ...(strokeColor && { strokeColor }),
      ...(backgroundColor && { backgroundColor }),
      ...((width !== undefined || dash) && {
        customData: withNodeData(el, {
          line: {
            ...line,
            ...(width !== undefined && { width }),
            ...(dash && { style: dash }),
          },
        }),
      }),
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

const GAP_DOWN = 56;
const GAP_SIDE = 24;
const LIST_INDENT = 40;
const LIST_GAP = 14;
const RING = 185;

/** top-down: subtopics sit in a row below their topic */
const layoutDown = (
  root: ExcalidrawElement,
  index: Map<string, ExcalidrawElement[]>,
  boxes: Map<string, Box>,
) => {
  const widths = new Map<string, number>();
  const rowWidth = (nodes: ExcalidrawElement[]): number =>
    nodes.reduce((sum, node) => sum + measure(node), 0) +
    GAP_SIDE * Math.max(0, nodes.length - 1);
  const measure = (node: ExcalidrawElement): number => {
    let width = widths.get(node.id);
    if (width === undefined) {
      widths.set(node.id, 0);
      width = Math.max(
        boxes.get(node.id)!.width,
        rowWidth(index.get(node.id) ?? []),
      );
      widths.set(node.id, width);
    }
    return width;
  };
  const visited = new Set([root.id]);
  const place = (parent: ExcalidrawElement) => {
    const parentBox = boxes.get(parent.id)!;
    const children = index.get(parent.id) ?? [];
    let left = parentBox.x + parentBox.width / 2 - rowWidth(children) / 2;
    for (const child of children) {
      if (visited.has(child.id)) {
        continue;
      }
      visited.add(child.id);
      const box = boxes.get(child.id)!;
      box.x = left + (measure(child) - box.width) / 2;
      box.y = parentBox.y + parentBox.height + GAP_DOWN;
      left += measure(child) + GAP_SIDE;
      place(child);
    }
  };
  place(root);
};

/** an indented list, like an outline */
const layoutList = (
  root: ExcalidrawElement,
  index: Map<string, ExcalidrawElement[]>,
  boxes: Map<string, Box>,
) => {
  const rootBox = boxes.get(root.id)!;
  let top = rootBox.y + rootBox.height + LIST_GAP;
  const visited = new Set([root.id]);
  const place = (parent: ExcalidrawElement) => {
    for (const child of index.get(parent.id) ?? []) {
      if (visited.has(child.id)) {
        continue;
      }
      visited.add(child.id);
      const box = boxes.get(child.id)!;
      box.x = boxes.get(parent.id)!.x + LIST_INDENT;
      box.y = top;
      top += box.height + LIST_GAP;
      place(child);
    }
  };
  place(root);
};

/** rings around the central topic, each branch getting its share of them */
const layoutRadial = (
  root: ExcalidrawElement,
  index: Map<string, ExcalidrawElement[]>,
  boxes: Map<string, Box>,
) => {
  const counts = new Map<string, number>();
  const leaves = (node: ExcalidrawElement): number => {
    let count = counts.get(node.id);
    if (count === undefined) {
      counts.set(node.id, 1);
      const children = index.get(node.id) ?? [];
      count = children.length
        ? children.reduce((sum, child) => sum + leaves(child), 0)
        : 1;
      counts.set(node.id, count);
    }
    return count;
  };
  const rootBox = boxes.get(root.id)!;
  const centerX = rootBox.x + rootBox.width / 2;
  const centerY = rootBox.y + rootBox.height / 2;
  // wide enough that neighbouring topics on the ring don't collide
  const ring = Math.max(RING, (leaves(root) * 90) / (2 * Math.PI));
  const visited = new Set([root.id]);
  const place = (
    parent: ExcalidrawElement,
    from: number,
    to: number,
    depth: number,
  ) => {
    let angle = from;
    for (const child of index.get(parent.id) ?? []) {
      if (visited.has(child.id)) {
        continue;
      }
      visited.add(child.id);
      const share = ((to - from) * leaves(child)) / leaves(parent);
      const middle = angle + share / 2;
      const box = boxes.get(child.id)!;
      // stretched sideways, as topics are much wider than they are tall
      box.x = centerX + Math.cos(middle) * ring * depth * 1.3 - box.width / 2;
      box.y = centerY + Math.sin(middle) * ring * depth * 0.8 - box.height / 2;
      place(child, angle, angle + share, depth + 1);
      angle += share;
    }
  };
  place(root, -Math.PI / 2, (3 * Math.PI) / 2, 1);
};

const arrange = (
  root: ExcalidrawElement,
  index: Map<string, ExcalidrawElement[]>,
  boxes: Map<string, Box>,
) => {
  switch (getMindmapNodeData(root)!.layout) {
    case "down":
      return layoutDown(root, index, boxes);
    case "list":
      return layoutList(root, index, boxes);
    case "radial":
      return layoutRadial(root, index, boxes);
    case "free":
      return;
    default:
      return layoutTree(root, index, boxes);
  }
};

const toGeometry = (startX: number, startY: number, points: LocalPoint[]) => {
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  return {
    x: startX,
    y: startY,
    points,
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
};

const getEdgeGeometry = (
  parent: Box,
  child: Box,
  layout: MindmapLayout = "horizontal",
) => {
  const parentX = parent.x + parent.width / 2;
  const parentY = parent.y + parent.height / 2;
  const childX = child.x + child.width / 2;
  const childY = child.y + child.height / 2;
  // "free" maps connect along whichever direction is the longer one
  const vertical =
    layout === "down" ||
    (layout === "free" &&
      Math.abs(childY - parentY) > Math.abs(childX - parentX));

  if (layout === "list") {
    const startX = parent.x + Math.min(20, parent.width / 4);
    const startY = parent.y + parent.height;
    return toGeometry(startX, startY, [
      pointFrom<LocalPoint>(0, 0),
      pointFrom<LocalPoint>(0, childY - startY),
      pointFrom<LocalPoint>(child.x - startX, childY - startY),
    ]);
  }
  if (layout === "radial") {
    // from border to border along the line joining the centres
    const dx = childX - parentX;
    const dy = childY - parentY;
    const exit = (box: Box) =>
      Math.min(
        0.5,
        box.width / 2 / Math.max(1, Math.abs(dx)),
        box.height / 2 / Math.max(1, Math.abs(dy)),
      );
    const from = exit(parent);
    const length = 1 - from - exit(child);
    return toGeometry(parentX + dx * from, parentY + dy * from, [
      pointFrom<LocalPoint>(0, 0),
      pointFrom<LocalPoint>(dx * length, dy * length),
    ]);
  }
  if (vertical) {
    const below = childY >= parentY;
    const startY = below ? parent.y + parent.height : parent.y;
    const dx = childX - parentX;
    const dy = (below ? child.y : child.y + child.height) - startY;
    const points: LocalPoint[] = [];
    for (let i = 0; i <= EDGE_SEGMENTS; i++) {
      const t = i / EDGE_SEGMENTS;
      points.push(
        pointFrom<LocalPoint>(
          dx * (3 * t * t * (1 - t) + t * t * t),
          dy *
            (1.5 * t * (1 - t) * (1 - t) + 1.5 * t * t * (1 - t) + t * t * t),
        ),
      );
    }
    return toGeometry(parentX, startY, points);
  }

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
    (el) =>
      !el.isDeleted && (getMindmapEdgeData(el) || getMindmapBoundaryData(el)),
  );
  if (!nodes.length && !hasEdges) {
    return elements as ExcalidrawElement[];
  }

  const elementsMap = arrayToMap(elements);
  const nodesMap = arrayToMap(nodes);
  const index = getChildrenIndex(nodes);
  const hidden = getCollapsedAway(nodes, index);
  // collapsed topics take up no room for their subtopics
  const visibleIndex = new Map(index);
  for (const node of nodes) {
    if (getMindmapNodeData(node)!.collapsed) {
      visibleIndex.delete(node.id);
    }
  }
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
        arrange(node, visibleIndex, boxes);
      }
    }
    // tuck collapsed subtopics behind the topic that hides them
    const tuck = (id: string, center: { x: number; y: number }) => {
      for (const child of index.get(id) ?? []) {
        const box = boxes.get(child.id)!;
        box.x = center.x - box.width / 2;
        box.y = center.y - box.height / 2;
        tuck(child.id, center);
      }
    };
    for (const node of nodes) {
      if (getMindmapNodeData(node)!.collapsed && !hidden.has(node.id)) {
        const box = boxes.get(node.id)!;
        tuck(node.id, {
          x: box.x + box.width / 2,
          y: box.y + box.height / 2,
        });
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
      getMindmapLayout(nodes, node),
    );
    const style = {
      strokeColor: node.strokeColor,
      strokeWidth: data.line?.width ?? (1 as const),
      strokeStyle: data.line?.style ?? ("solid" as const),
    };
    const edge = edges.get(node.id);

    if (!edge || edge.type !== "line") {
      newEdges.push(
        withVisibility(
          newLinearElement({
            type: "line",
            ...geometry,
            ...style,
            roughness: 0,
            customData: { mindmap: { type: "edge", childId: node.id } },
          }),
          hidden.has(node.id),
        ),
      );
      continue;
    }

    const last = edge.points[edge.points.length - 1];
    const nextLast = geometry.points[geometry.points.length - 1];
    const middle = edge.points[Math.floor(edge.points.length / 2)];
    const nextMiddle = geometry.points[Math.floor(geometry.points.length / 2)];
    if (
      edge.points.length !== geometry.points.length ||
      differs(middle[0], nextMiddle[0]) ||
      differs(middle[1], nextMiddle[1]) ||
      edge.strokeColor !== style.strokeColor ||
      edge.strokeWidth !== style.strokeWidth ||
      edge.strokeStyle !== style.strokeStyle ||
      // lines from earlier versions were locked
      (edge.locked && !isMindmapHidden(edge)) ||
      differs(edge.x, geometry.x) ||
      differs(edge.y, geometry.y) ||
      differs(last[0], nextLast[0]) ||
      differs(last[1], nextLast[1])
    ) {
      updates.set(
        edge.id,
        newElementWith(edge, { ...geometry, ...style, locked: false }),
      );
    }
  }

  // show / hide according to what is collapsed
  for (const element of elements) {
    if (element.isDeleted) {
      continue;
    }
    const edge = getMindmapEdgeData(element);
    const topicId = edge
      ? edge.childId
      : isMindmapNode(element)
      ? element.id
      : element.type === "text" && element.containerId
      ? element.containerId
      : null;
    if (!topicId || (!nodesMap.has(topicId) && !isMindmapHidden(element))) {
      continue;
    }
    const current = updates.get(element.id) ?? element;
    if (current.isDeleted) {
      continue;
    }
    const next = withVisibility(current, hidden.has(topicId));
    if (next !== current) {
      updates.set(element.id, next);
    }
  }

  // borders around branches
  const BORDER = 12;
  const borders = new Map<string, ExcalidrawElement>();
  for (const element of elements) {
    const data = !element.isDeleted && getMindmapBoundaryData(element);
    if (!data) {
      continue;
    }
    const node = nodesMap.get(data.nodeId);
    if (
      node &&
      getMindmapNodeData(node)!.boundary &&
      !hidden.has(node.id) &&
      !borders.has(data.nodeId)
    ) {
      borders.set(data.nodeId, element);
    } else {
      updates.set(element.id, newElementWith(element, { isDeleted: true }));
    }
  }
  const newBorders: ExcalidrawElement[] = [];
  for (const node of nodes) {
    if (!getMindmapNodeData(node)!.boundary || hidden.has(node.id)) {
      continue;
    }
    const members = [node, ...getMindmapDescendants(nodes, node.id)]
      .filter((el) => !hidden.has(el.id))
      .map((el) => boxes.get(el.id)!);
    const x = Math.min(...members.map((box) => box.x)) - BORDER;
    const y = Math.min(...members.map((box) => box.y)) - BORDER;
    const geometry = {
      x,
      y,
      width: Math.max(...members.map((box) => box.x + box.width)) + BORDER - x,
      height:
        Math.max(...members.map((box) => box.y + box.height)) + BORDER - y,
    };
    const border = borders.get(node.id);
    if (!border) {
      newBorders.push(
        newElement({
          type: "rectangle",
          ...geometry,
          strokeColor: node.strokeColor,
          backgroundColor: "transparent",
          strokeWidth: 1,
          strokeStyle: "dashed",
          roughness: 0,
          roundness: { type: ROUNDNESS.ADAPTIVE_RADIUS },
          locked: true,
          customData: { mindmap: { type: "boundary", nodeId: node.id } },
        }),
      );
    } else if (
      border.strokeColor !== node.strokeColor ||
      differs(border.x, geometry.x) ||
      differs(border.y, geometry.y) ||
      differs(border.width, geometry.width) ||
      differs(border.height, geometry.height)
    ) {
      updates.set(
        border.id,
        newElementWith(border, {
          ...geometry,
          strokeColor: node.strokeColor,
        }),
      );
    }
  }

  if (!updates.size && !newEdges.length && !newBorders.length) {
    return elements as ExcalidrawElement[];
  }

  // connectors go underneath the topics
  const next = elements.map((el) => updates.get(el.id) ?? el);
  if (newEdges.length) {
    const firstNode = next.findIndex((el) => isMindmapNode(el));
    next.splice(Math.max(0, firstNode), 0, ...newEdges);
  }
  next.unshift(...newBorders);
  return next;
};
