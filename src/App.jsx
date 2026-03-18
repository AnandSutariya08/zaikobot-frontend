import { useEffect, useMemo, useState } from "react";
import {
  apiAddChannel,
  apiAddProduct,
  apiBulkAddSubscribers,
  apiBulkCreateJoinInvites,
  apiCreateInterval,
  apiDeleteChannel,
  apiDeleteProduct,
  apiGetChannels,
  apiGetIntervals,
  apiGetJoinInvitesStatus,
  apiGetProducts,
  apiGetSubscribers,
  apiStopInterval,
  apiSendProducts,
  apiTelegramCheck,
  apiUpdateProduct,
} from "./api";

const EMPTY = {
  name: "",
  price: "",
  details: "",
  imageUrl: "",
};

export default function App() {
  const [view, setView] = useState("products");
  const [products, setProducts] = useState([]);
  const [selected, setSelected] = useState({});
  const [form, setForm] = useState(EMPTY);
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState("");
  const [editId, setEditId] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState(0);
  const [flash, setFlash] = useState(null);
  const [tg, setTg] = useState({
    loading: false,
    ok: false,
    user: "",
    error: "",
  });
  const [channels, setChannels] = useState([]);
  const [selCh, setSelCh] = useState({});
  const [chInput, setChInput] = useState("");
  const [subForm, setSubForm] = useState({ channelId: "", rawNumbers: "" });
  const [savingSub, setSavingSub] = useState(false);
  const [joinForm, setJoinForm] = useState({
    channelId: "",
    rawNumbers: "",
    expireSeconds: "3600",
  });
  const [savingJoin, setSavingJoin] = useState(false);
  const [loadingJoin, setLoadingJoin] = useState(false);
  const [joinRows, setJoinRows] = useState([]);
  const [intervals, setIntervals] = useState([]);
  const [seconds, setSeconds] = useState("1");
  const [savingInt, setSavingInt] = useState(false);
  const [modal, setModal] = useState(null);

  const selIds = useMemo(
    () =>
      Object.entries(selected)
        .filter(([, v]) => v)
        .map(([k]) => k),
    [selected],
  );
  const selChIds = useMemo(
    () =>
      Object.entries(selCh)
        .filter(([, v]) => v)
        .map(([k]) => k),
    [selCh],
  );

  function notify(type, text) {
    setFlash({ type, text });
    setTimeout(() => setFlash(null), 4000);
  }

  function readFileAsDataUrl(file) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result || ""));
      r.onerror = rej;
      r.readAsDataURL(file);
    });
  }

  function formatDateTime(value) {
    if (!value) return "—";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "—";
    return d.toLocaleString();
  }

  function statusClass(status) {
    const s = String(status || "").toLowerCase();
    if (s === "approved") return "status-approved";
    if (s.includes("fail")) return "status-failed";
    if (s === "issued") return "status-issued";
    return "status-default";
  }

  async function loadAll() {
    setLoading(true);
    const [p, ch, iv] = await Promise.all([
      apiGetProducts(),
      apiGetChannels(),
      apiGetIntervals(),
    ]);
    if (p.ok) setProducts(p.products || []);
    if (ch.ok) {
      const list = ch.channels || [];
      setChannels(list);
      setSelCh((prev) => {
        if (Object.keys(prev).length) return prev;
        const next = {};
        list.forEach((c) => (next[c.channelIdNormalized] = true));
        return next;
      });
      if (list.length)
        setSubForm((s) => ({ ...s, channelId: list[0].channelIdNormalized }));
      if (list.length)
        setJoinForm((s) => ({ ...s, channelId: list[0].channelIdNormalized }));
    }
    if (iv.ok) setIntervals(iv.intervals || []);
    setLoading(false);
  }

  async function checkTg() {
    setTg((t) => ({ ...t, loading: true }));
    const d = await apiTelegramCheck();
    setTg({
      loading: false,
      ok: d.ok,
      user: d.botUsername || "",
      error: d.error || "",
    });
  }

  useEffect(() => {
    loadAll();
    checkTg();
    const ping = setInterval(
      () => apiTelegramCheck().catch(() => {}),
      10 * 60 * 1000,
    );
    return () => clearInterval(ping);
  }, []);

  useEffect(
    () => () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    },
    [imagePreview],
  );

  async function handleImage(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      notify("error", "Select an image file");
      return;
    }
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    const url = URL.createObjectURL(file);
    setImageFile(file);
    setImagePreview(url);
    setForm((f) => ({
      ...f,
      imageUrl: "",
    }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    const payload = { ...form };
    if (imageFile) {
      payload.imageBase64 = await readFileAsDataUrl(imageFile);
      payload.imageMime = imageFile.type;
      payload.imageFileName = imageFile.name;
    }
    let d;
    if (editId) {
      d = await apiUpdateProduct(editId, payload);
    } else {
      d = await apiAddProduct(payload);
    }
    setSubmitting(false);
    if (!d.ok) {
      notify("error", d.error || "Failed");
      return;
    }
    notify("success", editId ? "Product updated!" : "Product added!");
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setForm(EMPTY);
    setImageFile(null);
    setImagePreview("");
    setEditId("");
    await loadAll();
    setView("products");
  }

  function openEdit(p) {
    setEditId(p.id);
    setForm({
      name: p.name || "",
      price: p.price || "",
      details: p.details || "",
      imageUrl: p.imageUrl || "",
    });
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImageFile(null);
    setImagePreview("");
    setView("add");
  }

  async function deleteProduct(id) {
    if (!confirm("Delete this product?")) return;
    const d = await apiDeleteProduct(id);
    if (!d.ok) {
      notify("error", d.error || "Failed");
      return;
    }
    setSelected((s) => {
      const n = { ...s };
      delete n[id];
      return n;
    });
    notify("success", "Deleted");
    loadAll();
  }

  async function sendNow() {
    if (!selIds.length) {
      notify("error", "Select products");
      return;
    }
    if (!selChIds.length) {
      notify("error", "Select channels");
      return;
    }
    setSending(true);
    setProgress(10);
    const t = setInterval(() => setProgress((p) => (p < 85 ? p + 8 : p)), 300);
    const d = await apiSendProducts(selIds, selChIds);
    clearInterval(t);
    setSending(false);
    setProgress(100);
    setTimeout(() => setProgress(0), 600);
    if (!d.ok) {
      notify("error", d.error || "Send failed");
      return;
    }
    notify("success", `Sent ${d.sent} to ${selChIds.length} channel(s)`);
    setModal({ sent: d.sent, failed: d.failed });
    setSelected({});
  }

  async function startAuto() {
    if (!selIds.length || !selChIds.length) {
      notify("error", "Select products and channels");
      return;
    }
    const s = Number(seconds);
    if (isNaN(s) || s < 1) {
      notify("error", "Min 1 second");
      return;
    }
    setSavingInt(true);
    const d = await apiCreateInterval({
      productIds: selIds,
      channelIds: selChIds,
      everySeconds: s,
    });
    setSavingInt(false);
    if (!d.ok) {
      notify("error", d.error || "Failed");
      return;
    }
    notify("success", `Auto-send every ${s}sec started`);
    loadAll();
  }

  async function stopAuto(id) {
    await apiStopInterval(id);
    loadAll();
  }

  async function addChannel(e) {
    e.preventDefault();
    if (!chInput.trim()) return;
    const d = await apiAddChannel({ channelId: chInput.trim() });
    if (!d.ok) {
      notify("error", d.error || "Failed");
      return;
    }
    setChInput("");
    notify("success", `Channel added`);
    loadAll();
  }

  async function removeChannel(id) {
    if (!confirm("Remove this channel?")) return;
    const d = await apiDeleteChannel(id);
    if (!d.ok) {
      notify("error", d.error || "Failed");
      return;
    }
    loadAll();
  }

  async function saveSubscribers(e) {
    e.preventDefault();
    if (!subForm.channelId || !subForm.rawNumbers.trim()) {
      notify("error", "Fill all fields");
      return;
    }
    setSavingSub(true);
    const d = await apiBulkAddSubscribers({
      channelId: subForm.channelId,
      rawNumbers: subForm.rawNumbers,
    });
    setSavingSub(false);
    if (!d.ok) {
      notify("error", d.error || "Failed");
      return;
    }
    setSubForm((s) => ({ ...s, rawNumbers: "" }));
    notify("success", `Saved ${d.inserted} numbers`);
  }

  function normalizeInviteRows(payload) {
    const source =
      payload?.links ||
      payload?.invites ||
      payload?.joinInvites ||
      payload?.items ||
      payload?.results ||
      payload?.data?.links ||
      payload?.data?.invites ||
      payload?.data?.items ||
      [];
    if (!Array.isArray(source)) return [];

    return source.map((row, idx) => ({
      id:
        row?.id ||
        row?._id ||
        row?.token ||
        `${idx}-${row?.number || row?.phoneNumber || ""}`,
      number:
        row?.number ||
        row?.phoneNumber ||
        row?.rawNumber ||
        row?.msisdn ||
        row?.subscriber ||
        "",
      inviteLink: row?.inviteLink || row?.link || row?.url || "",
      status:
        row?.status || row?.lifecycle || row?.state || (row?.inviteLink || row?.link ? "issued" : "n/a"),
      expiresAt: row?.expiresAt || row?.expireAt || row?.expiryAt || "",
      approvedAt: row?.approvedAt || "",
      createdAt: row?.createdAt || "",
      error: row?.error || row?.reason || "",
    }));
  }

  async function generateJoinInvites(e) {
    e.preventDefault();
    if (!joinForm.channelId || !joinForm.rawNumbers.trim()) {
      notify("error", "Fill channel and numbers");
      return;
    }

    const expireSecondsRaw = String(joinForm.expireSeconds || "").trim();
    const expireSeconds = Number(expireSecondsRaw);
    if (expireSecondsRaw && (Number.isNaN(expireSeconds) || expireSeconds < 1)) {
      notify("error", "Expire seconds should be at least 1");
      return;
    }

    setSavingJoin(true);
    const payload = {
      channelId: joinForm.channelId,
      rawNumbers: joinForm.rawNumbers,
    };
    if (expireSecondsRaw) {
      payload.expireMinutes = Math.max(1, Math.ceil(expireSeconds / 60));
    }

    const d = await apiBulkCreateJoinInvites(payload);
    setSavingJoin(false);
    if (!d.ok) {
      notify("error", d.error || "Failed to create links");
      return;
    }

    const rows = normalizeInviteRows(d);
    setJoinRows(rows);
    setJoinForm((s) => ({ ...s, rawNumbers: "" }));
    notify(
      "success",
      `Generated ${d.created || d.total || rows.filter((r) => r.inviteLink).length || 0} link(s)`,
    );
  }

  async function loadJoinInviteStatus() {
    if (!joinForm.channelId) {
      notify("error", "Select channel");
      return;
    }
    setLoadingJoin(true);
    const d = await apiGetJoinInvitesStatus(joinForm.channelId);
    setLoadingJoin(false);
    if (!d.ok) {
      notify("error", d.error || "Failed to load status");
      return;
    }
    const rows = normalizeInviteRows(d);
    setJoinRows(rows);
    notify("success", `Loaded ${rows.length} invite records`);
  }

  async function copyText(value, successMsg) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      notify("success", successMsg);
    } catch {
      notify("error", "Clipboard blocked. Copy manually.");
    }
  }

  async function shareInviteLink(row) {
    if (!row?.inviteLink) return;
    const message = `${row.number || "Invite"}: ${row.inviteLink}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Telegram Join Invite",
          text: message,
        });
        return;
      } catch {
        // Fallback below.
      }
    }
    const wa = `https://wa.me/?text=${encodeURIComponent(message)}`;
    window.open(wa, "_blank", "noopener,noreferrer");
  }

  const NAV = [
    { id: "products", label: "Products", count: products.length },
    { id: "broadcast", label: "Broadcast", count: selIds.length || null },
    { id: "add", label: editId ? "Edit Product" : "Add Product" },
    { id: "channels", label: "Channels", count: channels.length },
  ];

  return (
    <div className="root">
      {/* ── HEADER ── */}
      <header className="header">
        <div className="header-inner">
          <div className="logo">
            {/* <span className="logo-gem">💎</span> */}
            <div className="logo-text">
              {/* <span className="logo-title">Starlink Jewels</span> */}
              <span className="logo-sub"> Dashboard</span>
            </div>
          </div>

          <nav className="nav">
            {NAV.map((n) => (
              <button
                key={n.id}
                className={`nav-btn${view === n.id ? " nav-active" : ""}`}
                onClick={() => {
                  setView(n.id);
                  if (n.id !== "add" && editId) {
                    setEditId("");
                    setForm(EMPTY);
                  }
                }}
              >
                {n.label}
                {n.count != null && (
                  <span className="nav-badge">{n.count}</span>
                )}
              </button>
            ))}
          </nav>

          <div className="hd-right">
            <div className={`tg-pill${tg.ok ? " tg-ok" : ""}`}>
              <span className="tg-dot"></span>
              <span>
                {tg.loading
                  ? "Checking…"
                  : tg.ok
                    ? `@${tg.user}`
                    : "Disconnected"}
              </span>
              <button onClick={checkTg} className="tg-refresh">
                ↻
              </button>
            </div>
          </div>
        </div>
      </header>

      {/* ── FLASH ── */}
      {flash && (
        <div
          className={`flash flash-${flash.type}`}
          onClick={() => setFlash(null)}
        >
          {flash.type === "success" ? "✓" : "✕"} {flash.text}
        </div>
      )}

      {/* ── MAIN ── */}
      <main className="main">
        {/* PRODUCTS */}
        {view === "products" && (
          <section>
            <div className="page-head">
              <div>
                <h1>Product Catalog</h1>
                <p className="sub">
                  {products.length} products
                  {selIds.length ? ` · ${selIds.length} selected` : ""}
                </p>
              </div>
              <div className="head-actions">
                {selIds.length > 0 && (
                  <button
                    className="btn-primary"
                    onClick={() => setView("broadcast")}
                  >
                    Broadcast {selIds.length} →
                  </button>
                )}
                <button
                  className="btn-secondary"
                  onClick={() => {
                    if (imagePreview) URL.revokeObjectURL(imagePreview);
                    setEditId("");
                    setForm(EMPTY);
                    setImageFile(null);
                    setImagePreview("");
                    setView("add");
                  }}
                >
                  + Add Product
                </button>
              </div>
            </div>

            {loading ? (
              <div className="center-state">
                <div className="spin"></div>
              </div>
            ) : products.length === 0 ? (
              <div className="center-state">
                <p className="empty-icon">📦</p>
                <h2>No products yet</h2>
                <p className="sub">
                  Start by adding your first jewellery product
                </p>
                <button
                  className="btn-primary mt"
                  onClick={() => setView("add")}
                >
                  + Add Product
                </button>
              </div>
            ) : (
              <>
                <div className="sel-bar">
                  <button
                    className="btn-text"
                    onClick={() => {
                      const n = {};
                      products.forEach((p) => (n[p.id] = true));
                      setSelected(n);
                    }}
                  >
                    Select all
                  </button>
                  {selIds.length > 0 && (
                    <button
                      className="btn-text"
                      onClick={() => setSelected({})}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="grid">
                  {products.map((p) => (
                    <div
                      key={p.id}
                      className={`card${selected[p.id] ? " card-sel" : ""}`}
                      onClick={() =>
                        setSelected((s) => ({ ...s, [p.id]: !s[p.id] }))
                      }
                    >
                      {selected[p.id] && <div className="card-tick">✓</div>}
                      <img
                        src={
                          p.imageUrl ||
                          "https://placehold.co/400x300/f8fafc/cbd5e1?text=No+Image"
                        }
                        alt={p.name}
                        className="card-img"
                        onError={(e) => {
                          e.target.src =
                            "https://placehold.co/400x300/f8fafc/cbd5e1?text=No+Image";
                        }}
                      />
                      <div className="card-body">
                        <h3 className="card-name">{p.name}</h3>
                        {p.price && <p className="card-price">{p.price}</p>}
                        {p.details && <p className="card-desc">{p.details}</p>}
                      </div>
                      <div
                        className="card-foot"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          className="foot-edit"
                          onClick={() => openEdit(p)}
                        >
                          Edit
                        </button>
                        <button
                          className="foot-del"
                          onClick={() => deleteProduct(p.id)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        )}

        {/* BROADCAST */}
        {view === "broadcast" && (
          <section>
            <div className="page-head">
              <div>
                <h1>Broadcast</h1>
                <p className="sub">Send products to your Telegram channels</p>
              </div>
            </div>

            {channels.length === 0 ? (
              <div className="center-state">
                <p className="empty-icon">📡</p>
                <h2>No channels connected</h2>
                <button
                  className="btn-primary mt"
                  onClick={() => setView("channels")}
                >
                  Add Channel
                </button>
              </div>
            ) : (
              <div className="bc-layout">
                <div className="bc-col">
                  <div className="bc-card">
                    <h3 className="bc-title">Select Channels</h3>
                    <div className="chip-wrap">
                      {channels.map((c) => (
                        <button
                          key={c.id}
                          className={`chip${selCh[c.channelIdNormalized] ? " chip-on" : ""}`}
                          onClick={() =>
                            setSelCh((s) => ({
                              ...s,
                              [c.channelIdNormalized]:
                                !s[c.channelIdNormalized],
                            }))
                          }
                        >
                          {selCh[c.channelIdNormalized] && "✓ "}
                          {c.chatTitle || c.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="bc-card">
                    <h3 className="bc-title">Auto-Send</h3>
                    <div className="auto-row">
                      <span className="sub">Every</span>
                      <input
                        className="num-input"
                        type="number"
                        min="1"
                        value={seconds}
                        onChange={(e) => setSeconds(e.target.value)}
                      />
                      <span className="sub">seconds</span>
                      <button
                        className="btn-secondary btn-sm"
                        onClick={startAuto}
                        disabled={
                          savingInt || !selIds.length || !selChIds.length
                        }
                      >
                        {savingInt ? "…" : "Start"}
                      </button>
                    </div>
                    {intervals.length > 0 && (
                      <div className="int-list">
                        {intervals.map((iv) => (
                          <div key={iv.id} className="int-row">
                            <span>
                              Every {Math.max(1, Math.round(iv.everySeconds || (iv.everyMinutes || 0) * 60))}sec ·{" "}
                              {iv.productIds?.length || 0} products
                            </span>
                            <span
                              className={`badge${iv.active ? " badge-on" : ""}`}
                            >
                              {iv.active ? "Active" : "Paused"}
                            </span>
                            <button
                              className="btn-text"
                              onClick={() => stopAuto(iv.id)}
                            >
                              Stop
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="bc-col bc-col-wide">
                  <div className="bc-card">
                    <div className="bc-head-row">
                      <h3 className="bc-title">
                        Select Products ({selIds.length}/{products.length})
                      </h3>
                      <div className="bc-btns">
                        <button
                          className="btn-text"
                          onClick={() => {
                            const n = {};
                            products.forEach((p) => (n[p.id] = true));
                            setSelected(n);
                          }}
                        >
                          All
                        </button>
                        <button
                          className="btn-text"
                          onClick={() => setSelected({})}
                        >
                          None
                        </button>
                      </div>
                    </div>
                    <div className="mini-grid">
                      {products.map((p) => (
                        <div
                          key={p.id}
                          className={`mini${selected[p.id] ? " mini-on" : ""}`}
                          onClick={() =>
                            setSelected((s) => ({ ...s, [p.id]: !s[p.id] }))
                          }
                        >
                          <img
                            src={
                              p.imageUrl ||
                              "https://placehold.co/80x80/f8fafc/cbd5e1?text=?"
                            }
                            alt={p.name}
                            className="mini-img"
                            onError={(e) => {
                              e.target.src =
                                "https://placehold.co/80x80/f8fafc/cbd5e1?text=?";
                            }}
                          />
                          <div className="mini-info">
                            <p className="mini-name">{p.name}</p>
                            {p.price && <p className="mini-price">{p.price}</p>}
                          </div>
                          {selected[p.id] && <span className="mini-ck">✓</span>}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {channels.length > 0 && (
              <div className="send-box">
                {progress > 0 && (
                  <div className="prog">
                    <div
                      className="prog-fill"
                      style={{ width: progress + "%" }}
                    ></div>
                  </div>
                )}
                <button
                  className="btn-send"
                  onClick={sendNow}
                  disabled={sending || !selIds.length || !selChIds.length}
                >
                  {sending
                    ? `Sending… ${Math.round(progress)}%`
                    : `📢 Send ${selIds.length || ""} Product${selIds.length !== 1 ? "s" : ""} Now`}
                </button>
              </div>
            )}
          </section>
        )}

        {/* ADD / EDIT */}
        {view === "add" && (
          <section>
            <div className="page-head">
              <div>
                <h1>{editId ? "Edit Product" : "Add Product"}</h1>
                <p className="sub">
                  {editId
                    ? "Update product details"
                    : "Fill in the product information"}
                </p>
              </div>
              {editId && (
                <button
                  className="btn-secondary"
                  onClick={() => {
                    if (imagePreview) URL.revokeObjectURL(imagePreview);
                    setEditId("");
                    setForm(EMPTY);
                    setImageFile(null);
                    setImagePreview("");
                    setView("products");
                  }}
                >
                  Cancel
                </button>
              )}
            </div>
            <form className="form-wrap" onSubmit={handleSubmit}>
              <div className="field">
                <label>Product Name *</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Diamond Tennis Bracelet"
                  value={form.name}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, name: e.target.value }))
                  }
                />
              </div>
              <div className="field">
                <label>Price</label>
                <input
                  type="text"
                  placeholder="e.g. 2,500 AED"
                  value={form.price}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, price: e.target.value }))
                  }
                />
              </div>
              <div className="field">
                <label>Photo</label>
                <label className="file-zone" htmlFor="img-pick">
                  {imagePreview || form.imageUrl ? (
                    <img
                      src={imagePreview || form.imageUrl}
                      alt="preview"
                      className="img-preview"
                    />
                  ) : (
                    <div className="file-placeholder">
                      <span className="file-icon">🖼️</span>
                      <span className="file-hint">
                        Click to choose an image
                      </span>
                      <span className="file-sub">JPG, PNG, WEBP</span>
                    </div>
                  )}
                </label>
                <input
                  id="img-pick"
                  type="file"
                  accept="image/*"
                  onChange={handleImage}
                  style={{ display: "none" }}
                />
                {(imagePreview || form.imageUrl) && (
                  <button
                    type="button"
                    className="btn-text mt4"
                    onClick={() => {
                      if (imagePreview) URL.revokeObjectURL(imagePreview);
                      setImageFile(null);
                      setImagePreview("");
                      setForm((f) => ({
                        ...f,
                        imageUrl: "",
                      }));
                    }}
                  >
                    Remove image
                  </button>
                )}
              </div>
              <div className="field">
                <label>Description</label>
                <textarea
                  rows={4}
                  placeholder="Write a short description…"
                  value={form.details}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, details: e.target.value }))
                  }
                />
              </div>
              <button
                type="submit"
                className="btn-primary btn-block"
                disabled={submitting}
              >
                {submitting
                  ? "Saving…"
                  : editId
                    ? "Save Changes"
                    : "Add Product"}
              </button>
            </form>
          </section>
        )}

        {/* CHANNELS */}
        {view === "channels" && (
          <section>
            <div className="page-head">
              <div>
                <h1>Channels</h1>
                <p className="sub">{channels.length} connected channels</p>
              </div>
            </div>

            <div className="two-col">
              <div>
                <div className="block-card">
                  <h3 className="block-title">Add Channel</h3>
                  <form onSubmit={addChannel} className="inline-form">
                    <input
                      type="text"
                      placeholder="@channel or -100123456…"
                      value={chInput}
                      onChange={(e) => setChInput(e.target.value)}
                      required
                    />
                    <button type="submit" className="btn-primary">
                      Add
                    </button>
                  </form>
                </div>

                <div className="block-card mt">
                  <h3 className="block-title">Add Subscribers</h3>
                  <form onSubmit={saveSubscribers}>
                    <div className="field">
                      <label>Channel</label>
                      <select
                        value={subForm.channelId}
                        onChange={(e) =>
                          setSubForm((s) => ({
                            ...s,
                            channelId: e.target.value,
                          }))
                        }
                      >
                        {channels.map((c) => (
                          <option key={c.id} value={c.channelIdNormalized}>
                            {c.chatTitle || c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label>Phone Numbers (one per line)</label>
                      <textarea
                        rows={5}
                        placeholder={"+971501234567\n+971509876543"}
                        value={subForm.rawNumbers}
                        onChange={(e) =>
                          setSubForm((s) => ({
                            ...s,
                            rawNumbers: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <button
                      type="submit"
                      className="btn-primary btn-block"
                      disabled={savingSub}
                    >
                      {savingSub ? "Saving…" : "Add Subscribers"}
                    </button>
                  </form>
                </div>

                <div className="block-card mt">
                  <h3 className="block-title">Join Invite Links</h3>
                  <form onSubmit={generateJoinInvites}>
                    <div className="field">
                      <label>Channel</label>
                      <select
                        value={joinForm.channelId}
                        onChange={(e) =>
                          setJoinForm((s) => ({
                            ...s,
                            channelId: e.target.value,
                          }))
                        }
                      >
                        {channels.map((c) => (
                          <option key={c.id} value={c.channelIdNormalized}>
                            {c.chatTitle || c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label>Expire in Seconds</label>
                      <input
                        type="number"
                        min="1"
                        placeholder="3600"
                        value={joinForm.expireSeconds}
                        onChange={(e) =>
                          setJoinForm((s) => ({
                            ...s,
                            expireSeconds: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className="field">
                      <label>Phone Numbers</label>
                      <textarea
                        rows={5}
                        placeholder={"+919900001111\n+919900002222"}
                        value={joinForm.rawNumbers}
                        onChange={(e) =>
                          setJoinForm((s) => ({
                            ...s,
                            rawNumbers: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className="join-actions">
                      <button
                        type="submit"
                        className="btn-primary"
                        disabled={savingJoin || channels.length === 0}
                      >
                        {savingJoin ? "Generating..." : "Generate Links"}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={loadJoinInviteStatus}
                        disabled={loadingJoin || channels.length === 0}
                      >
                        {loadingJoin ? "Loading..." : "Check Status"}
                      </button>
                    </div>
                    <p className="sub join-note">
                      Telegram bot cannot DM by phone number; share generated
                      invite link via SMS/WhatsApp/etc.
                    </p>
                  </form>
                </div>
              </div>

              <div>
                {channels.length === 0 ? (
                  <div className="center-state small">
                    <p className="sub">No channels yet</p>
                  </div>
                ) : (
                  <div className="ch-list">
                    {channels.map((c) => (
                      <div key={c.id} className="ch-row">
                        <div className="ch-icon">📡</div>
                        <div className="ch-info">
                          <strong>{c.chatTitle || c.name}</strong>
                          <span className="sub">{c.channelIdNormalized}</span>
                        </div>
                        <button
                          className="rm-btn"
                          onClick={() => removeChannel(c.id)}
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="block-card mt">
                  <div className="join-head">
                    <h3 className="block-title">Generated Invite Links</h3>
                    {joinRows.length > 0 && (
                      <button
                        type="button"
                        className="btn-text"
                        onClick={() =>
                          copyText(
                            joinRows
                              .filter((r) => r.inviteLink)
                              .map((r) => `${r.number},${r.inviteLink}`)
                              .join("\n"),
                            "All links copied",
                          )
                        }
                      >
                        Copy All
                      </button>
                    )}
                  </div>

                  {joinRows.length === 0 ? (
                    <p className="sub">No invite links loaded yet.</p>
                  ) : (
                    <div className="join-table-wrap">
                      <table className="join-table">
                        <thead>
                          <tr>
                            <th>Number</th>
                            <th>Status</th>
                            <th>Expires At</th>
                            <th>Invite Link</th>
                            <th>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {joinRows.map((row) => (
                            <tr key={row.id}>
                              <td>{row.number || "Unknown number"}</td>
                              <td>
                                <span className={`status-pill ${statusClass(row.status)}`}>
                                  {row.status || "n/a"}
                                </span>
                                {row.error && (
                                  <div className="join-err">{row.error}</div>
                                )}
                              </td>
                              <td>{formatDateTime(row.expiresAt)}</td>
                              <td>
                                {row.inviteLink ? (
                                  <a
                                    href={row.inviteLink}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="join-link"
                                  >
                                    {row.inviteLink}
                                  </a>
                                ) : (
                                  <span className="sub">No link</span>
                                )}
                              </td>
                              <td>
                                <div className="join-side">
                                  {row.inviteLink && (
                                    <>
                                      <button
                                        type="button"
                                        className="btn-text"
                                        onClick={() =>
                                          copyText(row.inviteLink, "Link copied")
                                        }
                                      >
                                        Copy
                                      </button>
                                      <button
                                        type="button"
                                        className="btn-text"
                                        onClick={() => shareInviteLink(row)}
                                      >
                                        Share
                                      </button>
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* ── MODAL ── */}
      {modal && (
        <div className="overlay" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <p className="modal-icon">🎉</p>
            <h2>Broadcast Complete</h2>
            <div className="modal-row">
              <div className="modal-stat">
                <span className="modal-num ok">{modal.sent}</span>
                <span className="sub">Sent</span>
              </div>
              <div className="modal-stat">
                <span className="modal-num fail">{modal.failed}</span>
                <span className="sub">Failed</span>
              </div>
            </div>
            <button
              className="btn-primary btn-block"
              onClick={() => setModal(null)}
            >
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
