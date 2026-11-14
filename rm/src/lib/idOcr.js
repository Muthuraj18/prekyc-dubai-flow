// In-browser OCR for PAN and Aadhaar card images (Tesseract.js). The first
// run downloads the OCR engine + English language data (a few MB) from the
// jsDelivr CDN; later runs reuse the cached worker.
//
// OCR on photographed ID cards is best-effort — every value parsed here is
// shown to the RM in an editable field to check and correct before saving.
import { createWorker } from "tesseract.js";

let workerPromise = null;

function getWorker() {
  if (!workerPromise) {
    workerPromise = createWorker("eng").catch((error) => {
      workerPromise = null;
      throw error;
    });
  }
  return workerPromise;
}

// A row of the card can hold unrelated things side by side — on a PAN card
// the QR code sits right of the name, and OCR reads its pattern as words on
// the same line ("MUTHURAJ M Rs olesialy"). So split each line wherever
// there's a wide horizontal gap, and when a line was split, drop the pieces
// OCR had almost no confidence in.
const GAP_FACTOR = 3; // gap wider than 3× the word height = separate piece
const MIN_PIECE_CONFIDENCE = 30;

export function textFromOcr(data) {
  if (!data.lines?.length) return data.text || "";
  const output = [];
  for (const line of data.lines) {
    const pieces = [];
    let previous = null;
    for (const word of line.words || []) {
      if (!word.text?.trim()) continue;
      const gap = previous ? word.bbox.x0 - previous.bbox.x1 : 0;
      if (!previous || gap > GAP_FACTOR * (previous.bbox.y1 - previous.bbox.y0)) pieces.push([]);
      pieces[pieces.length - 1].push(word);
      previous = word;
    }
    const kept = pieces.length > 1 ? pieces.filter((piece) => Math.max(...piece.map((w) => w.confidence)) >= MIN_PIECE_CONFIDENCE) : pieces;
    kept.forEach((piece) => output.push(piece.map((w) => w.text).join(" ")));
  }
  return output.join("\n");
}

export async function recognizeText(image) {
  const worker = await getWorker();
  const { data } = await worker.recognize(image);
  return textFromOcr(data);
}

/* --------------------------------- PDFs --------------------------------- */

export const isPdf = (file) => file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");

// pdf.js is only loaded the first time a PDF is chosen.
let pdfjsPromise = null;
function getPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([
      import("pdfjs-dist"),
      import("pdfjs-dist/build/pdf.worker.min.mjs?url"),
    ]).then(([pdfjs, worker]) => {
      pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

// Opens a PDF, asking for the password when it's protected (e-Aadhaar PDFs
// are). askPassword(isRetry) returns the password, or null to cancel.
async function openPdf(file, askPassword) {
  const pdfjs = await getPdfjs();
  const bytes = new Uint8Array(await file.arrayBuffer());
  let password;
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await pdfjs.getDocument({ data: bytes.slice(), password }).promise;
    } catch (error) {
      if (error?.name !== "PasswordException") throw new Error("Couldn't open this PDF. Try a different file or an image.");
      password = await askPassword(attempt > 0);
      if (password == null) throw new Error("The PDF is password-protected — a password is needed to read it.");
    }
  }
}

async function pageText(page) {
  const content = await page.getTextContent();
  return content.items.map((item) => item.str + (item.hasEOL ? "\n" : " ")).join("");
}

async function renderPage(page, scale = 2) {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext("2d");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: context, viewport }).promise;
  return canvas;
}

/**
 * Reads a PAN/Aadhaar upload (image or PDF) and returns
 *   { text, imageFile }
 * text — the document's text (PDF text layer when it has one, OCR otherwise)
 * imageFile — what to upload/store: the image itself, or page 1 of the PDF
 *   as a JPEG (the KYC PDF and client app embed this file as an image).
 */
export async function readDocument(file, askPassword) {
  if (!isPdf(file)) return { text: await recognizeText(file), imageFile: file };

  const pdf = await openPdf(file, askPassword);
  try {
    const firstPage = await pdf.getPage(1);
    const canvas = await renderPage(firstPage);

    // e-PAN / e-Aadhaar PDFs carry real text; scanned PDFs need OCR.
    let text = "";
    for (let number = 1; number <= Math.min(pdf.numPages, 2); number += 1) {
      text += `${await pageText(number === 1 ? firstPage : await pdf.getPage(number))}\n`;
    }
    if (text.replace(/\s/g, "").length < 30) text = await recognizeText(canvas);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.9));
    const imageFile = new File([blob], file.name.replace(/\.pdf$/i, "") + ".jpg", { type: "image/jpeg" });
    return { text, imageFile };
  } finally {
    pdf.destroy();
  }
}

const toLines = (text) =>
  text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);

