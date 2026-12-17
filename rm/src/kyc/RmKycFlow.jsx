import React, { useEffect, useRef, useState } from "react";
import { ChevronRight, Save } from "lucide-react";
import { apiUrl } from "../lib/apiBase";

import Step1LeadEntry from "./steps/Step1LeadEntry";
import Step2PanIdentity, { panStepError } from "./steps/Step2PanIdentity";
import StepAadhaar, { aadhaarStepError } from "./steps/StepAadhaar";
import { AADHAAR_CARD, PAN_CARD, uploadPendingDocument } from "./steps/documentUpload";
import Step3Bank from "./steps/Step3Bank";
import Step4Personal from "./steps/Step4Personal";
import Step5Nominee, {
  MIN_NOMINEE_AGE,
  calculateAge,
  isFutureDate,
} from "./steps/Step5Nominee";
import Step6Scheme from "./steps/Step6Scheme";
import Step7Signature from "./steps/Step7Signature";
import Step8Review from "./steps/Step8Review";

const STORAGE_KEY = "rmKycDraft";

// The RM Dashboard opens a saved application with "#resume=<signed token>".
const readResumeToken = () => new URLSearchParams(window.location.hash.slice(1)).get("resume");

const STEPS = [
  {
    key: "lead",
    label: "Lead",
    Component: Step1LeadEntry,
  },
  {
    key: "panIdentity",
    label: "PAN",
    Component: Step2PanIdentity,
  },
  {
    key: "aadhaar",
    label: "Aadhaar",
    Component: StepAadhaar,
  },
  {
    key: "bank",
    label: "Bank",
    Component: Step3Bank,
  },
  {
    key: "personal",
    label: "Personal",
    Component: Step4Personal,
  },
  {
    key: "nominee",
    label: "Nominee",
    Component: Step5Nominee,
  },
  {
    key: "scheme",
    label: "Scheme",
    Component: Step6Scheme,
  },
  {
    key: "signature",
    label: "Signature",
    Component: Step7Signature,
  },
  {
    key: "review",
    label: "Review & Send",
    Component: Step8Review,
  },
];

function emptyData() {
  return {
    leadId: `LEAD-${Date.now()}`,

    lead: {},

    panIdentity: {},

    aadhaar: {},

    bank: {},

    personal: {
      father_name: "",
      mother_name: "",
      gender: "",
      marital_status: "",
      education: "",
      annual_income: "",
      trading_experience: "",
      occupation: "",
      net_worth: "",
      running_account_authorization: "",

      aadhaar_address: "",

      politically_exposed: "No",

      citizen_of_india: "Yes",

      country_of_birth: "IN",

      ddpi: "Yes",

      income_declaration_accepted: false,

      rights_accepted: false,

      standing_instructions: {
        depository_credit_instruction: "Yes",

        pledge_instruction: "Yes",

        account_statement_requirement: "Monthly",

        electronic_transaction_statement: "Yes",

        share_email_with_rta: "Yes",

        annual_report_preference: "Electronic",

        dividend_interest_ecs: "Yes",

        contract_note_preference: "Electronic",

        trust_facility_instruction: "No",

        dis_at_account_opening: "No",
      },
    },

    nominee: {
      nominees: [],
    },

    scheme: {},

    signature: {},
  };
}

