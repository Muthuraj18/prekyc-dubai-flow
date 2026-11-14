import React from "react";
import { StepShell, TextField } from "../formFields";

export default function Step1LeadEntry({ data, onChange }) {
  const set = (field) => (value) => onChange({ ...data, [field]: value });
  const mobileNumber = data.mobile_number || "";
  const email = data.email || "";
  const clientName = data.client_name || "";
  const mobileIsValid = /^\d{10}$/.test(mobileNumber);
  const emailIsValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const clientNameIsValid = clientName.trim() !== "" && !/\d/.test(clientName);

  return (
    <StepShell
      title="New Lead"
      subtitle="Mobile, email, and name are checked against existing clients and applications before anything else can proceed."
    >
      <div>
        <TextField
          label="Mobile Number"
          required
          value={mobileNumber}
          onChange={(value) => set("mobile_number")(value.replace(/\D/g, "").slice(0, 10))}
          placeholder="10-digit mobile"
          inputMode="numeric"
          pattern="[0-9]{10}"
          maxLength={10}
        />
        {mobileNumber && !mobileIsValid && <p className="mt-1 text-xs text-rose-600">Mobile number must contain exactly 10 digits.</p>}
      </div>
      <div>
        <TextField label="Email" required type="email" value={email} onChange={set("email")} placeholder="name@example.com" />
        {email && !emailIsValid && <p className="mt-1 text-xs text-rose-600">Enter a valid email address.</p>}
      </div>
      <div className="sm:col-span-2">
        <TextField label="Client Name" required value={clientName} onChange={set("client_name")} placeholder="Full name as on PAN" />
        {clientName && !clientNameIsValid && <p className="mt-1 text-xs text-rose-600">Client name must not contain numbers.</p>}
      </div>
    </StepShell>
  );
}
