"use client";

import { type ReactNode, useRef, useState } from "react";
import { Button } from "@/app/shared/ui/Button";
import type { ExportFormat } from "../_lib/export-report";
import styles from "../record.module.css";

export function RecordDownloads({ children }: { children: ReactNode }) {
  const report = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<ExportFormat | null>(null);
  const [feedback, setFeedback] = useState("");

  async function download(format: ExportFormat) {
    if (!report.current || pending) return;
    setPending(format);
    setFeedback("");
    try {
      const { downloadReport } = await import("../_lib/export-report");
      await downloadReport(report.current, format);
      setFeedback(`${format.toUpperCase()} ready.`);
    } catch {
      setFeedback("The download could not be created. Please try again.");
    } finally {
      setPending(null);
    }
  }

  return (
    <>
      <div ref={report} className={styles.capture}>
        {children}
      </div>
      <div className={styles.controls}>
        <Button
          variant="secondary"
          disabled={pending !== null}
          loading={pending === "pdf"}
          onClick={() => void download("pdf")}
        >
          Download PDF
        </Button>
        <Button
          variant="secondary"
          disabled={pending !== null}
          loading={pending === "jpg"}
          onClick={() => void download("jpg")}
        >
          Download JPG
        </Button>
        <output>{feedback}</output>
      </div>
    </>
  );
}
