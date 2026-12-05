import { exportToCanvas } from "../scene/export";

import { fileSave } from "./filesystem";

import type { NonDeletedExcalidrawElement } from "@excalidraw/element/types";

import type { AppState, BinaryFiles } from "../types";

// A4 in points
const PAGE = { short: 595.28, long: 841.89 };
const MARGIN = 28;
// keeps the canvas within what iPad Safari can allocate
const MAX_PIXELS = 12e6;

/** a one-page PDF holding a single JPEG, fitted and centred on A4 */
export const buildPdf = (
  jpeg: Uint8Array,
  pixelWidth: number,
  pixelHeight: number,
  /** size of the drawing at 100% zoom */
  width: number,
  height: number,
) => {
  const landscape = width > height;
  const pageWidth = landscape ? PAGE.long : PAGE.short;
  const pageHeight = landscape ? PAGE.short : PAGE.long;
  // never blow a tiny sketch up to fill the whole sheet
  const scale = Math.min(
    (pageWidth - MARGIN * 2) / width,
    (pageHeight - MARGIN * 2) / height,
    1.5,
  );
  const drawWidth = width * scale;
  const drawHeight = height * scale;
  const content = `q ${drawWidth.toFixed(2)} 0 0 ${drawHeight.toFixed(2)} ${(
    (pageWidth - drawWidth) /
    2
  ).toFixed(2)} ${((pageHeight - drawHeight) / 2).toFixed(2)} cm /Im0 Do Q`;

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
  object("<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  object(
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`,
  );
  object(
    `<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>`,
    jpeg,
  );
  object(`<< /Length ${content.length} >>`, content);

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

  const pdf = new Uint8Array(length);
  let position = 0;
  for (const chunk of chunks) {
    pdf.set(chunk, position);
    position += chunk.length;
  }
  return pdf;
};

/** saves the whole board as a printable PDF (white page, light colours) */
export const exportToPdf = async (
  elements: readonly NonDeletedExcalidrawElement[],
  appState: AppState,
  files: BinaryFiles,
  name: string,
) => {
  let size = { width: 0, height: 0 };
  const canvas = await exportToCanvas(
    elements,
    { ...appState, exportWithDarkMode: false },
    files,
    { exportBackground: true, viewBackgroundColor: "#ffffff" },
    (width, height) => {
      size = { width, height };
      const scale = Math.min(3, Math.sqrt(MAX_PIXELS / (width * height)));
      const target = document.createElement("canvas");
      target.width = width * scale;
      target.height = height * scale;
      return { canvas: target, scale };
    },
  );

  // handed over as a promise so the save dialog can open right away
  const blob = new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      async (jpeg) => {
        if (!jpeg) {
          reject(new Error("The board is too large to export"));
          return;
        }
        const pdf = buildPdf(
          new Uint8Array(await jpeg.arrayBuffer()),
          canvas.width,
          canvas.height,
          size.width,
          size.height,
        );
        resolve(new Blob([pdf], { type: "application/pdf" }));
      },
      "image/jpeg",
      0.95,
    );
  });

  await fileSave(blob, {
    name,
    extension: "pdf" as any,
    mimeTypes: ["application/pdf"],
    description: "PDF document",
  });
};
