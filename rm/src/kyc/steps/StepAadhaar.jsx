import React from "react";
import { StepShell, TextField } from "../formFields";
import { AADHAAR_CARD, hasDocument, UploadCard, useCardUpload } from "./documentUpload";

// Returns the first problem with this step, or "" when it's complete.
export function aadhaarStepError(data = {}) {
  if (!hasDocument(AADHAAR_CARD, data)) return "Upload the Aadhaar card.";
  if (!/^[2-9]\d{11}$/.test(data.aadhaar_number || "")) return "Enter a valid 12-digit Aadhaar number.";
  if (!data.aadhaar_name?.trim() || /\d/.test(data.aadhaar_name)) return "Enter the name as printed on the Aadhaar card.";
  if (!data.address?.trim()) return "Enter the address from the Aadhaar card.";
  if (!data.city?.trim()) return "Enter the city.";
  if (!data.state?.trim()) return "Enter the state.";
  if (!/^\d{6}$/.test(data.pincode || "")) return "Enter a valid 6-digit pincode.";
  return "";
}

export default function StepAadhaar({ data, onChange, allData }) {
  const { hasDetails, cardProps } = useCardUpload(AADHAAR_CARD, {
    data,
    onChange,
    leadId: allData?.lead?.databaseId,
    getPanNumber: () => allData?.panIdentity?.pan_number,
  });

  const set = (field, transform = (value) => value) => (value) => onChange({ ...data, [field]: transform(value) });

  return (
    <StepShell
      title="Aadhaar Details"
      subtitle="Upload the client's Aadhaar card. Details are read automatically — check them and correct anything that's wrong before continuing."
    >
      <div className="sm:col-span-2">
        <UploadCard
          {...cardProps}
          title="Upload Aadhaar card"
          description="One file showing the name, date of birth, Aadhaar number and address — e.g. the e-Aadhaar PDF or a photo of both sides together."
          chooseLabel="Choose Aadhaar Card"
        />
      </div>

      {hasDetails && (
        <>
          <TextField label="Aadhaar Number" required value={data.aadhaar_number} onChange={set("aadhaar_number", (v) => v.replace(/\D/g, "").slice(0, 12))} inputMode="numeric" maxLength={12} />
          <TextField label="Date of Birth (as on Aadhaar)" type="date" value={data.aadhaar_dob} onChange={set("aadhaar_dob")} />
          <TextField label="Name (as on Aadhaar)" required full value={data.aadhaar_name} onChange={set("aadhaar_name", (v) => v.toUpperCase())} />
          <TextField label="Address" required full value={data.address} onChange={set("address")} placeholder="House, street, area" />
          <TextField label="City" required value={data.city} onChange={set("city")} />
          <TextField label="State" required value={data.state} onChange={set("state")} />
          <TextField label="Pincode" required value={data.pincode} onChange={set("pincode", (v) => v.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" maxLength={6} />
        </>
      )}
    </StepShell>
  );
}
