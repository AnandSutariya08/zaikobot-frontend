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
  imageBase64: "",
  imageMime: "",
  imageFileName: "",
};

export default function App() {
  const [view, setView] = useState("products");
  const [products, setProducts] = useState([]);
  const [selected, setSelected] = useState({});
  const [form, setForm] = useState(EMPTY);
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
    expireMinutes: "60",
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

  async function handleImage(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      notify("error", "Select an image file");
      return;
    }
    const url = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(String(r.result || ""));
      r.onerror = rej;
      r.readAsDataURL(file);
    });
    setForm((f) => ({
      ...f,
      imageBase64: url,
      imageMime: file.type,
      imageFileName: file.name,
      imageUrl: "",
    }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    let d;
    if (editId) {
      d = await apiUpdateProduct(editId, form);
    } else {
      d = await apiAddProduct(form);
    }
    setSubmitting(false);
    if (!d.ok) {
      notify("error", d.error || "Failed");
      return;
    }
    notify("success", editId ? "Product updated!" : "Product added!");
    setForm(EMPTY);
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
      imageBase64: p.imageBase64 || "",
      imageMime: p.imageMime || "",
      imageFileName: p.imageFileName || "",
    });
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
      everyMinutes: s / 60,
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
      payload?.invites ||
      payload?.links ||
      payload?.items ||
      payload?.results ||
      [];
    if (!Array.isArray(source)) return [];

    return source.map((row, idx) => ({
      id: row?.id || row?._id || `${idx}-${row?.number || ""}`,
      number:
        row?.number ||
        row?.phoneNumber ||
        row?.rawNumber ||
        row?.msisdn ||
        row?.subscriber ||
        "",
      inviteLink: row?.inviteLink || row?.link || row?.url || "",
      status: row?.status || (row?.inviteLink || row?.link ? "created" : "n/a"),
      error: row?.error || row?.reason || "",
    }));
  }

  async function generateJoinInvites(e) {
    e.preventDefault();
    if (!joinForm.channelId || !joinForm.rawNumbers.trim()) {
      notify("error", "Fill channel and numbers");
      return;
    }

    const expireMinutesRaw = String(joinForm.expireMinutes || "").trim();
    const expireMinutes = Number(expireMinutesRaw);
    if (expireMinutesRaw && (Number.isNaN(expireMinutes) || expireMinutes < 1)) {
      notify("error", "Expire minutes should be at least 1");
      return;
    }

    setSavingJoin(true);
    const payload = {
      channelId: joinForm.channelId,
      rawNumbers: joinForm.rawNumbers,
    };
    if (expireMinutesRaw) payload.expireMinutes = expireMinutes;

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
                    setEditId("");
                    setForm(EMPTY);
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
                          p.imageBase64 ||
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
                        <p className="card-price">{p.price}</p>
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
                              Every {Math.max(1, Math.round((iv.everyMinutes || 0) * 60))}sec ·{" "}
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
                              p.imageBase64 ||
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
                            <p className="mini-price">{p.price}</p>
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
                    setEditId("");
                    setForm(EMPTY);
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
                  {form.imageBase64 || form.imageUrl ? (
                    <img
                      src={form.imageBase64 || form.imageUrl}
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
                {(form.imageBase64 || form.imageUrl) && (
                  <button
                    type="button"
                    className="btn-text mt4"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        imageBase64: "",
                        imageUrl: "",
                        imageMime: "",
                        imageFileName: "",
                      }))
                    }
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
                      <label>Expire in Minutes</label>
                      <input
                        type="number"
                        min="1"
                        placeholder="60"
                        value={joinForm.expireMinutes}
                        onChange={(e) =>
                          setJoinForm((s) => ({
                            ...s,
                            expireMinutes: e.target.value,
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
                      Telegram approval here is based on issued link usage, not
                      strict phone-owner identity verification.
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
                    <div className="join-list">
                      {joinRows.map((row) => (
                        <div key={row.id} className="join-row">
                          <div className="join-main">
                            <strong>{row.number || "Unknown number"}</strong>
                            <span className="sub">{row.status}</span>
                            {row.error && (
                              <span className="sub join-err">{row.error}</span>
                            )}
                          </div>
                          <div className="join-side">
                            {row.inviteLink ? (
                              <>
                                <a
                                  href={row.inviteLink}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="btn-text"
                                >
                                  Open
                                </a>
                                <button
                                  type="button"
                                  className="btn-text"
                                  onClick={() =>
                                    copyText(row.inviteLink, "Link copied")
                                  }
                                >
                                  Copy
                                </button>
                              </>
                            ) : (
                              <span className="sub">No link</span>
                            )}
                          </div>
                        </div>
                      ))}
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
