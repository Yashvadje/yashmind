import { CaptureUpdateAction } from "@excalidraw/excalidraw";

import { STORAGE_KEYS } from "../../app_constants";
import { importFromLocalStorage } from "../../data/localStorage";
import {
  isBrowserStorageStateNewer,
  updateBrowserStateVersion,
} from "../../data/tabSync";

import { COMMANDS } from "./commands";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

// each Claude session runs its own server, on the first of these it can get
const PORTS = [47800, 47801, 47802, 47803, 47804];
const RETRY_MS = 4000;

/** another tab may have saved since this one last looked: take that first */
const catchUp = (api: ExcalidrawImperativeAPI) => {
  if (isBrowserStorageStateNewer(STORAGE_KEYS.VERSION_DATA_STATE)) {
    api.updateScene({
      elements: importFromLocalStorage().elements,
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }
};

/** the editor doesn't save while its tab is hidden, so do it here */
const saveIfHidden = (api: ExcalidrawImperativeAPI) => {
  if (!document.hidden) {
    return;
  }
  try {
    localStorage.setItem(
      STORAGE_KEYS.LOCAL_STORAGE_ELEMENTS,
      JSON.stringify(api.getSceneElements()),
    );
    updateBrowserStateVersion(STORAGE_KEYS.VERSION_DATA_STATE);
  } catch (error) {
    console.error(error);
  }
};

/**
 * Connects the board to the YashMind MCP server(s) on this computer.
 * Returns the disconnect function.
 */
export const connectClaude = (
  api: ExcalidrawImperativeAPI,
  onStatus: (connected: boolean) => void,
) => {
  const open = new Set<WebSocket>();
  const sockets = new Map<number, WebSocket>();
  let stopped = false;

  const connect = (port: number) => {
    if (stopped || sockets.has(port)) {
      return;
    }
    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    sockets.set(port, socket);
    socket.onopen = () => {
      open.add(socket);
      if (!document.hidden) {
        socket.send(JSON.stringify({ type: "active" }));
      }
      onStatus(true);
    };
    socket.onclose = () => {
      sockets.delete(port);
      open.delete(socket);
      onStatus(open.size > 0);
    };
    socket.onmessage = (event) => {
      const { id, command, args } = JSON.parse(event.data);
      try {
        const run = COMMANDS[command];
        if (!run) {
          throw new Error(
            `This YashMind tab is out of date: reload it to use ${command}.`,
          );
        }
        if (api.getAppState().viewModeEnabled) {
          throw new Error("YashMind is in view mode.");
        }
        catchUp(api);
        const result = run(api, args ?? {});
        saveIfHidden(api);
        socket.send(JSON.stringify({ id, result }));
      } catch (error: any) {
        socket.send(JSON.stringify({ id, error: error.message }));
      }
    };
  };

  // with several tabs open, Claude works in the one used last
  const active = () => {
    if (!document.hidden) {
      open.forEach((socket) => socket.send(JSON.stringify({ type: "active" })));
    }
  };
  window.addEventListener("focus", active);
  document.addEventListener("visibilitychange", active);

  const all = () => PORTS.forEach(connect);
  all();
  const timer = setInterval(all, RETRY_MS);

  return () => {
    stopped = true;
    clearInterval(timer);
    window.removeEventListener("focus", active);
    document.removeEventListener("visibilitychange", active);
    sockets.forEach((socket) => socket.close());
  };
};
