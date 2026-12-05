import {
  CaptureUpdateAction,
  convertToExcalidrawElements,
  exportScene,
  getCommonBounds,
} from "@excalidraw/excalidraw";

import { uid, viewCenter } from "./scene";

import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import type { Skeleton } from "./scene";

const MAX_PAGES = 60;

/** places every page of a PDF on the board as a locked image in its own frame */
export const importPdf = async (
  api: ExcalidrawImperativeAPI,
  file: File,
  onProgress: (message: string) => void,
) => {
  const pdfjs = await import("pdfjs-dist");
  const worker = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;

  const task = pdfjs.getDocument({ data: await file.arrayBuffer() });
  const document_ = await task.promise;
  const count = Math.min(document_.numPages, MAX_PAGES);
  const files: any[] = [];
  const skeletons: Skeleton[] = [];
  const center = viewCenter(api);
  // beside whatever is already there, not on top of it
  const existing = api.getSceneElements();
  const left = existing.length
    ? getCommonBounds(existing)[2] + 80
    : center.x - 400;
  let top = existing.length ? getCommonBounds(existing)[1] : center.y - 300;

  for (let number = 1; number <= count; number++) {
    onProgress(`Reading page ${number} of ${count}…`);
    const page = await document_.getPage(number);
    const size = page.getViewport({ scale: 1 });
    const width = 800;
    const height = (size.height / size.width) * width;
    const viewport = page.getViewport({ scale: (width * 2) / size.width });
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport }).promise;

    const fileId = uid("pdf");
    const imageId = uid("page");
    files.push({
      id: fileId,
      dataURL: canvas.toDataURL("image/jpeg", 0.85),
      mimeType: "image/jpeg",
      created: Date.now(),
    });
    skeletons.push(
      {
        type: "image",
        id: imageId,
        fileId,
        status: "saved",
        x: left,
        y: top,
        width,
        height,
        locked: true,
      } as unknown as Skeleton,
      {
        type: "frame",
        name: `${file.name.replace(/\.pdf$/i, "")} – ${number}`,
        children: [imageId],
        x: left,
        y: top,
        width,
        height,
      } as Skeleton,
    );
    top += height + 60;
  }
  await task.destroy();

  const added = convertToExcalidrawElements(skeletons);
  api.addFiles(files);
  api.updateScene({
    elements: [...api.getSceneElementsIncludingDeleted(), ...added],
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
  api.setViewport({ target: [added[0]], fit: "scale-down", animation: true });
  return count < document_.numPages
    ? `Added the first ${count} pages.`
    : `Added ${count} page${count > 1 ? "s" : ""}.`;
};

/** frames in reading order: top to bottom, then left to right */
export const getPages = (api: ExcalidrawImperativeAPI) =>
  api
    .getSceneElements()
    .filter((element) => element.type === "frame")
    .sort((a, b) =>
      Math.abs(a.y - b.y) > Math.min(a.height, b.height) / 2
        ? a.y - b.y
        : a.x - b.x,
    );

type Page = { jpeg: Uint8Array; width: number; height: number };

const A4 = { short: 595.28, long: 841.89 };

const buildPdf = (pages: Page[]) => {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (chunk: string | Uint8Array) => {
    const bytes = typeof chunk === "string" ? encoder.encode(chunk) : chunk;
    chunks.push(bytes);
    length += bytes.length;
  };
  const object = (body: string, stream?: Uint8Array | string) => {
    offsets.push(length);
    push(`${offsets.length} 0 obj\n${body}\n`);
    if (stream !== undefined) {
      push("stream\n");
      push(stream);
      push("\nendstream\n");
    }
    push("endobj\n");
  };

  push("%PDF-1.4\n");
  object("<< /Type /Catalog /Pages 2 0 R >>");
  // each page takes three objects: page, image, content
  object(
    `<< /Type /Pages /Kids [${pages
      .map((_, i) => `${3 + i * 3} 0 R`)
      .join(" ")}] /Count ${pages.length} >>`,
  );
  pages.forEach((page, i) => {
    const id = 3 + i * 3;
    const landscape = page.width > page.height;
    const pageWidth = landscape ? A4.long : A4.short;
    const pageHeight = landscape ? A4.short : A4.long;
    const scale = Math.min(pageWidth / page.width, pageHeight / page.height);
    const width = page.width * scale;
    const height = page.height * scale;
    const content = `q ${width.toFixed(2)} 0 0 ${height.toFixed(2)} ${(
      (pageWidth - width) /
      2
    ).toFixed(2)} ${((pageHeight - height) / 2).toFixed(2)} cm /Im0 Do Q`;
    object(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 ${
        id + 1
      } 0 R >> >> /Contents ${id + 2} 0 R >>`,
    );
    object(
      `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>`,
      page.jpeg,
    );
    object(`<< /Length ${content.length} >>`, content);
  });

  const xref = length;
  push(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
  for (const offset of offsets) {
    push(`${String(offset).padStart(10, "0")} 00000 n \n`);
  }
  push(
    `trailer\n<< /Size ${
      offsets.length + 1
    } /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`,
  );
  return new Blob(chunks as BlobPart[], { type: "application/pdf" });
};

/** saves one PDF page per frame */
export const exportPages = async (
  api: ExcalidrawImperativeAPI,
  onProgress: (message: string) => void,
) => {
  const frames = getPages(api);
  if (!frames.length) {
    return "Add a page (or draw frames) first.";
  }
  const pages: Page[] = [];
  for (const [index, frame] of frames.entries()) {
    onProgress(`Exporting page ${index + 1} of ${frames.length}…`);
    const canvas = await exportScene({
      type: "canvas",
      data: { elements: api.getSceneElements(), files: api.getFiles() },
      config: {
        exportingFrame: frame as any,
        canvasBackgroundColor: "#ffffff",
        theme: "light",
        scale: 2,
      },
    });
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (result) =>
          result ? resolve(result) : reject(new Error("Page is too large")),
        "image/jpeg",
        0.92,
      ),
    );
    pages.push({
      jpeg: new Uint8Array(await blob.arrayBuffer()),
      width: canvas.width,
      height: canvas.height,
    });
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(buildPdf(pages));
  link.download = `${api.getName() || "YashMind"}.pdf`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  return `Saved ${pages.length} page${pages.length > 1 ? "s" : ""}.`;
};
