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

export function submitPayment(applicationId, { holderName, totalAmount, transactionId }) {
  return request("/payment/submit", {
    method: "POST",
    body: JSON.stringify({
      kyc_id: applicationId,
      payment_holder_name: holderName,
      total_amount: totalAmount,
      transaction_id: transactionId,
    }),
  });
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

  const response = await fetch(`${API_BASE}/api/kyc/leads/${encodeURIComponent(applicationId)}/ipv`, {
    method: "POST",
    body,
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.message || "Unable to upload the IPV capture.");
    throw error;
  }
  return result;
}
