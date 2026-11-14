import React, { useEffect, useState } from "react";
import { StepShell, TextField } from "../formFields";
import { apiUrl } from "../../lib/apiBase";
import { hasDocument, PAN_CARD, UploadCard, useCardUpload } from "./documentUpload";

const PAN_PATTERN = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

export function isAdult(dob) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob || "");
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const birth = new Date(year, month - 1, day);
  if (birth.getMonth() !== month - 1 || birth > new Date()) return false;
  const cutoff = new Date();
  cutoff.setFullYear(cutoff.getFullYear() - 18);
  return birth <= cutoff;
}

const canCheck = (details) => PAN_PATTERN.test(details.pan_number || "") && isAdult(details.dob);

// Returns the first problem with this step, or "" when it's complete.
export function panStepError(data = {}) {
  if (!hasDocument(PAN_CARD, data)) return "Upload the PAN card.";
  if (!PAN_PATTERN.test(data.pan_number || "")) return "Enter a valid PAN number (e.g. ABCDE1234F).";
  if (!data.pan_name?.trim() || /\d/.test(data.pan_name)) return "Enter the name as printed on the PAN card.";
  if (!isAdult(data.dob)) return "Enter a valid date of birth — the applicant must be at least 18 years old.";
  if (data.verification?.pan_number !== data.pan_number) return "Check this PAN with Income Tax before continuing.";
  if (!data.verification.aadhaarLinked) return "PAN and Aadhaar are not linked. Link Aadhaar with PAN before proceeding.";
  return "";
}

// Each Income Tax lookup is a paid API call, so the automatic check runs once
// per lead + PAN; "Check with Income Tax" can always re-run it by hand.
let lastAutoCheck = "";

export default function Step2PanIdentity({ data, onChange, allData }) {
  const leadId = allData?.lead?.databaseId;
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState("");

  const checkIncomeTax = async (details) => {
    setCheckError("");
    if (!leadId) return setCheckError("Save the lead in Step 1 before checking with Income Tax.");
    if (!PAN_PATTERN.test(details.pan_number || "")) return setCheckError("Enter a valid PAN number first.");
    if (!isAdult(details.dob)) return setCheckError("Enter a valid date of birth — the applicant must be at least 18 years old.");

    setChecking(true);
    try {
      const response = await fetch(apiUrl(`/api/kyc/leads/${leadId}/pan/verify`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pan_number: details.pan_number, dob: details.dob }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (result.code === "ACCOUNT_EXISTS") window.alert("Account already exists for this PAN.");
        throw new Error(result.debug?.details || result.message || "PAN verification failed.");
      }
      onChange({ ...details, verification: { pan_number: result.pan_number, itr: result.itr, aadhaarLinked: result.aadhaarLinked } });
    } catch (error) {
      setCheckError(error.message || "PAN verification failed.");
    } finally {
      setChecking(false);
    }
    return undefined;
  };

  const { busy, hasDetails, cardProps } = useCardUpload(PAN_CARD, {
    data,
    onChange,
    leadId,
    getPanNumber: (details) => details.pan_number,
    onRead: (details) => {
      if (!canCheck(details)) return undefined;
      lastAutoCheck = `${leadId}:${details.pan_number}`;
      return checkIncomeTax(details);
    },
  });

  // Details read before the lead was saved get checked on returning here.
  useEffect(() => {
    const key = `${leadId}:${data.pan_number}`;
    if (!leadId || !data.ocr || data.verification || !canCheck(data) || lastAutoCheck === key) return;
    lastAutoCheck = key;
    checkIncomeTax(data);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadId]);

  const set = (field, transform = (value) => value) => (value) => onChange({ ...data, [field]: transform(value) });
  const locked = busy || checking;
  const verification = data.verification?.pan_number === data.pan_number ? data.verification : null;

  return (
    <StepShell
      title="PAN Verification"
      subtitle="Upload the client's PAN card. Details are read automatically and checked with Income Tax — correct anything that's wrong before continuing."
    >
      <div className="sm:col-span-2">
        <UploadCard
          {...cardProps}
          title="Upload PAN card"
          description="Upload a clear copy showing the photograph, PAN number, name and date of birth."
          chooseLabel="Choose PAN Card"
        />
      </div>

      {hasDetails && (
        <>
          <TextField
            label="PAN Number"
            required
            disabled={locked}
            value={data.pan_number}
            onChange={(value) => onChange({ ...data, pan_number: value.toUpperCase().replace(/[^A-Z0-9]/g, ""), verification: null })}
            placeholder="ABCDE1234F"
            maxLength={10}
          />
          <TextField label="Date of Birth" required type="date" disabled={locked} value={data.dob} onChange={set("dob")} />
          <TextField label="Name (as on PAN)" required full disabled={locked} value={data.pan_name} onChange={set("pan_name", (v) => v.toUpperCase())} />

          <div className="sm:col-span-2 rounded-xl border border-blue-200 bg-blue-50 p-4 dark:border-blue-900/60 dark:bg-blue-950/30">
            <p className="text-xs font-bold uppercase tracking-wide text-blue-700 dark:text-blue-300">Income Tax Check</p>

            {verification && (
              <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">ITR Name</dt>
                  <dd className="text-sm font-bold text-slate-900 dark:text-white">{verification.itr?.full_name}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500 dark:text-slate-400">Aadhaar-PAN Link Status</dt>
                  <dd className={`text-sm font-bold ${verification.aadhaarLinked ? "text-emerald-600" : "text-rose-600"}`}>
                    {verification.aadhaarLinked ? "Linked" : "Not linked"}
                  </dd>
                </div>
              </dl>
            )}
            {verification && !verification.aadhaarLinked && (
              <p className="mt-3 text-xs font-semibold text-rose-600">
                PAN and Aadhaar are not linked. Link Aadhaar with PAN before proceeding. You cannot continue to the next step.
              </p>
            )}

            <button
              type="button"
              onClick={() => checkIncomeTax(data)}
              disabled={locked}
              className="mt-3 rounded-lg border border-blue-600 px-4 py-2 text-xs font-bold text-blue-700 hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50 dark:text-blue-300"
            >
              {checking ? "Checking…" : verification ? "Check again" : "Check with Income Tax"}
            </button>
            {checkError && <p className="mt-2 text-xs font-medium text-rose-600">{checkError}</p>}
          </div>
        </>
      )}
    </StepShell>
  );
}
