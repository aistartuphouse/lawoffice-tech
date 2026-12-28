import React from "react";
import {
  Check,
  CircleAlert,
  CopyCheck,
  File,
  FileImage,
  FileSpreadsheet,
  FileText,
  Loader2,
  Mail,
  X,
  type LucideIcon,
} from "lucide-react";
import { DrawnCheck } from "@/components/ui/Brand";
import { batchSummary, type UploadBatch, type UploadFileState } from "@/lib/client/upload-results";

const KINDS: Array<[RegExp, LucideIcon, string]> = [
  [/\.(pdf|docx?|rtf|txt|md|odt)$/i, FileText, "doc"],
  [/\.(xlsx?|csv|tsv|ods)$/i, FileSpreadsheet, "sheet"],
  [/\.(png|jpe?g|gif|webp|heic|tiff?|bmp)$/i, FileImage, "image"],
  [/\.(eml|msg|mbox)$/i, Mail, "mail"],
];

export function FileTypeIcon({ name }: { name: string }) {
  const [, Icon, kind] = KINDS.find(([pattern]) => pattern.test(name)) ?? [null, File, "other"];
  return <Icon className={`up-kind ${kind}`} aria-hidden="true" />;
}

const STATE: Record<UploadFileState, [string, LucideIcon | null]> = {
  waiting: ["Waiting", null],
  sending: ["Uploading…", Loader2],
  sent: ["Sent", Check],
  added: ["Added", Check],
  duplicate: ["Already on the case", CopyCheck],
  unreadable: ["Saved, but we can't read this file", CircleAlert],
  skipped: ["Not added", CircleAlert],
};

/** What is happening to the files someone just chose. It never says more than the server has. */
export function UploadTray({
  batch,
  caseName,
  after,
  onOpenFiles,
  onClose,
}: {
  batch: UploadBatch;
  caseName: string;
  /** Said once files were added, for example what happens next. */
  after: string;
  onOpenFiles: () => void;
  onClose: () => void;
}) {
  const done = batch.phase === "done";
  const title = done
    ? batchSummary(batch, caseName)
    : batch.phase === "saving"
      ? "Organizing your files…"
      : batch.files.length === 1
        ? "Uploading your document…"
        : "Uploading your documents…";
  return (
    <section aria-label="Upload" className={`up${done ? " done" : ""}`}>
      <div className="up-head">
        {done && batch.addedIds.length > 0 ? (
          <DrawnCheck size={26} />
        ) : done ? (
          <CopyCheck aria-hidden="true" />
        ) : (
          <Loader2 className="animate-spin" aria-hidden="true" />
        )}
        <p role="status">
          <strong>{title}</strong>
          {done && batch.addedIds.length > 0 && <span>{after}</span>}
        </p>
        {done && batch.addedIds.length > 0 && (
          <button type="button" onClick={onOpenFiles} className="cp-link">
            See the files
          </button>
        )}
        {done && (
          <button type="button" onClick={onClose} aria-label="Close upload summary" className="cp-icon-btn">
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        )}
      </div>
      <ul>
        {batch.files.map((f, i) => {
          const [label, Icon] = STATE[f.state];
          return (
            <li key={`${f.name}-${i}`} className={f.state}>
              <FileTypeIcon name={f.name} />
              <span>{f.name}</span>
              <small>
                {Icon && (
                  <Icon className={f.state === "sending" ? "animate-spin" : undefined} aria-hidden="true" />
                )}
                {label}
              </small>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
