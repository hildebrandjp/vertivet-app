import { toCanvas } from "html-to-image";

export type ExportFormat = "pdf" | "jpg";

async function saveJpeg(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.94),
  );
  if (blob?.type !== "image/jpeg") throw new Error("JPEG export failed");

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "medical-record.jpg";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function savePdf(canvas: HTMLCanvasElement, rowEnds: number[]) {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "pt", format: "a4", compress: true });
  const margin = 32;
  const width = pdf.internal.pageSize.getWidth() - margin * 2;
  const scale = width / canvas.width;
  const pageHeight = Math.floor(
    (pdf.internal.pageSize.getHeight() - margin * 2) / scale,
  );
  const slice = document.createElement("canvas");
  slice.width = canvas.width;
  const context = slice.getContext("2d");
  if (!context) throw new Error("PDF export failed");

  for (let start = 0; start < canvas.height; ) {
    const limit = Math.min(start + pageHeight, canvas.height);
    // Keep table rows together when they fit on a page.
    const end =
      limit === canvas.height
        ? limit
        : (rowEnds.findLast((offset) => offset > start && offset <= limit) ??
          limit);
    slice.height = end - start;
    context.drawImage(
      canvas,
      0,
      start,
      canvas.width,
      slice.height,
      0,
      0,
      slice.width,
      slice.height,
    );
    if (start > 0) pdf.addPage();
    pdf.addImage(slice, "PNG", margin, margin, width, slice.height * scale);
    start = end;
  }
  pdf.save("medical-record.pdf");
}

export async function downloadReport(
  report: HTMLElement,
  format: ExportFormat,
) {
  await document.fonts.ready;
  const bounds = report.getBoundingClientRect();
  const rows = Array.from(
    report.querySelectorAll("tr"),
    (row) => row.getBoundingClientRect().bottom - bounds.top,
  );
  const canvas = await toCanvas(report, {
    backgroundColor: getComputedStyle(report.firstElementChild ?? report)
      .backgroundColor,
    pixelRatio: 2,
    skipFonts: true,
    style: { fontFamily: "Arial, sans-serif" },
  });
  if (!canvas.width || !canvas.height) throw new Error("Empty report image");

  if (format === "jpg") {
    await saveJpeg(canvas);
    return;
  }
  const rowEnds = rows.map((offset) =>
    Math.ceil((offset / bounds.height) * canvas.height),
  );
  await savePdf(canvas, rowEnds);
}
