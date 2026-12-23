/**
 * Talks to the shared KYC backend (../server). Every call here is keyed by
 * the application's secure-link id (its unique_id, from the URL the client
 * received by email/SMS) — never the sequential lead id.
 *
 * The backend lives on a separate domain (API Gateway -> Lambda), not this
 * app's own origin, so every request needs API_BASE prefixed on — a
 * relative "/api/..." call would otherwise hit this app's own Amplify
 * domain, which has nothing listening there. Set at build time via
 * VITE_API_BASE_URL (see .env); empty string falls back to same-origin
 * relative requests (e.g. local dev behind the Vite proxy in vite.config.js).
 */
const API_BASE = import.meta.env.VITE_API_BASE_URL || "";

/**
 * Stored files come back from the API as "/uploads/<type>/<file>" — served by
 * the backend, not this app. Live, the app (Amplify) and the API (Lambda) are
 * on different domains, so those paths need the API's address in front.
 */
export function fileUrl(storedPath) {
  if (!storedPath) return "";
  if (/^(https?:|blob:|data:)/i.test(storedPath)) return storedPath;
  return `${API_BASE}${storedPath.startsWith("/") ? "" : "/"}${storedPath}`;
}

async function request(path, options = {}) {
  const response = await fetch(`${API_BASE}/api${path}`, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.message || "Something went wrong. Please try again.");
    error.code = body.code;
    error.body = body;
    throw error;
  }
  return body;
}

export function getClientLink(applicationId) {
  return request(`/kyc/client-link/${encodeURIComponent(applicationId)}`);
}

export function getClientReview(applicationId) {
  return request(`/kyc/client-link/${encodeURIComponent(applicationId)}/review`);
}

export function sendOtp(applicationId, channel) {
  return request(`/kyc/leads/${encodeURIComponent(applicationId)}/otp/${channel}/send`, { method: "POST" });
}

export function verifyOtp(applicationId, channel, otp) {
  return request(`/kyc/leads/${encodeURIComponent(applicationId)}/otp/${channel}/verify`, {
    method: "POST",
    body: JSON.stringify({ otp }),
  });
}

/** Client already paid (UPI / bank transfer) and reports the provider + transaction id. */
export function submitPayment(applicationId, { providerName, transactionId }) {
  return request("/payment/submit", {
    method: "POST",
    body: JSON.stringify({
      kyc_id: applicationId,
      provider_name: providerName,
      transaction_id: transactionId,
    }),
  });
}

export function createRazorpayOrder(applicationId) {
  return request("/payment/razorpay/order", {
    method: "POST",
    body: JSON.stringify({ kyc_id: applicationId }),
  });
}

export function verifyRazorpayPayment(applicationId, { razorpay_order_id, razorpay_payment_id, razorpay_signature }) {
  return request("/payment/razorpay/verify", {
    method: "POST",
    body: JSON.stringify({ kyc_id: applicationId, razorpay_order_id, razorpay_payment_id, razorpay_signature }),
  });
}

/** Starts Setu eSign; returns { status: 'pending', signingUrl } or { status: 'completed' }. */
export function startEsign(applicationId, location = {}) {
  return request(`/esign/applications/${encodeURIComponent(applicationId)}/start`, {
    method: "POST",
    body: JSON.stringify(location),
  });
}

/** { status: 'completed' | 'pending' | 'failed' | 'name_mismatch' | 'not_started', message? } */
export function getEsignStatus(applicationId) {
  return request(`/esign/applications/${encodeURIComponent(applicationId)}/status`);
}

export async function uploadIpvCapture(applicationId, { videoBlob, photoBlob, latitude, longitude, accuracy, capturedAt }) {
  const body = new FormData();
  if (photoBlob) body.append("ipvPhoto", photoBlob, "ipv-face.jpg");
  if (videoBlob) {
    const ext = videoBlob.type.includes("mp4") ? "mp4" : "webm";
    body.append("ipvCapture", videoBlob, `ipv.${ext}`);
  }
  body.append("latitude", String(latitude));
  body.append("longitude", String(longitude));
  if (accuracy != null) body.append("accuracy", String(accuracy));
  if (capturedAt) body.append("capturedAt", capturedAt.toISOString());

  // API Gateway -> Lambda rejects requests over ~4.4 MB of file data with a 413 that has no CORS
  // headers, so the browser only reports "Load failed". Catch that here with a clear message
  // instead of sending (and retrying) an upload that cannot succeed.
  const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
  const totalBytes = (photoBlob?.size || 0) + (videoBlob?.size || 0);
  if (totalBytes > MAX_UPLOAD_BYTES) {
    const mb = (totalBytes / (1024 * 1024)).toFixed(1);
    throw new Error(
      `This recording is too large to upload (${mb} MB). Tap Retake and record again; if this keeps happening, contact your RM.`,
    );
  }

  // Mobile connections often drop mid-upload. The browser then rejects fetch with
  // a bare TypeError ("Load failed" on iPhone Safari, "Failed to fetch" on Chrome)
  // that tells the client nothing. The server side is safe to repeat (it overwrites
  // the same S3 files and columns, and the stage only moves forward), so retry
  // dropped connections and gateway hiccups a couple of times before giving up.
  const url = `${API_BASE}/api/kyc/leads/${encodeURIComponent(applicationId)}/ipv`;
  const RETRY_DELAYS_MS = [1500, 4000];
  const ATTEMPT_TIMEOUT_MS = 60000;
  const RETRYABLE_STATUS = new Set([502, 503, 504]);

  for (let attempt = 0; ; attempt += 1) {
    const canRetry = attempt < RETRY_DELAYS_MS.length;
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), ATTEMPT_TIMEOUT_MS) : null;

    let response;
    try {
      response = await fetch(url, { method: "POST", body, signal: controller?.signal });
    } catch {
      // Network failure or our own timeout: no usable response came back.
      if (canRetry) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
        continue;
      }
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      throw new Error(
        offline
          ? "You appear to be offline. Reconnect to the internet and tap Submit again — your recording is kept."
          : "Your connection dropped while sending the video. Check your internet (switching to Wi-Fi often helps) and tap Submit again — your recording is kept.",
      );
    } finally {
      if (timer) clearTimeout(timer);
    }

    if (RETRYABLE_STATUS.has(response.status) && canRetry) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
      continue;
    }

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(result.message || "Unable to upload the IPV capture.");
    }
    return result;
  }
}