// dd/mm/yyyy (or - / .) -> yyyy-mm-dd for <input type="date">.
function findDob(text) {
  const match = /(\d{2})\s*[/\-.]\s*(\d{2})\s*[/\-.]\s*(\d{4})/.exec(text);
  if (!match) return "";
  const [, dd, mm, yyyy] = match;
  if (Number(mm) < 1 || Number(mm) > 12 || Number(dd) < 1 || Number(dd) > 31) return "";
  return `${yyyy}-${mm}-${dd}`;
}

const cleanName = (line) =>
  line
    .replace(/[^A-Za-z .]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase();

const looksLikeName = (line) => {
  const name = cleanName(line);
  return name.length >= 3 && /^[A-Z][A-Z .]+$/.test(name) && name.split(" ").some((word) => word.length >= 2);
};

/* ------------------------------- PAN card ------------------------------- */

const PAN_NOISE = /INCOME|TAX|DEPARTMENT|GOVT|GOVERNMENT|INDIA|PERMANENT|ACCOUNT|NUMBER|CARD|SIGNATURE|FATHER|BIRTH|DATE/i;

// OCR often mixes up letters and digits; repair them by PAN position
// (AAAAA9999A) before matching.
function findPan(text) {
  const toDigit = { O: "0", Q: "0", D: "0", I: "1", L: "1", Z: "2", S: "5", B: "8", G: "6" };
  const toLetter = { 0: "O", 1: "I", 2: "Z", 5: "S", 8: "B", 6: "G" };
  const tokens = text.toUpperCase().replace(/[^A-Z0-9\s]/g, "").split(/\s+/);
  for (const token of tokens) {
    if (token.length !== 10) continue;
    const fixed = token
      .split("")
      .map((ch, i) => (i >= 5 && i <= 8 ? toDigit[ch] || ch : toLetter[ch] || ch))
      .join("");
    if (/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(fixed)) return fixed;
  }
  return "";
}

export function parsePanText(text) {
  const lines = toLines(text);
  let name = "";

  // New-format PAN: a "Name" label with the value on the next line.
  const labelIndex = lines.findIndex((line) => /\bname\b/i.test(line) && !/father/i.test(line));
  if (labelIndex >= 0) {
    const next = lines.slice(labelIndex + 1).find((line) => looksLikeName(line) && !PAN_NOISE.test(line));
    if (next) name = cleanName(next);
  }
  // Old-format PAN: the first all-caps name line under the header.
  if (!name) {
    const candidate = lines.find((line) => looksLikeName(line) && !PAN_NOISE.test(line) && line === line.toUpperCase());
    if (candidate) name = cleanName(candidate);
  }

  return { pan_number: findPan(text), pan_name: name, dob: findDob(text) };
}

/* ----------------------------- Aadhaar card ----------------------------- */

const STATES = [
  "Andaman and Nicobar Islands", "Andhra Pradesh", "Arunachal Pradesh", "Assam", "Bihar", "Chandigarh",
  "Chhattisgarh", "Dadra and Nagar Haveli and Daman and Diu", "Delhi", "Goa", "Gujarat", "Haryana",
  "Himachal Pradesh", "Jammu and Kashmir", "Jharkhand", "Karnataka", "Kerala", "Ladakh", "Lakshadweep",
  "Madhya Pradesh", "Maharashtra", "Manipur", "Meghalaya", "Mizoram", "Nagaland", "Odisha", "Puducherry",
  "Punjab", "Rajasthan", "Sikkim", "Tamil Nadu", "Telangana", "Tripura", "Uttar Pradesh", "Uttarakhand",
  "West Bengal",
];

const AADHAAR_NOISE = /GOVERNMENT|INDIA|AADHAAR|UNIQUE|IDENTIFICATION|AUTHORITY|DOB|BIRTH|MALE|FEMALE|ADDRESS|VID|ENROL/i;

function findAadhaarNumber(text) {
  // 12 digits in 4-4-4 groups; skip the 16-digit VID.
  const cleaned = text.replace(/[oO]/g, "0");
  const regex = /(?<!\d[ ]?)(\d{4})[ ]?(\d{4})[ ]?(\d{4})(?![ ]?\d)/g;
  let match;
  while ((match = regex.exec(cleaned))) {
    const number = match[1] + match[2] + match[3];
    if (!/^[01]/.test(number)) return number; // Aadhaar never starts with 0 or 1
  }
  return "";
}

// Labelled parts of an Aadhaar address ("VTC: …", "District: …", "PIN Code: …").
const ADDRESS_LABEL = /^(vtc|po|p\.o\.?|post|sub\s*district|district|dist|state|pin\s*code|pincode|pin)\b\s*[:.\-]?\s*/i;
// Lines that follow the address block on the Aadhaar letter.
const ADDRESS_STOP = /^(mobile|mob\b|email|e-mail|signature|digitally|your aadhaar|vid\b|enrol)/i;
const EMPTY_ADDRESS = { address: "", city: "", state: "", pincode: "" };

// Regional-language lines (Tamil, Hindi, …) come out of the English OCR
// model as stray symbols — keep only lines that are mostly Latin text.
const mostlyLatin = (line) => {
  const all = line.replace(/[^\p{L}\p{N}]/gu, "");
  const latin = line.replace(/[^A-Za-z0-9]/g, "");
  return latin.length >= 2 && latin.length / Math.max(all.length, 1) >= 0.6;
};

function findAddressBlock(lines, name) {
  // 1) Card back / e-Aadhaar: an explicit "Address:" label.
  const labelIndex = lines.findIndex((line) => /\baddress\b/i.test(line));
  if (labelIndex >= 0) {
    const block = lines.slice(labelIndex);
    block[0] = block[0].replace(/^.*?address\s*[:\-]?\s*/i, "");
    return block;
  }
  // 2) Aadhaar letter: "To / <name> / S/O: … / … / PIN Code: …" — start at
  //    the S/O, C/O, D/O or W/O line, else after "To" and the name line.
  const relationIndex = lines.findIndex((line) => /^[SCDW]\s*[/\\|lI1]?\s*O\s*[:.\-]/i.test(line));
  if (relationIndex >= 0) return lines.slice(relationIndex);
  const toIndex = lines.findIndex((line) => /^to[\s:,]*$/i.test(line));
  if (toIndex >= 0) {
    // Skip the name lines (regional script + English) that follow "To".
    const after = lines.slice(toIndex + 1, toIndex + 4);
    const nameAt = name ? after.findIndex((line) => cleanName(line) === name) : -1;
    return nameAt >= 0 ? lines.slice(toIndex + 2 + nameAt) : lines.slice(toIndex + 1).filter(mostlyLatin).slice(1);
  }
  // 3) Front of the card only — there is no address to read.
  return null;
}

function splitAddress(lines, name = "") {
  let block = findAddressBlock(lines, name);
  if (!block) return EMPTY_ADDRESS;

  // The block ends at the pincode line, or just before "Mobile:" / signature text.
  const pinIndex = block.findIndex((line) => /pin\s*code|\b\d{3}\s?\d{3}\b/i.test(line));
  const stopIndex = block.findIndex((line, i) => i > 0 && ADDRESS_STOP.test(line));
  if (pinIndex >= 0 && (stopIndex < 0 || pinIndex < stopIndex)) block = block.slice(0, pinIndex + 1);
  else if (stopIndex >= 0) block = block.slice(0, stopIndex);
  block = block.filter(mostlyLatin);
  if (!block.length) return EMPTY_ADDRESS;

  const joined = block.join(", ").replace(/\s+/g, " ").replace(/\s*,(\s*,)+/g, ",");
  // Strip OCR noise from the card edges (stray { } | [ ] quotes) and drop
  // fragments with no letters or digits left.
  const parts = joined
    .split(",")
    .map((part) =>
      part
        .replace(/[{}|[\]'"‘’“”`~^_]/g, "")
        .replace(/^[^A-Za-z0-9]+/, "")
        .replace(/[-–\s]+$/, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((part) => /[A-Za-z0-9]/.test(part));
  const labelled = (pattern) => {
    const part = parts.find((item) => pattern.test(item));
    return part ? part.replace(ADDRESS_LABEL, "").replace(/[,.;]+$/, "").trim() : "";
  };

  const pinLabel = labelled(/^pin\s*(code)?\b/i).replace(/\D/g, "");
  const pinMatch = /\b(\d{3})\s?(\d{3})\b/.exec(joined);
  const pincode = /^\d{6}$/.test(pinLabel) ? pinLabel : pinMatch ? pinMatch[1] + pinMatch[2] : "";

  const stateText = labelled(/^state\b/i) || joined;
  const state = STATES.find((name) => new RegExp(`\\b${name.replace(/ /g, "\\s+")}\\b`, "i").test(stateText)) || "";

  // Street = every part that isn't a labelled part, the state or the pincode.
  const isStateOrPin = (part) =>
    (state && part.toLowerCase().includes(state.toLowerCase())) || /^\d{3}\s?\d{3}$/.test(part) || /^india$/i.test(part);
  const street = parts.filter((part) => !ADDRESS_LABEL.test(part) && !isStateOrPin(part));

  // City: District, then VTC, else the last street part before the state.
  const city = labelled(/^dist(rict)?\b/i) || labelled(/^vtc\b/i) || street[street.length - 1] || "";

  return { address: street.join(", "), city, state, pincode };
}

export function parseAadhaarText(text) {
  const lines = toLines(text);
  const dob = findDob(text);

  // Name: the English line right above the DOB / Year of Birth line.
  let name = "";
  const dobIndex = lines.findIndex((line) => /(dob|birth|\d{2}[/\-.]\d{2}[/\-.]\d{4})/i.test(line));
  for (let i = dobIndex - 1; i >= 0 && i >= dobIndex - 3; i -= 1) {
    if (looksLikeName(lines[i]) && !AADHAAR_NOISE.test(lines[i])) {
      name = cleanName(lines[i]);
      break;
    }
  }

  return { aadhaar_number: findAadhaarNumber(text), aadhaar_name: name, aadhaar_dob: dob, ...splitAddress(lines, name) };
}
