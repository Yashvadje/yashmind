import { CaptureUpdateAction } from "@excalidraw/history";

import { register } from "./register";

export const actionNewMindmap = register({
  name: "newMindmap",
  label: "labels.newMindmap",
  trackEvent: { category: "element" },
  keywords: ["mind map", "mindmap", "brainstorm", "topic"],
  perform(elements, appState, formData, app) {
    app.createMindmap();
    return { captureUpdate: CaptureUpdateAction.EVENTUALLY };
  },
  keyTest: (event) =>
    event.altKey &&
    event.shiftKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    event.code === "KeyM",
});
