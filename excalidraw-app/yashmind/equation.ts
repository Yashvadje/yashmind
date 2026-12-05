import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import { newElementWith } from "@excalidraw/excalidraw";

import { insert, uid, viewCenter } from "./scene";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { Skeleton } from "./scene";

// rendered size of one MathJax "ex" at 100% zoom
const EX = 11;

let renderer: Promise<(tex: string) => SVGSVGElement> | null = null;

const loadRenderer = () => {
  renderer ??= (async () => {
    const [
      { mathjax },
      { TeX },
      { SVG },
      { browserAdaptor },
      { RegisterHTMLHandler },
      { AllPackages },
    ] = await Promise.all([
      import("mathjax-full/js/mathjax.js"),
      import("mathjax-full/js/input/tex.js"),
      import("mathjax-full/js/output/svg.js"),
      import("mathjax-full/js/adaptors/browserAdaptor.js"),
      import("mathjax-full/js/handlers/html.js"),
      import("mathjax-full/js/input/tex/AllPackages.js"),
    ]);
    RegisterHTMLHandler(browserAdaptor());
    const doc = mathjax.document(document.implementation.createHTMLDocument(), {
      InputJax: new TeX({
        packages: AllPackages.filter((name: string) => name !== "bussproofs"),
      }),
      OutputJax: new SVG({ fontCache: "none" }),
    });
    return (tex: string) =>
      (doc.convert(tex, { display: true }) as any).querySelector("svg");
  })();
  return renderer;
};

const toImage = async (tex: string) => {
  const render = await loadRenderer();
  const svg = render(tex).cloneNode(true) as SVGSVGElement;
  const error = svg.querySelector("[data-mjx-error]");
  if (error) {
    throw new Error(error.getAttribute("data-mjx-error") || "Invalid formula");
  }
  const width = parseFloat(svg.getAttribute("width")!) * EX;
  const height = parseFloat(svg.getAttribute("height")!) * EX;
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  svg.setAttribute("width", `${width}px`);
  svg.setAttribute("height", `${height}px`);
  svg.style.color = "#1e1e1e";
  const bytes = new TextEncoder().encode(svg.outerHTML);
  return {
    dataURL: `data:image/svg+xml;base64,${btoa(
      Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""),
    )}`,
    width,
    height,
  };
};

/** the formula of the selected equation image, if any */
export const getSelectedEquation = (api: ExcalidrawImperativeAPI) => {
  const { selectedElementIds } = api.getAppState();
  return api
    .getSceneElements()
    .find(
      (element) =>
        selectedElementIds[element.id] && element.customData?.yashmindTex,
    );
};

export const insertEquation = async (
  api: ExcalidrawImperativeAPI,
  tex: string,
) => {
  const { dataURL, width, height } = await toImage(tex);
  const fileId = uid("tex");
  api.addFiles([
    {
      id: fileId as any,
      dataURL: dataURL as any,
      mimeType: "image/svg+xml",
      created: Date.now(),
    },
  ]);

  const existing = getSelectedEquation(api);
  if (existing) {
    api.updateScene({
      elements: api.getSceneElementsIncludingDeleted().map((element) =>
        element.id === existing.id
          ? newElementWith(element, {
              fileId,
              width,
              height,
              customData: { ...element.customData, yashmindTex: tex },
            } as any)
          : element,
      ),
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    return;
  }

  const center = viewCenter(api);
  insert(api, [
    {
      type: "image",
      fileId,
      status: "saved",
      x: center.x - width / 2,
      y: center.y - height / 2,
      width,
      height,
      customData: { yashmindTex: tex },
    } as unknown as Skeleton,
  ]);
};
