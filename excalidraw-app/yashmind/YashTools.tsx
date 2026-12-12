import { useEffect, useRef, useState } from "react";

import { connectClaude } from "./claude/bridge";
import { ClaudePanel } from "./claude/ClaudePanel";
import { insertEquation, getSelectedEquation } from "./equation";
import {
  TEMPLATES,
  insertCode,
  insertDimension,
  insertPage,
  insertTable,
  insertTemplate,
} from "./inserts";
import {
  PAPERS,
  PaperOverlay,
  Presentation,
  Protractor,
  Ruler,
  Timer,
} from "./overlays";
import { importDrawings } from "./importScene";
import { Outline } from "./Outline";
import { exportPages, getPages, importPdf } from "./pdf";

import "./YashTools.scss";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { Paper } from "./overlays";

const STORAGE = "yashmind-tools";

const read = () => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE) || "{}") as {
      paper?: Paper;
      folded?: boolean;
      claude?: boolean;
    };
  } catch {
    return {};
  }
};

const save = (patch: { paper?: Paper; folded?: boolean; claude?: boolean }) => {
  try {
    localStorage.setItem(STORAGE, JSON.stringify({ ...read(), ...patch }));
  } catch {
    // private browsing: not remembered
  }
};

type Panel =
  | "table"
  | "pdf"
  | "equation"
  | "code"
  | "template"
  | "measure"
  | "outline"
  | "claude"
  | "import";

const PEN_KEYS = [
  "currentItemStrokeColor",
  "currentItemStrokeWidthKey",
  "currentItemOpacity",
  "currentItemStrokeVariability",
] as const;

