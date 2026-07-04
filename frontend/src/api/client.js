const BASE = import.meta.env.VITE_API_URL || "http://localhost:3001";

function getToken() {
  return localStorage.getItem("pj_token");
}

async function request(method, path, body) {
  const token = getToken();
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body != null ? JSON.stringify(body) : undefined,
  });

  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.remainingMs = data.remainingMs;
    throw err;
  }

  return res.json();
}

export const api = {
  // Auth
  register: (data) => request("POST", "/auth/register", data),
  login: (data) => request("POST", "/auth/login", data),
  verify2fa: (pending_token, code) => request("POST", "/auth/2fa/verify", { pending_token, code }),
  logout: () => request("POST", "/auth/logout"),
  me: () => request("GET", "/auth/me"),
  setTheme: (theme) => request("PATCH", "/auth/theme", { theme }),
  setContact: (data) => request("PATCH", "/auth/contact", data),
  changePassword: (current_password, new_password) =>
    request("PATCH", "/auth/password", { current_password, new_password }),
  requestPasswordReset: (email) => request("POST", "/auth/password/reset-request", { email }),
  resetPassword: (token, new_password) =>
    request("POST", "/auth/password/reset", { token, new_password }),
  set2fa: (enabled) => request("PATCH", "/auth/2fa", { enabled }),
  deleteAccount: () => request("DELETE", "/auth/account"),

  // Entries
  listEntries: () => request("GET", "/entries"),
  currentEntry: () => request("GET", "/entries/current"),
  getEntry: (id) => request("GET", `/entries/${id}`),
  newEntry: () => request("POST", "/entries"),
  saveResponse: (id, question_key, content) =>
    request("PUT", `/entries/${id}`, { question_key, content }),
  deleteEntry: (id) => request("DELETE", `/entries/${id}`),

  // FFT
  fftCooldown: () => request("GET", "/fft/cooldown"),
  mailFFT: (thoughts) => request("POST", "/fft/mail", { thoughts }),
  receiveFFT: () => request("GET", "/fft/receive"),
  voteFFT: (fft_id, vote) => request("POST", "/fft/vote", { fft_id, vote }),
  myFFTs: () => request("GET", "/fft/mine"),
  deleteFFT: (id) => request("DELETE", `/fft/${id}`),
};
