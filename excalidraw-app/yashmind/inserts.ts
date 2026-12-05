import { FONT_FAMILY } from "@excalidraw/common";

import { insert, uid, viewCenter } from "./scene";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { Skeleton } from "./scene";

const clean = { strokeWidth: 1, roughness: 0 } as const;

const box = (
  x: number,
  y: number,
  width: number,
  height: number,
  extra: Record<string, unknown> = {},
) =>
  ({
    type: "rectangle",
    x,
    y,
    width,
    height,
    ...clean,
    ...extra,
  } as Skeleton);

const text = (
  x: number,
  y: number,
  value: string,
  extra: Record<string, unknown> = {},
) => ({ type: "text", x, y, text: value, ...extra } as Skeleton);

/** a grouped grid of boxes; double-click a cell to type in it */
export const insertTable = (
  api: ExcalidrawImperativeAPI,
  rows: number,
  columns: number,
) => {
  const width = 160;
  const height = 52;
  const center = viewCenter(api);
  const left = center.x - (columns * width) / 2;
  const top = center.y - (rows * height) / 2;
  const groupIds = [uid("table")];
  const cells: Skeleton[] = [];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      cells.push(
        box(left + column * width, top + row * height, width, height, {
          groupIds,
          ...(row === 0 && {
            backgroundColor: "#e9ecef",
            fillStyle: "solid",
          }),
        }),
      );
    }
  }
  insert(api, cells);
};

export const insertCode = (api: ExcalidrawImperativeAPI, code: string) => {
  const lines = code.replace(/\t/g, "    ").split("\n");
  const fontSize = 16;
  const width =
    Math.max(24, ...lines.map((line) => line.length)) * fontSize * 0.6 + 32;
  const height = lines.length * fontSize * 1.2 + 32;
  const center = viewCenter(api);
  const x = center.x - width / 2;
  const y = center.y - height / 2;
  const groupIds = [uid("code")];
  insert(api, [
    box(x, y, width, height, {
      groupIds,
      backgroundColor: "#f1f3f5",
      fillStyle: "solid",
      strokeColor: "#ced4da",
      roundness: { type: 3 },
    }),
    text(x + 16, y + 16, lines.join("\n"), {
      groupIds,
      fontSize,
      fontFamily: FONT_FAMILY.Cascadia,
    }),
  ]);
};

/** a measured line with its length written on it */
export const insertDimension = (api: ExcalidrawImperativeAPI) => {
  const center = viewCenter(api);
  insert(api, [
    {
      type: "arrow",
      x: center.x - 100,
      y: center.y,
      width: 200,
      height: 0,
      startArrowhead: "arrow",
      endArrowhead: "arrow",
      label: { text: "200", fontSize: 16 },
      ...clean,
    } as Skeleton,
  ]);
};

const frame = (name: string, children: Skeleton[]): Skeleton[] => {
  const withIds = children.map((child) => ({ id: uid("item"), ...child }));
  return [
    ...(withIds as Skeleton[]),
    {
      type: "frame",
      name,
      children: withIds.map((child) => child.id),
    } as Skeleton,
  ];
};

const note = (x: number, y: number, label: string, color: string) =>
  box(x, y, 200, 80, {
    backgroundColor: color,
    fillStyle: "solid",
    roundness: { type: 3 },
    label: { text: label, fontSize: 16 },
  });

const kanban = () =>
  ["To do", "Doing", "Done"].flatMap((title, i) => {
    const x = i * 280;
    const color = ["#ffec99", "#a5d8ff", "#b2f2bb"][i];
    return frame(title, [
      box(x, 0, 240, 460),
      note(x + 20, 20, "Task", color),
      note(x + 20, 120, "Task", color),
    ]);
  });

const flowchart = (): Skeleton[] => {
  const ids = [uid("a"), uid("b"), uid("c"), uid("d")];
  const node = (
    i: number,
    type: "ellipse" | "rectangle" | "diamond",
    label: string,
    y: number,
    height = 70,
  ) =>
    ({
      id: ids[i],
      type,
      x: 0,
      y,
      width: 200,
      height,
      label: { text: label, fontSize: 18 },
      ...clean,
    } as Skeleton);
  const arrow = (from: number, to: number, y: number) =>
    ({
      type: "arrow",
      x: 100,
      y,
      width: 0,
      height: 50,
      start: { id: ids[from] },
      end: { id: ids[to] },
      ...clean,
    } as Skeleton);
  return [
    node(0, "ellipse", "Start", 0),
    node(1, "rectangle", "Step", 130),
    node(2, "diamond", "OK?", 260, 110),
    node(3, "ellipse", "End", 430),
    arrow(0, 1, 75),
    arrow(1, 2, 205),
    arrow(2, 3, 375),
  ];
};

const cornell = () =>
  frame("Cornell notes", [
    box(0, 0, 800, 90),
    text(20, 30, "Topic / date", { fontSize: 24 }),
    box(0, 90, 220, 700),
    text(20, 110, "Cues & questions"),
    box(220, 90, 580, 700),
    text(240, 110, "Notes"),
    box(0, 790, 800, 180),
    text(20, 810, "Summary"),
  ]);

const planner = () =>
  frame(
    "Week planner",
    ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].flatMap((day, i) => [
      box(i * 170, 0, 170, 44, {
        backgroundColor: "#e9ecef",
        fillStyle: "solid",
        label: { text: day, fontSize: 18 },
      }),
      box(i * 170, 44, 170, 460),
    ]),
  );

const swot = () =>
  frame(
    "SWOT",
    [
      ["Strengths", "#b2f2bb"],
      ["Weaknesses", "#ffc9c9"],
      ["Opportunities", "#a5d8ff"],
      ["Threats", "#ffec99"],
    ].flatMap(([title, color], i) => [
      box((i % 2) * 360, Math.floor(i / 2) * 260, 360, 260, {
        backgroundColor: color,
        fillStyle: "solid",
      }),
      text((i % 2) * 360 + 20, Math.floor(i / 2) * 260 + 20, title, {
        fontSize: 24,
      }),
    ]),
  );

/** a blank A4-shaped page; pages become slides and PDF pages */
export const insertPage = (api: ExcalidrawImperativeAPI) => {
  const pages = api
    .getSceneElements()
    .filter((element) => element.type === "frame");
  const last = pages[pages.length - 1];
  const center = viewCenter(api);
  const added = insert(
    api,
    [
      {
        type: "frame",
        name: `Page ${pages.length + 1}`,
        children: [],
        x: last ? last.x + last.width + 60 : center.x - 397,
        y: last ? last.y : center.y - 280,
        width: 794,
        height: 560,
      } as Skeleton,
    ],
    { scrollTo: true },
  );
  return added;
};

export const TEMPLATES = [
  { name: "Kanban board", build: kanban },
  { name: "Flowchart", build: flowchart },
  { name: "Cornell notes", build: cornell },
  { name: "Week planner", build: planner },
  { name: "SWOT", build: swot },
];

export const insertTemplate = (
  api: ExcalidrawImperativeAPI,
  build: () => Skeleton[],
) => {
  const center = viewCenter(api);
  insert(
    api,
    build().map((item) =>
      item.type === "frame"
        ? item
        : ({
            ...item,
            x: (item as any).x + center.x - 300,
            y: (item as any).y + center.y - 300,
          } as Skeleton),
    ),
    { scrollTo: true },
  );
};