export const YashTools = ({ api }: { api: ExcalidrawImperativeAPI }) => {
  const [folded, setFolded] = useState(
    () => read().folded ?? window.innerWidth < 700,
  );
  const [paper, setPaper] = useState<Paper>(() => read().paper ?? "plain");
  const [panel, setPanel] = useState<Panel | null>(null);
  const [message, setMessage] = useState("");
  const [presenting, setPresenting] = useState(false);
  const [timer, setTimer] = useState(false);
  const [ruler, setRuler] = useState(false);
  const [protractor, setProtractor] = useState(false);
  const [rows, setRows] = useState(3);
  const [columns, setColumns] = useState(3);
  const [tex, setTex] = useState("x = \\frac{-b \\pm \\sqrt{b^2-4ac}}{2a}");
  const [code, setCode] = useState("");
  // the pen settings to restore when the highlighter is switched off
  const pen = useRef<Record<string, unknown> | null>(null);
  const [highlighting, setHighlighting] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const drawingInput = useRef<HTMLInputElement>(null);

  // the link to the Claude connector on this computer
  const [linked, setLinked] = useState(() => !!read().claude);
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!linked) {
      return;
    }
    const disconnect = connectClaude(api, setConnected);
    return () => {
      disconnect();
      setConnected(false);
    };
  }, [api, linked]);

  const toggleHighlighter = () => {
    if (pen.current) {
      api.updateScene({ appState: pen.current as any });
      pen.current = null;
      setHighlighting(false);
      api.setActiveTool({ type: "selection" });
      return;
    }
    const state = api.getAppState();
    pen.current = Object.fromEntries(PEN_KEYS.map((key) => [key, state[key]]));
    api.updateScene({
      appState: {
        currentItemStrokeColor: "#ffd43b",
        // the widest pen the editor knows
        currentItemStrokeWidthKey: "extraBold" as any,
        currentItemOpacity: 40,
        currentItemStrokeVariability: "constant",
      },
    });
    api.setActiveTool({ type: "freedraw" });
    setHighlighting(true);
  };

  const run = async (task: () => Promise<string | void>) => {
    try {
      setMessage((await task()) || "");
    } catch (error: any) {
      console.error(error);
      setMessage(error?.message || "Something went wrong");
    }
  };

  const open = (next: Panel) => {
    setMessage("");
    if (next === "equation") {
      const selected = getSelectedEquation(api);
      if (selected) {
        setTex(selected.customData!.yashmindTex);
      }
    }
    setPanel(panel === next ? null : next);
  };

  const button = (
    label: string,
    icon: string,
    onClick: () => void,
    active = false,
  ) => (
    <button
      type="button"
      className={active ? "active" : undefined}
      aria-pressed={active}
      onClick={onClick}
      title={label}
    >
      <span aria-hidden="true">{icon}</span>
      {label}
    </button>
  );

  return (
    <>
      <PaperOverlay api={api} paper={paper} />
      {presenting && (
        <Presentation api={api} onExit={() => setPresenting(false)} />
      )}
      {timer && <Timer onClose={() => setTimer(false)} />}
      {ruler && <Ruler api={api} />}
      {protractor && <Protractor />}

      <div className="ym-tools" onKeyDown={(event) => event.stopPropagation()}>
        {/* no "accept": iPad greys out .excalidraw files when it is set */}
        <input
          ref={drawingInput}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (files.length) {
              setMessage("Importing…");
              run(() => importDrawings(api, files));
            }
          }}
        />
        <div className="ym-rail">
          <button
            type="button"
            onClick={() => {
              save({ folded: !folded });
              setFolded(!folded);
              setPanel(null);
            }}
            title={folded ? "Show tools" : "Hide tools"}
          >
            {folded ? "‹ Tools" : "Hide ›"}
          </button>
          {!folded && (
            <>
              {button("Import", "📂", () => {
                setMessage("");
                setPanel("import");
                drawingInput.current?.click();
              })}
              {button(
                connected ? "Claude ●" : "Claude",
                "✳",
                () => open("claude"),
                panel === "claude",
              )}
              {button("Highlight", "🖍", toggleHighlighter, highlighting)}
              {button(
                paper === "plain" ? "Paper" : paper,
                "▤",
                () => {
                  const next = PAPERS[(PAPERS.indexOf(paper) + 1) % 4];
                  save({ paper: next });
                  setPaper(next);
                },
                paper !== "plain",
              )}
              {button(
                "Outline",
                "☰",
                () => open("outline"),
                panel === "outline",
              )}
              {button("Table", "▦", () => open("table"), panel === "table")}
              {button("PDF", "📄", () => open("pdf"), panel === "pdf")}
              {button(
                "Equation",
                "∑",
                () => open("equation"),
                panel === "equation",
              )}
              {button("Code", "</>", () => open("code"), panel === "code")}
              {button(
                "Templates",
                "❏",
                () => open("template"),
                panel === "template",
              )}
              {button(
                "Measure",
                "📐",
                () => open("measure"),
                panel === "measure",
              )}
              {button("Present", "▶", () => {
                if (getPages(api).length) {
                  setPanel(null);
                  setPresenting(true);
                } else {
                  setPanel("pdf");
                  setMessage("Slides are pages: add a page first.");
                }
              })}
              {button("Timer", "⏱", () => setTimer(!timer), timer)}
            </>
          )}
        </div>

        {panel && !folded && (
          <div className="ym-panel">
            {panel === "import" && (
              <>
                <button
                  type="button"
                  className="primary"
                  onClick={() => drawingInput.current?.click()}
                >
                  Choose drawings…
                </button>
                <p>
                  Saved .excalidraw files are added to this board. Nothing on it
                  is replaced.
                </p>
              </>
            )}
            {panel === "claude" && (
              <ClaudePanel
                api={api}
                linked={linked}
                connected={connected}
                onToggle={() => {
                  save({ claude: !linked });
                  setLinked(!linked);
                }}
              />
            )}
            {panel === "outline" && <Outline api={api} />}
            {panel === "table" && (
              <>
                <label>
                  Rows
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={rows}
                    onChange={(e) => setRows(Number(e.target.value))}
                  />
                </label>
                <label>
                  Columns
                  <input
                    type="number"
                    min={1}
                    max={12}
                    value={columns}
                    onChange={(e) => setColumns(Number(e.target.value))}
                  />
                </label>
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    insertTable(
                      api,
                      Math.min(30, Math.max(1, rows)),
                      Math.min(12, Math.max(1, columns)),
                    );
                    setPanel(null);
                  }}
                >
                  Add table
                </button>
                <p>Double-click a cell to type in it.</p>
              </>
            )}
            {panel === "pdf" && (
              <>
                <button type="button" onClick={() => insertPage(api)}>
                  Add blank page
                </button>
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                >
                  Import PDF…
                </button>
                <button
                  type="button"
                  className="primary"
                  onClick={() => run(() => exportPages(api, setMessage))}
                >
                  Export pages as PDF
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  accept="application/pdf"
                  hidden
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) {
                      run(() => importPdf(api, file, setMessage));
                    }
                  }}
                />
              </>
            )}
            {panel === "equation" && (
              <>
                <label>
                  LaTeX
                  <textarea
                    rows={3}
                    value={tex}
                    onChange={(e) => setTex(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="primary"
                  onClick={() => run(() => insertEquation(api, tex))}
                >
                  {getSelectedEquation(api) ? "Update" : "Add"} equation
                </button>
                <p>Select an equation and open this again to edit it.</p>
              </>
            )}
            {panel === "code" && (
              <>
                <label>
                  Code
                  <textarea
                    rows={8}
                    spellCheck={false}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  className="primary"
                  disabled={!code.trim()}
                  onClick={() => {
                    insertCode(api, code);
                    setPanel(null);
                  }}
                >
                  Add code block
                </button>
              </>
            )}
            {panel === "template" &&
              TEMPLATES.map((template) => (
                <button
                  type="button"
                  key={template.name}
                  onClick={() => {
                    insertTemplate(api, template.build);
                    setPanel(null);
                  }}
                >
                  {template.name}
                </button>
              ))}
            {panel === "measure" && (
              <>
                <button type="button" onClick={() => setRuler(!ruler)}>
                  {ruler ? "Hide" : "Show"} ruler
                </button>
                <button
                  type="button"
                  onClick={() => setProtractor(!protractor)}
                >
                  {protractor ? "Hide" : "Show"} protractor
                </button>
                <button type="button" onClick={() => insertDimension(api)}>
                  Add dimension line
                </button>
              </>
            )}
            {message && <p role="status">{message}</p>}
          </div>
        )}
      </div>
    </>
  );
};
