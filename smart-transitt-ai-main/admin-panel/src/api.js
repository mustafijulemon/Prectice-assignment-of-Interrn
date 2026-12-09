const API_BASE = import.meta.env.VITE_API_BASE_URL || "";

export async function api(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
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
