import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { getPages } from "./pdf";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

// -----------------------------------------------------------------------------
// paper background
// -----------------------------------------------------------------------------

export const PAPERS = ["plain", "lined", "dotted", "graph"] as const;
export type Paper = typeof PAPERS[number];

/** ruled paper drawn over the canvas; a view aid, not part of the drawing */
export const PaperOverlay = ({
  api,
  paper,
}: {
  api: ExcalidrawImperativeAPI;
  paper: Paper;
}) => {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const update = () => {
      const node = ref.current;
      if (!node) {
        return;
      }
      const { scrollX, scrollY, zoom, theme } = api.getAppState();
      const size = 32 * zoom.value;
      const line =
        theme === "dark" ? "rgba(140,170,255,.18)" : "rgba(60,100,200,.2)";
      const across = `linear-gradient(to bottom, ${line} 1px, transparent 1px)`;
      const down = `linear-gradient(to right, ${line} 1px, transparent 1px)`;
      node.style.backgroundImage =
        paper === "lined"
          ? across
          : paper === "graph"
          ? `${across}, ${down}`
          : `radial-gradient(circle at 1.5px 1.5px, ${
              theme === "dark" ? "rgba(255,255,255,.3)" : "rgba(0,0,0,.28)"
            } 1.5px, transparent 0)`;
      node.style.backgroundSize = `${size}px ${size}px`;
      node.style.backgroundPosition = `${scrollX * zoom.value}px ${
        scrollY * zoom.value
      }px`;
    };
    update();
    const unsubscribe = [api.onScrollChange(update), api.onChange(update)];
    return () => unsubscribe.forEach((off) => off());
  }, [api, paper]);

  if (paper === "plain") {
    return null;
  }
  const container = document.querySelector(".excalidraw-app .excalidraw");
  return container
    ? createPortal(<div ref={ref} className="ym-paper" />, container)
    : null;
};

// -----------------------------------------------------------------------------
// presentation: frames are the slides
// -----------------------------------------------------------------------------

export const Presentation = ({
  api,
  onExit,
}: {
  api: ExcalidrawImperativeAPI;
  onExit: () => void;
}) => {
  const [slides] = useState(() => getPages(api));
  const [index, setIndex] = useState(0);
  const [spotlight, setSpotlight] = useState(false);
  const spot = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const { viewModeEnabled, zenModeEnabled, frameRendering } =
      api.getAppState();
    api.updateScene({
      appState: {
        viewModeEnabled: true,
        zenModeEnabled: true,
        selectedElementIds: {},
        frameRendering: {
          enabled: true,
          clip: true,
          outline: false,
          name: false,
        },
      },
    });
    document.body.classList.add("ym-presenting");
    document.documentElement.requestFullscreen?.().catch(() => {});
    return () => {
      document.body.classList.remove("ym-presenting");
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      }
      api.updateScene({
        appState: { viewModeEnabled, zenModeEnabled, frameRendering },
      });
    };
  }, [api]);

  useEffect(() => {
    // wait for the screen to settle (full screen, hidden toolbars)
    const timeout = setTimeout(
      () =>
        api.setViewport({
          target: [slides[index]],
          fit: "contain",
          animation: true,
        }),
      150,
    );
    return () => clearTimeout(timeout);
  }, [api, slides, index]);

  const go = useCallback(
    (step: number) =>
      setIndex((i) => Math.min(slides.length - 1, Math.max(0, i + step))),
    [slides],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(event.key)) {
        go(1);
      } else if (["ArrowLeft", "ArrowUp", "PageUp"].includes(event.key)) {
        go(-1);
      } else if (event.key === "Escape") {
        onExit();
      } else {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    const onMove = (event: PointerEvent) => {
      spot.current?.style.setProperty("--x", `${event.clientX}px`);
      spot.current?.style.setProperty("--y", `${event.clientY}px`);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointermove", onMove);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointermove", onMove);
    };
  }, [go, onExit]);

  return createPortal(
    <>
      {spotlight && <div ref={spot} className="ym-spotlight" />}
      <div className="ym-slidebar">
        <button type="button" onClick={() => go(-1)}>
          ‹ Back
        </button>
        <span>
          {index + 1} / {slides.length}
        </span>
        <button type="button" onClick={() => go(1)}>
          Next ›
        </button>
        <button
          type="button"
          onClick={() => api.setActiveTool({ type: "laser" })}
        >
          Laser
        </button>
        <button
          type="button"
          aria-pressed={spotlight}
          onClick={() => setSpotlight(!spotlight)}
        >
          Spotlight
        </button>
        <button type="button" onClick={onExit}>
          Exit
        </button>
      </div>
    </>,
    document.body,
  );
};

// -----------------------------------------------------------------------------
// countdown timer
// -----------------------------------------------------------------------------

