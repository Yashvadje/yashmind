import { useState } from "react";

import { createMindMap, parseOutline } from "./commands";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

export const ClaudePanel = ({
  api,
  linked,
  connected,
  onToggle,
}: {
  api: ExcalidrawImperativeAPI;
  linked: boolean;
  connected: boolean;
  onToggle: () => void;
}) => {
  const [outline, setOutline] = useState("");

  return (
    <>
      <button type="button" className="primary" onClick={onToggle}>
        {linked ? "Unlink Claude" : "Link Claude on this computer"}
      </button>
      <p role="status">
        {!linked
          ? "Needs the YashMind connector running in Claude on this computer."
          : connected
          ? "Connected: ask Claude to work on this board."
          : "Waiting for Claude… open a Claude session with the YashMind connector. If the browser asks for local access, allow it."}
      </p>
      <label>
        Or paste a list to make a mind map
        <textarea
          rows={6}
          value={outline}
          placeholder={"Today\n- [ ] Call supplier\n- Design\n  - Gear sketch"}
          onChange={(event) => setOutline(event.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={!outline.trim()}
        onClick={() => {
          createMindMap(api, parseOutline(outline));
          setOutline("");
        }}
      >
        Make mind map
      </button>
    </>
  );
};
