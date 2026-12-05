const STORAGE_KEY = "yashmind-style-panel";

/** the style panel stays on screen unless auto-hide was chosen */
export const readStylePanelPinned = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) !== "auto-hide";
  } catch {
    return true;
  }
};

export const saveStylePanelPinned = (pinned: boolean) => {
  try {
    localStorage.setItem(STORAGE_KEY, pinned ? "pinned" : "auto-hide");
  } catch {
    // private browsing: the choice just isn't remembered
  }
};
