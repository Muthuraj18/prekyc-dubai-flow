import React, { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { apiUrl } from "../../lib/apiBase";
import { isPdf, parseAadhaarText, parsePanText, readDocument } from "../../lib/idOcr";

// Upload → OCR → editable details, shared by the PAN and Aadhaar steps.

const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
const ACCEPT_ATTR = ".jpg,.jpeg,.png,.webp,.pdf,image/jpeg,image/png,image/webp,application/pdf";
const MAX_SIZE = 5 * 1024 * 1024;
export const FILE_HINT = "Image (JPG, PNG, WEBP) or PDF. Maximum 5 MB.";

// e-Aadhaar PDFs are locked with: first 4 letters of the name in capitals +
// year of birth (e.g. RAVI1990). e-PAN PDFs use the date of birth (DDMMYYYY).
const askPdfPassword = (isRetry) =>
  window.prompt(
    `${isRetry ? "Incorrect password. " : ""}This PDF is password-protected.\n\n` +
      "• e-Aadhaar: first 4 letters of the name in CAPITALS + year of birth (e.g. RAVI1990)\n" +
      "• e-PAN: date of birth as DDMMYYYY\n\nEnter the PDF password:",
  );

async function postImage(leadId, path, fieldName, file, extra = {}) {
  const body = new FormData();
  body.append(fieldName, file);
  Object.entries(extra).forEach(([key, value]) => body.append(key, value));
  const response = await fetch(apiUrl(`/api/kyc/leads/${leadId}/${path}`), { method: "POST", body });
  const result = await response.json().catch(() => ({}));
  // debug.details is only sent outside production — it carries the real cause.
  if (!response.ok) throw new Error(result.debug?.details || result.message || "Image upload failed.");
  return result;
}

export const PAN_CARD = {
  key: "pan",
  imageField: "pan_image",
  pendingField: "pan_pending",
  parse: parsePanText,
  upload: (leadId, file, panNumber) => postImage(leadId, "pan-image", "panImage", file, { pan_number: panNumber || "" }).then((r) => r.panImage),
  missingMessage: (parsed) => (parsed.pan_number ? "" : "Couldn't read the PAN number clearly — please type it in below."),
  // Cleared by "Remove document". A new file also clears the Income Tax result.
  fields: ["pan_number", "pan_name", "dob", "pan_image", "pan_pending", "verification"],
  resetOnNewFile: { verification: null },
};

export const AADHAAR_CARD = {
  key: "aadhaar",
  imageField: "aadhaar_front_image",
  pendingField: "aadhaar_pending",
  parse: parseAadhaarText,
  upload: (leadId, file, panNumber) =>
    postImage(leadId, "aadhaar-image", "aadhaarImage", file, { side: "front", pan_number: panNumber || "" }).then((r) => r.aadhaarImage),
  missingMessage: (parsed) => (parsed.address ? "" : "Couldn't find the address on this file — please type it in below."),
  fields: ["aadhaar_number", "aadhaar_name", "aadhaar_dob", "address", "city", "state", "pincode", "aadhaar_front_image", "aadhaar_pending"],
  resetOnNewFile: {},
};

// Cards read before the lead was saved (or whose upload failed) wait here and
// are uploaded on Save & Continue. Files can't be kept through a page reload.
const pendingUploads = new Map(); // card key -> { imageFile, fileName }
// The original file picked for each card, so "View document" shows exactly it.
const selectedFiles = new Map(); // card key -> File

export const hasDocument = (card, data) => Boolean(data[card.imageField]?.fileName || pendingUploads.has(card.key));

// Uploads the card's image if it's still waiting; returns the updated step data.
export async function uploadPendingDocument(card, leadId, data, panNumber) {
  const pending = pendingUploads.get(card.key);
  if (!pending) return data;
  const image = await card.upload(leadId, pending.imageFile, panNumber);
  pendingUploads.delete(card.key);
  return { ...data, [card.imageField]: { ...image, fileName: pending.fileName }, [card.pendingField]: "" };
}

export function UploadCard({ title, description, chooseLabel, hint, fileName, status, error, note, uploaded, disabled, onFile, onView, onRemove }) {
  const inputRef = useRef(null);
  return (
    <div className="border-b border-slate-200 pb-6 dark:border-slate-800">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
            {title} <span className="text-rose-500">*</span>
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{description}</p>
        </div>
        <span className="shrink-0 rounded-md bg-indigo-50 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300">
          Required
        </span>
      </div>

      <div className="mt-4 flex flex-col items-center rounded-xl border-2 border-dashed border-indigo-200 bg-indigo-50/30 px-4 py-6 text-center dark:border-indigo-900/60 dark:bg-indigo-950/10">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300">
          <Upload size={18} />
        </span>
        <p className="mt-3 text-sm font-bold text-slate-900 dark:text-white">{chooseLabel}</p>
        <p className="mt-1 max-w-full truncate text-xs text-slate-500 dark:text-slate-400">{fileName || "No file chosen"}</p>

        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_ATTR}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) onFile(file);
          }}
        />
        <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => inputRef.current?.click()}
            className="rounded-lg bg-blue-700 px-5 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Browse File
          </button>
          {fileName && (
            <>
              <button type="button" onClick={onView} className="text-xs font-bold text-blue-700 hover:underline dark:text-blue-300">
                View document
              </button>
              <button type="button" disabled={disabled} onClick={onRemove} className="text-xs font-bold text-rose-600 hover:underline disabled:opacity-50">
                Remove document
              </button>
            </>
          )}
        </div>
        <p className="mt-3 text-[11px] text-slate-400">{hint}</p>
      </div>

      {status && <p className="mt-2 text-xs font-medium text-blue-600">{status}</p>}
      {!status && uploaded && <p className="mt-2 text-xs font-medium text-emerald-600">Uploaded: {uploaded}</p>}
      {!status && note && <p className="mt-2 text-xs font-medium text-amber-600">{note}</p>}
      {error && <p className="mt-2 text-xs font-medium text-rose-600">{error}</p>}
    </div>
  );
}