export const Timer = ({ onClose }: { onClose: () => void }) => {
  const [seconds, setSeconds] = useState(300);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!endsAt) {
      return;
    }
    const interval = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(interval);
  }, [endsAt]);

  const left = endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : seconds;

  const pause = () => {
    setSeconds(left);
    setEndsAt(null);
  };
  const change = (delta: number) => {
    const next = Math.max(0, left + delta);
    setSeconds(next);
    if (endsAt) {
      setEndsAt(Date.now() + next * 1000);
      setNow(Date.now());
    }
  };

  return createPortal(
    <div className={`ym-timer${left === 0 ? " ym-timer--done" : ""}`}>
      <strong>
        {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}
      </strong>
      <button type="button" onClick={() => change(-60)}>
        −1m
      </button>
      <button type="button" onClick={() => change(60)}>
        +1m
      </button>
      <button
        type="button"
        onClick={() => {
          if (endsAt) {
            pause();
          } else if (left) {
            setNow(Date.now());
            setEndsAt(Date.now() + left * 1000);
          }
        }}
      >
        {endsAt ? "Pause" : "Start"}
      </button>
      <button type="button" onClick={onClose}>
        ✕
      </button>
    </div>,
    document.body,
  );
};

// -----------------------------------------------------------------------------
// ruler and protractor
// -----------------------------------------------------------------------------

type Pose = { x: number; y: number; angle: number };

const useMovable = (initial: Pose) => {
  const [pose, setPose] = useState(initial);
  const ref = useRef<HTMLDivElement>(null);

  const drag = (event: React.PointerEvent, rotate: boolean) => {
    event.preventDefault();
    event.stopPropagation();
    const start = { x: event.clientX, y: event.clientY };
    const rect = ref.current!.getBoundingClientRect();
    const center = {
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
    };
    const startAngle = Math.atan2(start.y - center.y, start.x - center.x);
    const move = (e: PointerEvent) => {
      if (rotate) {
        const turned =
          pose.angle +
          ((Math.atan2(e.clientY - center.y, e.clientX - center.x) -
            startAngle) *
            180) /
            Math.PI;
        setPose((p) => ({ ...p, angle: Math.round(turned) }));
      } else {
        setPose((p) => ({
          ...p,
          x: pose.x + e.clientX - start.x,
          y: pose.y + e.clientY - start.y,
        }));
      }
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };

  return { pose, ref, drag };
};

const useZoom = (api: ExcalidrawImperativeAPI) => {
  const [zoom, setZoom] = useState(api.getAppState().zoom.value as number);
  useEffect(
    () => api.onScrollChange((_x, _y, next) => setZoom(next.value)),
    [api],
  );
  return zoom;
};

export const Ruler = ({ api }: { api: ExcalidrawImperativeAPI }) => {
  const zoom = useZoom(api);
  const { pose, ref, drag } = useMovable({ x: 340, y: 380, angle: 0 });
  const length = 520;
  // a labelled tick every 50 or 100 board units, whichever stays readable
  const step = zoom < 0.7 ? 100 : zoom > 2 ? 20 : 50;

  return createPortal(
    <div
      ref={ref}
      className="ym-ruler"
      style={{
        left: pose.x,
        top: pose.y,
        width: length,
        transform: `rotate(${pose.angle}deg)`,
      }}
      onPointerDown={(event) => drag(event, false)}
    >
      <svg width={length} height={52}>
        {Array.from({ length: Math.floor(length / ((step / 5) * zoom)) }).map(
          (_, i) => {
            const x = i * (step / 5) * zoom;
            const major = i % 5 === 0;
            return (
              <g key={i}>
                <line x1={x} x2={x} y1={0} y2={major ? 16 : 8} />
                {major && (
                  <text x={x + 2} y={28}>
                    {(i / 5) * step}
                  </text>
                )}
              </g>
            );
          },
        )}
      </svg>
      <span className="ym-angle">{((pose.angle % 360) + 360) % 360}°</span>
      <button
        type="button"
        className="ym-rotate"
        title="Drag to rotate"
        onPointerDown={(event) => drag(event, true)}
      >
        ⟳
      </button>
    </div>,
    document.body,
  );
};

export const Protractor = () => {
  const { pose, ref, drag } = useMovable({ x: 420, y: 180, angle: 0 });
  const r = 160;
  const point = (degrees: number, radius: number) => {
    const a = (degrees * Math.PI) / 180;
    return [r - radius * Math.cos(a), r - radius * Math.sin(a)];
  };

  return createPortal(
    <div
      ref={ref}
      className="ym-protractor"
      style={{
        left: pose.x,
        top: pose.y,
        transform: `rotate(${pose.angle}deg)`,
      }}
      onPointerDown={(event) => drag(event, false)}
    >
      <svg width={r * 2} height={r + 10}>
        <path
          className="ym-dial"
          d={`M0 ${r} A${r} ${r} 0 0 1 ${r * 2} ${r} Z`}
        />
        {Array.from({ length: 37 }).map((_, i) => {
          const degrees = i * 5;
          const [x1, y1] = point(degrees, r);
          const [x2, y2] = point(degrees, r - (i % 2 ? 6 : 12));
          const [tx, ty] = point(degrees, r - 24);
          return (
            <g key={i}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} />
              {degrees % 30 === 0 && degrees > 0 && degrees < 180 && (
                <>
                  <line x1={r} y1={r} x2={tx} y2={ty} opacity={0.25} />
                  <text x={tx} y={ty} textAnchor="middle">
                    {degrees}
                  </text>
                </>
              )}
            </g>
          );
        })}
        <circle cx={r} cy={r} r={3} />
      </svg>
      <button
        type="button"
        className="ym-rotate"
        title="Drag to rotate"
        onPointerDown={(event) => drag(event, true)}
      >
        ⟳
      </button>
    </div>,
    document.body,
  );
};