export default function RmKycFlow() {
  const [resumeToken] = useState(readResumeToken);
  const [resumeStatus, setResumeStatus] = useState(resumeToken ? "loading" : "");
  const [resumeError, setResumeError] = useState("");

  const [data, setData] = useState(() => {
    // A reload on a step page (/panIdentity, /bank, …) resumes the draft
    // saved in localStorage — including the saved lead — so the RM doesn't
    // have to redo Step 1. Opening the app at "/" starts a fresh KYC.
    // (Uploaded files themselves can't survive a reload; anything not yet
    // uploaded has to be chosen again.)
    const pathKey = window.location.pathname.replace(/^\/+/, "");
    const onStepPage = STEPS.some((item) => item.key === pathKey);

    if (onStepPage) {
      try {
        const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
        if (stored?.lead) {
          const { savedAt, ...draft } = stored;
          return { ...emptyData(), ...draft };
        }
      } catch {
        // Corrupt/unreadable draft — fall through to a fresh one.
      }
    }

    return emptyData();
  });

  const [stepIndex, setStepIndex] = useState(() => {
    // The step name lives in the URL path (e.g. /personal, /bank) so each
    // step is a bookmarkable/refreshable link. `?step=...` is a separate,
    // older mechanism used only for the one-time handoff back from the
    // Income Tax result page (see the sync effect below) — checked
    // second, so a path already naming a step always wins.
    const pathKey = window.location.pathname.replace(/^\/+/, "");
    const pathIndex = STEPS.findIndex((item) => item.key === pathKey);
    if (pathIndex >= 0) return pathIndex;

    const requestedStep = new URLSearchParams(
      window.location.search,
    ).get("step");

    const index = STEPS.findIndex(
      (item) => item.key === requestedStep,
    );

    return index >= 0 ? index : 0;
  });

  // Load the saved application and go straight to Review & Send.
  useEffect(() => {
    if (!resumeToken) return;
    let cancelled = false;

    fetch(apiUrl("/api/kyc/resume"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: resumeToken }),
    })
      .then(async (response) => {
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.draft) throw new Error(result.message || "Unable to open this application.");
        if (cancelled) return;
        const empty = emptyData();
        setData({
          ...empty,
          ...result.draft,
          personal: { ...empty.personal, ...result.draft.personal },
          resumed: true,
        });
        setStepIndex(STEPS.length - 1);
        setResumeStatus("");
      })
      .catch((error) => {
        if (cancelled) return;
        setResumeError(error.message);
        setResumeStatus("error");
      });

    return () => {
      cancelled = true;
    };
  }, [resumeToken]);

  const [saveMessage, setSaveMessage] = useState("");
  const [saveError, setSaveError] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const hasSyncedInitialUrl = useRef(false);

  // Keep the URL's pathname in sync with the current step (and drop the
  // one-time `?step=...&leadId=...` handoff query string once it's been
  // read into state above — a later refresh has nothing left to resume
  // from that way, and genuinely starts fresh instead of restoring the
  // same draft every time). The very first sync replaces so it doesn't add
  // an extra back-button hop; every step change after that pushes a real
  // history entry so browser back/forward moves between steps.
  useEffect(() => {
    if (resumeStatus) return;
    const target = `/${STEPS[stepIndex].key}`;
    if (window.location.pathname === target && !window.location.search && !window.location.hash) {
      hasSyncedInitialUrl.current = true;
      return;
    }
    if (hasSyncedInitialUrl.current) {
      window.history.pushState(null, "", target);
    } else {
      window.history.replaceState(null, "", target);
      hasSyncedInitialUrl.current = true;
    }
  }, [stepIndex, resumeStatus]);

  // Browser back/forward between steps.
  useEffect(() => {
    const onPopState = () => {
      const pathKey = window.location.pathname.replace(/^\/+/, "");
      const index = STEPS.findIndex((item) => item.key === pathKey);
      if (index >= 0) setStepIndex(index);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!saveMessage) return;

    const timer = setTimeout(() => {
      setSaveMessage("");
    }, 2000);

    return () => clearTimeout(timer);
  }, [saveMessage]);

  // Keep the draft in localStorage in sync with every in-memory change, not
  // just the explicit "Save & Continue" checkpoints. PAN & Identity (and the
  // DigiLocker route) hard-navigate away via window.location.assign to show
  // the Income Tax result page, which tears down this component and
  // its React state entirely — anything not already in localStorage at that
  // point was lost, which is why Lead and PAN & Identity details went
  // missing by the time the flow came back on Bank/Review.
  useEffect(() => {
    if (resumeStatus) return;
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...data,
        savedAt: new Date().toISOString(),
      }),
    );
  }, [data, resumeStatus]);

  // A resumed application holds only what Review & Send shows, so the earlier
  // steps stay closed rather than saving blanks over the stored details.
  const shownIndex = data.resumed ? STEPS.length - 1 : stepIndex;
  const step = STEPS[shownIndex];

  const isFirst = shownIndex === 0;
  const isLast = shownIndex === STEPS.length - 1;


  const updateStepData = (stepKey) => (value) => {
    setData((previous) => ({
      ...previous,
      [stepKey]: value,
    }));
  };

  const persist = (message) => {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...data,
        savedAt: new Date().toISOString(),
      }),
    );

    setSaveMessage(message);
  };

  const handleNext = () => {
    if (!isLast) {
      setStepIndex((currentIndex) => currentIndex + 1);
    }
  };

  const saveLead = async () => {
    const response = await fetch(apiUrl("/api/kyc/leads"), {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify(data.lead),
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
      const debugMessage = result.debug
        ? ` [${result.debug.code}: ${result.debug.details}]`
        : "";

      throw new Error(
        `${result.message || "Unable to save the lead."}${debugMessage}`,
      );
    }

    return result.lead;
  };

  const handleSaveAndContinue = async () => {
    setSaveError("");

    /* =========================================
       PAN & IDENTITY VALIDATION
    ========================================= */

    if (step.key === "panIdentity" || step.key === "aadhaar") {
      const isPan = step.key === "panIdentity";

      if (!data.lead.databaseId) {
        // No saved lead yet — take the RM to Step 1. Saving it moves on to
        // the next step, with the details already read (and chosen files) kept.
        setStepIndex(0);
        setSaveError(
          "Save the client's lead first: enter the mobile, email and name and click Save & Continue.",
        );
        return;
      }

      const problem = isPan ? panStepError(data.panIdentity) : aadhaarStepError(data.aadhaar);
      if (problem) {
        setSaveError(problem);
        return;
      }

      setIsSaving(true);

      try {
        // Upload the card image if it was read before the lead was saved.
        const saved = await uploadPendingDocument(
          isPan ? PAN_CARD : AADHAAR_CARD,
          data.lead.databaseId,
          data[step.key],
          data.panIdentity.pan_number,
        );
        setData((previous) => ({ ...previous, [step.key]: saved }));

        const body = isPan
          ? { pan_number: saved.pan_number, pan_name: saved.pan_name, dob: saved.dob, ocr: saved.ocr }
          : {
              aadhaar_number: saved.aadhaar_number,
              aadhaar_name: saved.aadhaar_name,
              aadhaar_dob: saved.aadhaar_dob,
              address: saved.address,
              city: saved.city,
              state: saved.state,
              pincode: saved.pincode,
              ocr: saved.ocr,
            };

        const response = await fetch(
          apiUrl(`/api/kyc/leads/${data.lead.databaseId}/${isPan ? "pan" : "aadhaar"}`),
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          },
        );

        const result = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(result.debug?.details || result.message || "Unable to save these details.");
        }

        const updatedData = { ...data, [step.key]: saved };

        if (!isPan) {
          // Pre-fill the Personal step's permanent address from the Aadhaar.
          const fullAddress = [saved.address, saved.city, saved.state, saved.pincode].filter(Boolean).join(", ");
          updatedData.personal = {
            ...data.personal,
            aadhaar_address: data.personal.aadhaar_address || fullAddress,
          };
        }

        setData(updatedData);

        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({ ...updatedData, savedAt: new Date().toISOString() }),
        );

        setSaveMessage(isPan ? "PAN details saved" : "Aadhaar details saved");

        handleNext();
      } catch (error) {
        setSaveError(error.message);
      } finally {
        setIsSaving(false);
      }

      return;
    }

    /* =========================================
       BANK VALIDATION
    ========================================= */

    if (step.key === "bank") {
      if (
        !data.bank.account_number ||
        !data.bank.confirm_account_number
      ) {
        setSaveError(
          "Enter and confirm the bank account number.",
        );
        return;
      }

      if (
        data.bank.account_number !==
        data.bank.confirm_account_number
      ) {
        setSaveError("Account number does not match.");
        return;
      }

      if (!data.lead.databaseId) {
        setSaveError(
          "Lead ID is missing. Save Step 1 before verifying bank details.",
        );
        return;
      }

      setIsSaving(true);

      try {
        const response = await fetch(
          apiUrl(`/api/kyc/leads/${data.lead.databaseId}/bank/verify-and-save`),
          {
            method: "POST",

            headers: {
              "Content-Type": "application/json",
            },

            body: JSON.stringify(data.bank),
          },
        );

        const result = await response.json().catch(() => ({}));

        if (!response.ok || !result.verified) {
          throw new Error(
            result.message ||
              "Bank account verification failed.",
          );
        }

        const updatedData = {
          ...data,

          bank: {
            ...data.bank,
            ...result.bank,
            bank_verified: true,
            verification: result.verification,
          },
        };

        setData(updatedData);

        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            ...updatedData,
            savedAt: new Date().toISOString(),
          }),
        );

        setSaveMessage(
          "Bank account verified and saved",
        );

        handleNext();
      } catch (error) {
        setSaveError(error.message);
      } finally {
        setIsSaving(false);
      }

      return;
    }

    /* =========================================
       PERSONAL DETAILS VALIDATION
    ========================================= */

    if (step.key === "personal") {
      const personal = data.personal || {};

      // Father Name validation
      if (!personal.father_name?.trim()) {
        setSaveError("Please enter Father's Name.");
        return;
      }

      // Mother Name validation
      if (!personal.mother_name?.trim()) {
        setSaveError("Please enter Mother's Name.");
        return;
      }

      // Names should not contain numbers
      if (
        /\d/.test(personal.father_name || "") ||
        /\d/.test(personal.mother_name || "")
      ) {
        setSaveError(
          "Father's and mother's names must not contain numbers.",
        );
        return;
      }

      /* =========================================
         REQUIRED PERSONAL DETAILS
      ========================================= */

      const requiredFields = [
        ["gender", "Gender"],
        ["marital_status", "Marital Status"],
        ["education", "Education"],
        ["annual_income", "Annual Income"],
        ["trading_experience", "Trading Experience"],
        ["occupation", "Occupation"],
        ["net_worth", "Net Worth"],
        [
          "running_account_authorization",
          "Running Account Authorization",
        ],
        [
          "aadhaar_address",
          "Aadhaar / Permanent Address",
        ],
        [
          "politically_exposed",
          "Politically Exposed Person",
        ],
        ["ddpi", "DDPI opt-in"],
      ];

      // Check all required fields
      for (const [field, label] of requiredFields) {
        if (!personal[field]?.toString().trim()) {
          setSaveError(
            `Please complete the ${label} field.`,
          );
          return;
        }
      }

      /* =========================================
         POLITICALLY EXPOSED PERSON VALIDATION

         If Yes, do not allow the user
         to continue to the next page.
      ========================================= */

      if (personal.politically_exposed === "Yes") {
        setSaveError(
          "Politically Exposed Persons cannot proceed through this PRE KYC flow.",
        );
        return;
      }

      /* =========================================
         STANDING INSTRUCTIONS VALIDATION
      ========================================= */

      const standingInstructions =
        personal.standing_instructions || {};

      const requiredStandingInstructions = [
        [
          "depository_credit_instruction",
          "Depository Credit Instruction",
        ],
        [
          "pledge_instruction",
          "Pledge Instruction",
        ],
        [
          "account_statement_requirement",
          "Account Statement Requirement",
        ],
        [
          "electronic_transaction_statement",
          "Electronic Transaction Statement",
        ],
        [
          "share_email_with_rta",
          "Share Email with RTA",
        ],
        [
          "annual_report_preference",
          "Annual Report Preference",
        ],
        [
          "dividend_interest_ecs",
          "Dividend / Interest ECS",
        ],
        [
          "contract_note_preference",
          "Contract Note Preference",
        ],
        [
          "trust_facility_instruction",
          "TRUST Facility Instruction",
        ],
        [
          "dis_at_account_opening",
          "DIS at Account Opening",
        ],
      ];

      for (const [field, label] of requiredStandingInstructions) {
        if (!standingInstructions[field]) {
          setSaveError(
            `Please select an option for ${label}.`,
          );
          return;
        }
      }

      /* =========================================
         DECLARATION VALIDATION
      ========================================= */

      if (!personal.income_declaration_accepted) {
        setSaveError(
          "Please accept the income declaration before continuing.",
        );
        return;
      }

      if (!personal.rights_accepted) {
        setSaveError(
          "Please accept the rights & obligations before continuing.",
        );
        return;
      }

      /* =========================================
         LEAD VALIDATION
      ========================================= */

      if (!data.lead.databaseId) {
        setSaveError(
          "Lead ID is missing. Save Step 1 before saving Personal Details.",
        );
        return;
      }

      /* =========================================
         SAVE PERSONAL DETAILS
      ========================================= */

      setIsSaving(true);

      try {
        const response = await fetch(
          apiUrl(`/api/kyc/leads/${data.lead.databaseId}/personal`),
          {
            method: "POST",

            headers: {
              "Content-Type": "application/json",
            },

            body: JSON.stringify(personal),
          },
        );

        const result = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            result.message ||
              "Unable to save Personal Details.",
          );
        }

        persist("Personal details saved");

        handleNext();
      } catch (error) {
        setSaveError(error.message);
      } finally {
        setIsSaving(false);
      }

      return;
    }

    /* =========================================
       NOMINEE VALIDATION
    ========================================= */

    if (step.key === "nominee") {
      const nominees = data.nominee.nominees || [];

      if (
        nominees.length < 1 ||
        nominees.length > 3
      ) {
        setSaveError(
          "Add between one and three nominees.",
        );
        return;
      }

      for (
        let index = 0;
        index < nominees.length;
        index += 1
      ) {
        const nominee = nominees[index];
        const number = index + 1;

        if (
          !nominee.nominee_name ||
          /\d/.test(nominee.nominee_name)
        ) {
          setSaveError(
            `Enter a valid name for nominee ${number}.`,
          );
          return;
        }

        if (
          !nominee.relation ||
          /\d/.test(nominee.relation)
        ) {
          setSaveError(
            `Enter a valid relation for nominee ${number}.`,
          );
          return;
        }

        /* -----------------------------------------
           DATE OF BIRTH / MINIMUM AGE
        ----------------------------------------- */

        if (!nominee.dob) {
          setSaveError(
            `Enter the date of birth for nominee ${number}.`,
          );
          return;
        }

        if (isFutureDate(nominee.dob)) {
          setSaveError(
            `Date of birth for nominee ${number} cannot be in the future.`,
          );
          return;
        }

        const age = calculateAge(nominee.dob);

        if (age === null) {
          setSaveError(
            `Enter a valid date of birth for nominee ${number}.`,
          );
          return;
        }

        /* -----------------------------------------
           GUARDIAN DETAILS — required when the
           nominee is a minor. The guardian
           themselves must be an adult.
        ----------------------------------------- */

        if (age < MIN_NOMINEE_AGE) {
          if (
            !nominee.guardian_relation ||
            /\d/.test(nominee.guardian_relation)
          ) {
            setSaveError(
              `Select a guardian relation for nominee ${number} (minor).`,
            );
            return;
          }

          if (
            !nominee.guardian_name ||
            /\d/.test(nominee.guardian_name)
          ) {
            setSaveError(
              `Enter a valid guardian name for nominee ${number} (minor).`,
            );
            return;
          }

          if (
            !/^\d{10}$/.test(
              nominee.guardian_mobile || "",
            )
          ) {
            setSaveError(
              `Enter a valid 10-digit guardian mobile number for nominee ${number}.`,
            );
            return;
          }

          if (!nominee.guardian_dob) {
            setSaveError(
              `Enter the guardian's date of birth for nominee ${number}.`,
            );
            return;
          }

          if (isFutureDate(nominee.guardian_dob)) {
            setSaveError(
              `Guardian date of birth for nominee ${number} cannot be in the future.`,
            );
            return;
          }

          const guardianAge = calculateAge(nominee.guardian_dob);

          if (guardianAge === null) {
            setSaveError(
              `Enter a valid guardian date of birth for nominee ${number}.`,
            );
            return;
          }

          if (guardianAge < MIN_NOMINEE_AGE) {
            setSaveError(
              `The guardian for nominee ${number} must be at least ${MIN_NOMINEE_AGE} years old.`,
            );
            return;
          }

          if (!nominee.guardian_address?.trim()) {
            setSaveError(
              `Enter the guardian's address for nominee ${number}.`,
            );
            return;
          }
        }
      }

      const allocation = nominees.reduce(
        (sum, nominee) =>
          sum +
          Number(
            nominee.allocation_percentage || 0,
          ),
        0,
      );

      if (
        Math.abs(allocation - 100) >
        0.001
      ) {
        setSaveError(
          "Total nominee allocation must equal 100%.",
        );
        return;
      }

      if (
        !data.nominee.show_nominee_names ||
        !data.nominee.show_nominee_status
      ) {
        setSaveError(
          "Select both nominee consent checkboxes before continuing.",
        );
        return;
      }

      if (!data.lead.databaseId) {
        setSaveError(
          "Lead ID is missing. Save Step 1 before saving nominees.",
        );
        return;
      }

      setIsSaving(true);

      try {
        const response = await fetch(
          apiUrl(`/api/kyc/leads/${data.lead.databaseId}/nominees`),
          {
            method: "POST",

            headers: {
              "Content-Type": "application/json",
            },

            body: JSON.stringify(
              data.nominee,
            ),
          },
        );

        const result = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(
            result.message ||
              "Unable to save nominee details.",
          );
        }

        persist("Nominee details saved");

        handleNext();
      } catch (error) {
        setSaveError(error.message);
      } finally {
        setIsSaving(false);
      }

      return;
    }

    /* =========================================
       SCHEME VALIDATION
    ========================================= */

    if (step.key === "scheme") {
      const scheme = data.scheme || {};

      if (!scheme.selected_scheme) {
        setSaveError("Select a scheme before continuing.");
        return;
      }

      if (!data.lead.databaseId) {
        setSaveError("Lead ID is missing. Save Step 1 before saving the scheme.");
        return;
      }

      setIsSaving(true);

      try {
        const response = await fetch(
          apiUrl(`/api/kyc/leads/${data.lead.databaseId}/scheme`),
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ selected_scheme: scheme.selected_scheme }),
          },
        );

        const result = await response.json().catch(() => ({}));

        if (!response.ok) {
          throw new Error(result.message || "Unable to save the scheme.");
        }

        persist("Scheme details saved");

        handleNext();
      } catch (error) {
        setSaveError(error.message);
      } finally {
        setIsSaving(false);
      }

      return;
    }

    /* =========================================
       SIGNATURE VALIDATION
    ========================================= */

    if (step.key === "signature") {
      const signature = data.signature || {};

      if (!signature.signature_image?.fileName) {
        setSaveError("Upload the signature image before continuing.");
        return;
      }

      persist("Signature saved");

      handleNext();

      return;
    }

    /* =========================================
       LEAD SAVE
    ========================================= */

    if (isFirst) {
      setIsSaving(true);

      try {
        const savedLead =
          await saveLead();

        const updatedData = {
          ...data,

          lead: {
            ...data.lead,

            databaseId: savedLead.id,

            uniqueId: savedLead.unique_id,
          },
        };

        setData(updatedData);

        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            ...updatedData,
            savedAt: new Date().toISOString(),
          }),
        );

        setSaveMessage("Lead saved");

        handleNext();
      } catch (error) {
        setSaveError(error.message);
      } finally {
        setIsSaving(false);
      }

      return;
    }

    /* =========================================
       OTHER STEPS
    ========================================= */

    persist("Saved");

    handleNext();
  };

  const StepComponent = step.Component;

  if (resumeStatus) {
    return (
      <div className="mx-auto max-w-xl p-8 text-center">
        <p className={`text-sm font-medium ${resumeStatus === "error" ? "text-rose-600" : "text-slate-500"}`}>
          {resumeStatus === "error" ? resumeError : "Opening the application..."}
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl">
      {/* Header */}

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <img
          src="/aionion-logo.png"
          alt="AIONION Capital — Research | Trust | Forever"
          className="h-16 w-auto object-contain sm:h-20"
        />

        <div className="text-right">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">
            PRE KYC
          </h1>

          {data.lead?.databaseId && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Lead #{data.lead.uniqueId || data.lead.databaseId}
              {data.lead.client_name ? ` · ${data.lead.client_name}` : ""}
              {" · "}
              <button
                type="button"
                onClick={() => {
                  if (!window.confirm("Start a new KYC? The details on this page will be cleared (anything already saved stays saved).")) return;
                  localStorage.removeItem(STORAGE_KEY);
                  window.location.assign("/");
                }}
                className="font-bold text-blue-600 hover:underline"
              >
                New KYC
              </button>
            </p>
          )}

          {saveMessage && (
            <p className="text-xs font-bold text-emerald-600">
              {saveMessage}
            </p>
          )}
        </div>
      </div>

      {/* Steps */}

      <div className="mb-8 flex items-center gap-1 overflow-x-auto pb-2">
        {STEPS.map((stepItem, index) => (
          <React.Fragment key={stepItem.key}>
            <button
              type="button"
              onClick={() =>
                setStepIndex(index)
              }
              disabled={data.resumed}
              className={`shrink-0 rounded-full px-3 py-1.5 text-[11px] font-bold transition ${
                index === shownIndex
                  ? "bg-blue-600 text-white"
                  : index < shownIndex
                    ? "bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                    : "bg-slate-100 text-slate-400 dark:bg-slate-900 dark:text-slate-600"
              }`}
            >
              {index + 1}. {stepItem.label}
            </button>

            {index <
              STEPS.length - 1 && (
              <div className="h-px w-4 shrink-0 bg-slate-200 dark:bg-slate-800" />
            )}
          </React.Fragment>
        ))}
      </div>

      {/* Current Step */}

      <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
        <StepComponent
          data={data[step.key]}
          onChange={updateStepData(
            step.key,
          )}
          allData={data}
        />
      </div>

      {/* Navigation */}

      <div className="mt-6 flex flex-wrap items-center justify-end gap-3">
        <div className="flex flex-wrap gap-2">
          {!isLast && (
            <button
              type="button"
              onClick={handleSaveAndContinue}
              disabled={
                isSaving ||
                (step.key === "scheme" &&
                  !data.scheme?.selected_scheme) ||
                (step.key === "signature" &&
                  !data.signature?.signature_image?.fileName)
              }
              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Save size={14} />

              {isSaving
                ? step.key === "bank"
                  ? "Verifying..."
                  : "Saving..."
                : "Save & Continue"}

              <ChevronRight size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Error Message */}

      {saveError && (
        <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm font-medium text-rose-700 dark:border-rose-900/50 dark:bg-rose-950/30 dark:text-rose-300">
          {saveError}
        </div>
      )}
    </div>
  );
}