/**
 * Handles one card: read it with OCR and show the details straight away, then
 * upload the image (or keep it for Save & Continue when no lead is saved yet).
 * onRead(latestData) runs once the card has been read and uploaded.
 */
export function useCardUpload(card, { data, onChange, leadId, getPanNumber, onRead }) {
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  const handleFile = async (file) => {
    setError("");
    if (!ACCEPTED_TYPES.includes(file.type) && !isPdf(file)) return setError("Choose a JPG, PNG, WEBP, or PDF file.");
    if (file.size > MAX_SIZE) return setError("The file must be 5 MB or smaller.");

    let next = data;
    try {
      setStatus(isPdf(file) ? "Reading the PDF…" : "Reading the card…");
      // For a PDF, imageFile is page 1 converted to JPEG — the stored file
      // must stay an image because the KYC PDF and client app embed it.
      const { text, imageFile } = await readDocument(file, askPdfPassword);

      // ocr keeps exactly what was read (saved to the ocr_* columns),
      // separate from the editable fields the RM may correct.
      const parsed = card.parse(text);
      next = { ...data, ...parsed, ...card.resetOnNewFile, ocr: parsed, [card.imageField]: null, [card.pendingField]: file.name };
      pendingUploads.set(card.key, { imageFile, fileName: file.name });
      selectedFiles.set(card.key, file);
      onChange(next); // details show now, before the upload
      setError(card.missingMessage(parsed));

      if (!leadId) return undefined; // uploaded later, on Save & Continue

      setStatus("Uploading…");
      const image = await card.upload(leadId, imageFile, getPanNumber(next));
      pendingUploads.delete(card.key);
      next = { ...next, [card.imageField]: { ...image, fileName: file.name }, [card.pendingField]: "" };
      onChange(next);
      setStatus("");
      await onRead?.(next);
    } catch (problem) {
      const message = problem.message || "Couldn't process the file.";
      setError(next === data ? message : `${message} The details below are kept — the image will be uploaded again on Save & Continue.`);
    } finally {
      setStatus("");
    }
    return undefined;
  };

  // Opens the file the RM picked; falls back to the stored copy on the server.
  const viewDocument = () => {
    const file = selectedFiles.get(card.key);
    const stored = data[card.imageField]?.path;
    if (file) {
      const url = URL.createObjectURL(file);
      window.open(url, "_blank", "noopener");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } else if (stored) {
      window.open(apiUrl(stored), "_blank", "noopener");
    } else {
      setError("This file is no longer available on this page — upload it again to view it.");
    }
  };

  // Clears the file and every detail read from it, ready for a new upload.
  const removeDocument = () => {
    pendingUploads.delete(card.key);
    selectedFiles.delete(card.key);
    const cleared = Object.fromEntries(card.fields.map((field) => [field, ""]));
    onChange({ ...data, ...cleared, ocr: null });
    setError("");
  };

  const isPending = pendingUploads.has(card.key);
  return {
    busy: Boolean(status),
    hasDetails: Boolean(data[card.imageField]?.fileName || data.ocr),
    cardProps: {
      hint: FILE_HINT,
      // A not-yet-uploaded file only exists until the page reloads.
      fileName: data[card.imageField]?.fileName || (isPending ? data[card.pendingField] : ""),
      status,
      error,
      note: isPending && data[card.pendingField] ? `Read: ${data[card.pendingField]} — the image will be uploaded when you click Save & Continue.` : "",
      uploaded: data[card.imageField]?.fileName,
      disabled: Boolean(status),
      onFile: handleFile,
      onView: viewDocument,
      onRemove: removeDocument,
    },
  };
}
