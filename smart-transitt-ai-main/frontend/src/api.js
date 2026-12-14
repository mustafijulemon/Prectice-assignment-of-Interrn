const API_BASE = import.meta.env.VITE_API_BASE_URL || "";

function getDeviceId() {
  const key = "smarttransit_device_id";
  let deviceId = window.localStorage.getItem(key);
  if (!deviceId) {
    const bytes = new Uint8Array(16);
    window.crypto.getRandomValues(bytes);
    deviceId = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    window.localStorage.setItem(key, deviceId);
  }
  return deviceId;
}

export async function api(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      "X-Device-ID": getDeviceId(),
      ...(options.headers || {}),
    },
  });
  const body = response.status === 204 ? {} : await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = Array.isArray(body.detail)
      ? body.detail.map((d) => d.msg || String(d)).join(", ")
      : body.detail;
    const error = new Error(
      typeof detail === "string" ? detail : "অনুরোধটি সম্পন্ন করা যায়নি।",
    );
    error.status = response.status;
    throw error;
  }
  return body;
}
