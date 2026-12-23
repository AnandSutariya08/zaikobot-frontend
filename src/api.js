const API_BASE = "https://zaikobot-backend.onrender.com/api";

export function getProductImageFallbackUrl(productId) {
  return `${API_BASE}/products/${encodeURIComponent(String(productId || ""))}/image`;
}

async function request(path, options = {}) {
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, options);
  } catch {
    return { ok: false, error: "Cannot connect to backend server" };
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    return {
      ok: false,
      error: data?.error || data?.message || `Request failed (${res.status})`,
      hint: data?.hint || "",
      details: data?.details || null,
    };
  }

  return data || { ok: true };
}

export function apiGetProducts() {
  return request("/products");
}

export function apiAddProduct(payload) {
  return request("/products", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function apiDeleteProduct(id) {
  return request(`/products/${id}`, { method: "DELETE" });
}

export function apiUpdateProduct(id, payload) {
  return request(`/products/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function apiSendProducts(payload) {
  return request("/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function apiHealthCheck() {
  return request("/health");
}

export function apiTelegramCheck() {
  return request("/telegram/check");
}

export function apiGetChannels() {
  return request("/channels");
}

export function apiAddChannel(payload) {
  return request("/channels", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function apiDeleteChannel(id) {
  return request(`/channels/${id}`, { method: "DELETE" });
}

export function apiGetSchedules() {
  return request("/schedules");
}

export function apiCreateSchedule(payload) {
  return request("/schedules", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function apiDeleteSchedule(id) {
  return request(`/schedules/${id}`, { method: "DELETE" });
}

export function apiGetSubscribers(channelId = "") {
  const query = channelId ? `?channelId=${encodeURIComponent(channelId)}` : "";
  return request(`/subscribers${query}`);
}

export function apiBulkAddSubscribers(payload) {
  return request("/subscribers/bulk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function apiBulkCreateJoinInvites(payload) {
  return request("/join-invites/bulk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function apiGetJoinInvitesStatus(channelId) {
  const query = channelId ? `?channelId=${encodeURIComponent(channelId)}` : "";
  return request(`/join-invites${query}`);
}

export function apiGetIntervals() {
  return request("/intervals");
}

export function apiCreateInterval(payload) {
  return request("/intervals", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function apiStartInterval(id) {
  return request(`/intervals/${id}/start`, {
    method: "POST",
  });
}

export function apiStopInterval(id) {
  return request(`/intervals/${id}/stop`, {
    method: "POST",
  });
}

export function apiGetProductGroups() {
  return request("/product-groups");
}

export function apiCreateProductGroup(payload) {
  return request("/product-groups", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function apiUpdateProductGroup(id, payload) {
  return request(`/product-groups/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function apiDeleteProductGroup(id) {
  return request(`/product-groups/${id}`, {
    method: "DELETE",
  });
}
