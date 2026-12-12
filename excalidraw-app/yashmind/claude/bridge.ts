import { COMMANDS } from "./commands";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

// each Claude session runs its own server, on the first of these it can get
const PORTS = [47800, 47801, 47802, 47803, 47804];
const RETRY_MS = 4000;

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
        socket.send(JSON.stringify({ id, result: run(api, args ?? {}) }));
      } catch (error: any) {
        socket.send(JSON.stringify({ id, error: error.message }));
      }
    };
  };

  const all = () => PORTS.forEach(connect);
  all();
  const timer = setInterval(all, RETRY_MS);

  return () => {
    stopped = true;
    clearInterval(timer);
    sockets.forEach((socket) => socket.close());
  };
};
