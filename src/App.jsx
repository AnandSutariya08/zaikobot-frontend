import { useEffect, useMemo, useState } from "react";
import {
  apiAddChannel,
  apiAddProduct,
  apiBulkAddSubscribers,
  apiBulkCreateJoinInvites,
  apiCreateInterval,
  apiCreateProductGroup,
  apiCreateSchedule,
  apiDeleteChannel,
  apiDeleteProduct,
  apiDeleteProductGroup,
  apiDeleteSchedule,
  apiGetChannels,
  apiGetIntervals,
  apiGetJoinInvitesStatus,
  apiGetProductGroups,
  apiGetProducts,
  apiGetSchedules,
  apiGetSubscribers,
  apiHealthCheck,
  apiSendProducts,
  apiStartInterval,
  apiStopInterval,
  apiTelegramCheck,
  apiUpdateProduct,
  apiUpdateProductGroup,
  getProductImageFallbackUrl,
} from "./api";
import { Icon } from "./icons";
import {
  Document as PdfDocument,
  Image as PdfImage,
  Page,
  StyleSheet,
  Text,
  View,
  pdf,
} from "@react-pdf/renderer";

async function readBlobAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function loadImageForTablePdf(url, fallbackUrl = "") {
  const candidates = [url, fallbackUrl].filter(Boolean);
  for (const candidate of candidates) {
    if (candidate.startsWith("data:image/")) return candidate;
    try {
      const response = await fetch(candidate);
      if (!response.ok) continue;
      const blob = await response.blob();
      if (!blob.type.startsWith("image/")) continue;
      return await readBlobAsDataUrl(blob);
    } catch {
      // Try next candidate
    }
  }
  return null;
}

async function mapWithConcurrency(items, limit, mapper) {
  const normalizedLimit = Math.max(1, Number(limit) || 1);
  const results = new Array(items.length);
  let index = 0;

  async function worker() {
    while (true) {
      const current = index;
      index += 1;
      if (current >= items.length) return;
      results[current] = await mapper(items[current], current);
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(normalizedLimit, items.length) }, () => worker()),
  );
  return results;
}

const pdfStyles = StyleSheet.create({
  page: {
    paddingTop: 28,
    paddingHorizontal: 24,
    paddingBottom: 28,
    fontSize: 9,
    color: "#0f172a",
  },
  title: {
    fontSize: 15,
    fontWeight: 700,
    marginBottom: 4,
  },
  meta: {
    fontSize: 9,
    color: "#475569",
    marginBottom: 10,
  },
  table: {
    borderWidth: 1,
    borderColor: "#cbd5e1",
  },
  row: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  headerRow: {
    backgroundColor: "#f1f5f9",
  },
  cell: {
    paddingVertical: 6,
    paddingHorizontal: 6,
    borderRightWidth: 1,
    borderRightColor: "#e2e8f0",
  },
  noCol: { width: "8%" },
  nameCol: { width: "24%" },
  priceCol: { width: "14%" },
  detailsCol: { width: "34%" },
  imageCol: { width: "20%", borderRightWidth: 0 },
  imageWrap: {
    width: 48,
    height: 48,
    justifyContent: "center",
    alignItems: "center",
  },
  imageThumb: {
    width: 46,
    height: 46,
    objectFit: "contain",
  },
  headText: {
    fontSize: 9,
    fontWeight: 700,
  },
  bodyText: {
    fontSize: 8.5,
    lineHeight: 1.25,
  },
});

function shortText(value, maxLen) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (!text) return "-";
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen - 1)}...`;
}

function ProductTablePdf({ rows, generatedAt }) {
  return (
    <PdfDocument>
      <Page size="A4" style={pdfStyles.page}>
        <Text style={pdfStyles.title}>Product Catalog (Table View)</Text>
        <Text style={pdfStyles.meta}>
          Generated {generatedAt} | {rows.length} product(s)
        </Text>

        <View style={pdfStyles.table}>
          <View style={[pdfStyles.row, pdfStyles.headerRow]} fixed>
            <View style={[pdfStyles.cell, pdfStyles.noCol]}>
              <Text style={pdfStyles.headText}>No</Text>
            </View>
            <View style={[pdfStyles.cell, pdfStyles.nameCol]}>
              <Text style={pdfStyles.headText}>Product</Text>
            </View>
            <View style={[pdfStyles.cell, pdfStyles.priceCol]}>
              <Text style={pdfStyles.headText}>Price</Text>
            </View>
            <View style={[pdfStyles.cell, pdfStyles.detailsCol]}>
              <Text style={pdfStyles.headText}>Details</Text>
            </View>
            <View style={[pdfStyles.cell, pdfStyles.imageCol]}>
              <Text style={pdfStyles.headText}>Image</Text>
            </View>
          </View>

          {rows.map((row) => (
            <View key={row.id} style={pdfStyles.row} wrap={false}>
              <View style={[pdfStyles.cell, pdfStyles.noCol]}>
                <Text style={pdfStyles.bodyText}>{row.no}</Text>
              </View>
              <View style={[pdfStyles.cell, pdfStyles.nameCol]}>
                <Text style={pdfStyles.bodyText}>{row.name}</Text>
              </View>
              <View style={[pdfStyles.cell, pdfStyles.priceCol]}>
                <Text style={pdfStyles.bodyText}>{row.price}</Text>
              </View>
              <View style={[pdfStyles.cell, pdfStyles.detailsCol]}>
                <Text style={pdfStyles.bodyText}>{row.details}</Text>
              </View>
              <View style={[pdfStyles.cell, pdfStyles.imageCol]}>
                <View style={pdfStyles.imageWrap}>
                  {row.imageSrc ? (
                    <PdfImage src={row.imageSrc} style={pdfStyles.imageThumb} />
                  ) : (
                    <Text style={pdfStyles.bodyText}>No image</Text>
                  )}
                </View>
              </View>
            </View>
          ))}
        </View>
      </Page>
    </PdfDocument>
  );
}

const EMPTY = {
  name: "",
  price: "",
  details: "",
  imageUrl: "",
};

const EMPTY_GROUP_FORM = {
  id: "",
  name: "",
  selected: {},
};

const RANGE_SIZE = 100;
const PRODUCTS_PAGE_SIZE = 60;
const MAX_IMAGE_DATA_URL_CHARS = 12 * 1024 * 1024;
const CLIENT_COMPRESS_THRESHOLD_BYTES = 1024 * 1024;
const MAX_CLIENT_IMAGE_DIM = 1600;

function buildIndexRanges(total, step = RANGE_SIZE) {
  const ranges = [];
  for (let start = 0; start < total; start += step) {
    const end = Math.min(start + step, total);
    ranges.push({
      key: `${start}-${end}`,
      start,
      end,
      label: `${start}-${end}`,
    });
  }
  return ranges;
}

function filterItemsByRanges(items, ranges, selectedRangesMap) {
  const active = ranges.filter((r) => selectedRangesMap[r.key]);
  if (!active.length) return items;
  return items.filter((_, idx) => active.some((r) => idx >= r.start && idx < r.end));
}

function getProductImageSrc(product) {
  return String(product?.imageUrl || product?.imageBase64 || "").trim();
}

function handleProductImgError(e, productId, placeholderUrl) {
  const img = e.currentTarget;
  const fallback = productId ? getProductImageFallbackUrl(productId) : "";
  const alreadyProxy =
    productId && img.src.includes(`/api/products/${encodeURIComponent(String(productId))}/image`);
  if (fallback && !img.dataset.proxyTried && !alreadyProxy) {
    img.dataset.proxyTried = "1";
    img.src = fallback;
    return;
  }
  img.onerror = null;
  img.src = placeholderUrl;
}

function isIntervalActive(iv) {
  return iv?.status === "active" || Boolean(iv?.active);
}

function getIntervalSeconds(iv) {
  const raw = iv?.everySeconds ?? (iv?.everyMinutes ? Math.round(iv.everyMinutes * 60) : 3);
  return Math.max(3, Number(raw) || 3);
}

async function readOptimizedImage(file) {
  const originalUrl = await new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result || ""));
    r.onerror = rej;
    r.readAsDataURL(file);
  });

  if (
    file.size <= CLIENT_COMPRESS_THRESHOLD_BYTES ||
    file.type === "image/gif" ||
    file.type === "image/svg+xml"
  ) {
    return { url: originalUrl, mime: file.type || "image/jpeg" };
  }

  try {
    const img = await new Promise((res, rej) => {
      const el = new Image();
      el.onload = () => res(el);
      el.onerror = rej;
      el.src = originalUrl;
    });
    const scale = Math.min(1, MAX_CLIENT_IMAGE_DIM / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round((img.width || 1) * scale));
    const height = Math.max(1, Math.round((img.height || 1) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { url: originalUrl, mime: file.type || "image/jpeg" };
    ctx.drawImage(img, 0, 0, width, height);

    const targetMime = file.type === "image/png" ? "image/webp" : "image/jpeg";
    const compressedUrl = canvas.toDataURL(targetMime, 0.86);
    if (compressedUrl && compressedUrl.length < originalUrl.length) {
      return { url: compressedUrl, mime: targetMime };
    }
  } catch {
    // Fall back to original Data URL if canvas conversion fails.
  }

  return { url: originalUrl, mime: file.type || "image/jpeg" };
}

const NAV_GROUPS = [
  {
    title: "Overview",
    items: [{ id: "dashboard", label: "Dashboard", icon: "dashboard" }],
  },
  {
    title: "Catalog",
    items: [
      { id: "products", label: "Products", icon: "products", countKey: "products" },
      { id: "product-groups", label: "Product Groups", icon: "groups", countKey: "groups" },
      { id: "add", label: "Add Product", icon: "plus" },
    ],
  },
  {
    title: "Content & control",
    items: [
      { id: "broadcast", label: "Broadcast", icon: "broadcast", countKey: "selected" },
      { id: "schedules", label: "Schedules", icon: "schedules", countKey: "pendingSchedules" },
    ],
  },
  {
    title: "Operations",
    items: [{ id: "channels", label: "Channels", icon: "channels", countKey: "channels" }],
  },
];

const VIEW_META = {
  dashboard: { group: "Overview", title: "Dashboard", sub: "Catalog & Telegram overview · updating live" },
  products: { group: "Catalog", title: "Product Catalog", sub: "Search, filter, export PDF, and manage products" },
  "product-groups": { group: "Catalog", title: "Product Groups", sub: "Group products for fast multi-item broadcasts" },
  add: { group: "Catalog", title: "Add Product", sub: "Fill in product information and photo" },
  broadcast: { group: "Content & control", title: "Broadcast", sub: "Send products/groups or manage auto-send intervals" },
  schedules: { group: "Content & control", title: "Schedules", sub: "Timed Telegram broadcasts and job history" },
  channels: { group: "Operations", title: "Channels", sub: "Connected channels, subscribers, and join invite links" },
};

export default function App() {
  const [view, setView] = useState("dashboard");
  const [mobileMenu, setMobileMenu] = useState(false);
  const [products, setProducts] = useState([]);
  const [productSearch, setProductSearch] = useState("");
  const [productPage, setProductPage] = useState(1);
  const [showAllProducts, setShowAllProducts] = useState(false);
  const [selected, setSelected] = useState({});
  const [form, setForm] = useState(EMPTY);
  const [imageFile, setImageFile] = useState(null);
  const [imageMimeOverride, setImageMimeOverride] = useState("");
  const [imageBase64Override, setImageBase64Override] = useState("");
  const [imagePreview, setImagePreview] = useState("");
  const [imageRemoved, setImageRemoved] = useState(false);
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
  const [groups, setGroups] = useState([]);
  const [selGroups, setSelGroups] = useState({});
  const [channels, setChannels] = useState([]);
  const [selCh, setSelCh] = useState({});
  const [chInput, setChInput] = useState("");
  const [subscribers, setSubscribers] = useState([]);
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
  const [schedules, setSchedules] = useState([]);
  const [scheduleForm, setScheduleForm] = useState({ channelId: "", sendAt: "" });
  const [savingSched, setSavingSched] = useState(false);
  const [seconds, setSeconds] = useState("3");
  const [savingInt, setSavingInt] = useState(false);
  const [modal, setModal] = useState(null);
  const [groupModal, setGroupModal] = useState(null);
  const [groupSaving, setGroupSaving] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [broadcastSearch, setBroadcastSearch] = useState("");
  const [broadcastRangeFilter, setBroadcastRangeFilter] = useState({});
  const [groupSearch, setGroupSearch] = useState("");
  const [groupRangeFilter, setGroupRangeFilter] = useState({});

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
  const selGroupIds = useMemo(
    () =>
      Object.entries(selGroups)
        .filter(([, v]) => v)
        .map(([k]) => k),
    [selGroups],
  );
  const productById = useMemo(() => {
    const map = {};
    products.forEach((p) => {
      map[p.id] = p;
    });
    return map;
  }, [products]);

  const filteredCatalogProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        String(p.name || "").toLowerCase().includes(q) ||
        String(p.price || "").toLowerCase().includes(q) ||
        String(p.details || "").toLowerCase().includes(q),
    );
  }, [products, productSearch]);

  const totalProductPages = Math.max(
    1,
    Math.ceil(filteredCatalogProducts.length / PRODUCTS_PAGE_SIZE),
  );
  const safeProductPage = Math.min(productPage, totalProductPages);
  const visibleCatalogProducts = useMemo(() => {
    if (showAllProducts || productSearch.trim()) return filteredCatalogProducts;
    const start = (safeProductPage - 1) * PRODUCTS_PAGE_SIZE;
    return filteredCatalogProducts.slice(start, start + PRODUCTS_PAGE_SIZE);
  }, [filteredCatalogProducts, safeProductPage, showAllProducts, productSearch]);

  const productsWithImages = useMemo(
    () => products.filter((p) => Boolean(getProductImageSrc(p))),
    [products],
  );
  const productsWithoutImages = useMemo(
    () => products.filter((p) => !getProductImageSrc(p)),
    [products],
  );
  const activeIntervals = useMemo(
    () => intervals.filter((iv) => isIntervalActive(iv)),
    [intervals],
  );
  const pendingSchedules = useMemo(
    () => schedules.filter((s) => s.status === "pending"),
    [schedules],
  );

  const selectedGroupProductsCount = selIds.length;
  const selectedGroupProductIds = useMemo(() => {
    const ids = new Set();
    selGroupIds.forEach((groupId) => {
      const group = groups.find((g) => g.id === groupId);
      (group?.productIds || []).forEach((pid) => ids.add(pid));
    });
    return ids;
  }, [groups, selGroupIds]);
  const broadcastProducts = useMemo(() => {
    if (!selGroupIds.length) return products;
    return products.filter((p) => selectedGroupProductIds.has(p.id));
  }, [products, selGroupIds.length, selectedGroupProductIds]);
  const canSendOrSchedule = selChIds.length > 0 && selIds.length > 0;
  const groupModalProductIds = useMemo(() => {
    if (!groupModal) return [];
    return Object.entries(groupModal.selected)
      .filter(([, v]) => v)
      .map(([id]) => id);
  }, [groupModal]);
  const filteredBroadcastProducts = useMemo(() => {
    if (!broadcastSearch.trim()) return broadcastProducts;
    const q = broadcastSearch.toLowerCase();
    return broadcastProducts.filter(
      (p) =>
        (p.name || "").toLowerCase().includes(q) ||
        (p.price || "").toLowerCase().includes(q),
    );
  }, [broadcastProducts, broadcastSearch]);
  const broadcastRanges = useMemo(
    () => buildIndexRanges(filteredBroadcastProducts.length),
    [filteredBroadcastProducts.length],
  );
  const rangeFilteredBroadcastProducts = useMemo(
    () =>
      filterItemsByRanges(
        filteredBroadcastProducts,
        broadcastRanges,
        broadcastRangeFilter,
      ),
    [filteredBroadcastProducts, broadcastRanges, broadcastRangeFilter],
  );
  const filteredGroupProducts = useMemo(() => {
    if (!groupSearch.trim()) return products;
    const q = groupSearch.toLowerCase();
    return products.filter(
      (p) =>
        (p.name || "").toLowerCase().includes(q) ||
        (p.price || "").toLowerCase().includes(q),
    );
  }, [products, groupSearch]);
  const groupRanges = useMemo(
    () => buildIndexRanges(filteredGroupProducts.length),
    [filteredGroupProducts.length],
  );
  const rangeFilteredGroupProducts = useMemo(
    () => filterItemsByRanges(filteredGroupProducts, groupRanges, groupRangeFilter),
    [filteredGroupProducts, groupRanges, groupRangeFilter],
  );
  const visibleSelectedCount = useMemo(
    () => rangeFilteredBroadcastProducts.filter((p) => selected[p.id]).length,
    [rangeFilteredBroadcastProducts, selected],
  );

  const recentJobs = useMemo(() => {
    const schedJobs = schedules.map((s) => ({
      id: `sched-${s.id}`,
      action: "Schedule",
      target: s.channelName || s.channelId,
      status:
        s.status === "completed"
          ? "succeeded"
          : s.status === "completed_with_errors"
            ? "partial"
            : s.status,
      done: s.sent || 0,
      failed: s.failed || 0,
      total: s.productIds?.length || 0,
      by: "scheduler",
      createdAt: s.finishedAt || s.createdAt || s.sendAt,
    }));
    const intJobs = intervals.map((iv) => ({
      id: `int-${iv.id}`,
      action: `Auto (${getIntervalSeconds(iv)}s)`,
      target: `${iv.channelIds?.length || 0} channel(s)`,
      status: isIntervalActive(iv) ? "active" : "stopped",
      done: iv.sent || 0,
      failed: iv.failed || 0,
      total: (iv.productIds?.length || 0) + (iv.groupIds?.length || 0),
      by: "auto-send",
      createdAt: iv.lastRunAt || iv.createdAt,
    }));
    return [...schedJobs, ...intJobs]
      .sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())
      .slice(0, 8);
  }, [schedules, intervals]);

  function notify(type, text) {
    setFlash({ type, text });
    setTimeout(() => setFlash(null), 4000);
  }

  function formatDateTime(value) {
    if (!value) return "-";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "-";
    return d.toLocaleString();
  }

  function statusClass(status) {
    const s = String(status || "").toLowerCase();
    if (s === "approved" || s === "succeeded" || s === "active") return "pill-green";
    if (s.includes("fail") || s.includes("error")) return "pill-red";
    if (s === "issued" || s === "pending" || s === "partial") return "pill-amber";
    return "pill-slate";
  }

  async function loadAll() {
    setLoading(true);
    const [p, ch, iv, grp, sc, sub] = await Promise.all([
      apiGetProducts(),
      apiGetChannels(),
      apiGetIntervals(),
      apiGetProductGroups(),
      apiGetSchedules(),
      apiGetSubscribers(),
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
      if (list.length) {
        setSubForm((s) => (s.channelId ? s : { ...s, channelId: list[0].channelIdNormalized }));
        setJoinForm((s) => (s.channelId ? s : { ...s, channelId: list[0].channelIdNormalized }));
        setScheduleForm((s) => (s.channelId ? s : { ...s, channelId: list[0].channelIdNormalized }));
      }
    }
    if (iv.ok) setIntervals(iv.intervals || []);
    if (grp.ok) {
      const list = grp.groups || [];
      setGroups(list);
      setSelGroups((prev) => {
        const next = {};
        list.forEach((g) => {
          if (prev[g.id]) next[g.id] = true;
        });
        return next;
      });
    }
    if (sc.ok) setSchedules(sc.schedules || []);
    if (sub.ok) setSubscribers(sub.subscribers || []);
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

  async function refreshAll() {
    await Promise.all([loadAll(), checkTg()]);
    notify("success", "Synced with server");
  }

  useEffect(() => {
    loadAll();
    checkTg();
    const ping = setInterval(() => apiHealthCheck().catch(() => {}), 10 * 60 * 1000);
    return () => clearInterval(ping);
  }, []);

  useEffect(
    () => () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    },
    [imagePreview],
  );

  useEffect(() => {
    if (!selGroupIds.length) return;
    const next = {};
    selectedGroupProductIds.forEach((id) => {
      next[id] = true;
    });
    setSelected(next);
  }, [selGroupIds, selectedGroupProductIds]);

  useEffect(() => {
    setBroadcastRangeFilter({});
  }, [selGroupIds]);

  useEffect(() => {
    setProductPage(1);
  }, [productSearch]);

  function navigateTo(nextView) {
    setView(nextView);
    setMobileMenu(false);
    if (nextView !== "add" && editId) {
      setEditId("");
      setForm(EMPTY);
      setImageFile(null);
      setImageBase64Override("");
      setImageMimeOverride("");
      setImageRemoved(false);
    }
  }

  async function handleImage(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      notify("error", "Select an image file");
      return;
    }
    const { url: dataUrl, mime } = await readOptimizedImage(file);
    if (dataUrl.length > MAX_IMAGE_DATA_URL_CHARS) {
      notify("error", "Image is too large (max ~9MB). Please pick a smaller file.");
      return;
    }
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    const previewUrl = URL.createObjectURL(file);
    setImageFile(file);
    setImageBase64Override(dataUrl);
    setImageMimeOverride(mime);
    setImagePreview(previewUrl);
    setImageRemoved(false);
    setForm((f) => ({
      ...f,
      imageUrl: "",
    }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    const payload = {
      name: form.name,
      price: form.price,
      details: form.details,
    };

    if (imageFile && imageBase64Override) {
      payload.imageBase64 = imageBase64Override;
      payload.imageMime = imageMimeOverride || imageFile.type;
      payload.imageFileName = imageFile.name;
    } else if (imageRemoved) {
      payload.imageUrl = "";
    } else if (form.imageUrl && !form.imageUrl.startsWith("data:")) {
      payload.imageUrl = form.imageUrl;
    }

    const d = editId
      ? await apiUpdateProduct(editId, payload)
      : await apiAddProduct(payload);
    setSubmitting(false);
    if (!d.ok) {
      notify("error", d.error || "Failed");
      return;
    }
    notify("success", editId ? "Product updated!" : "Product added!");
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setForm(EMPTY);
    setImageFile(null);
    setImageBase64Override("");
    setImageMimeOverride("");
    setImagePreview("");
    setImageRemoved(false);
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
      imageUrl: getProductImageSrc(p),
    });
    if (imagePreview) URL.revokeObjectURL(imagePreview);
    setImageFile(null);
    setImageBase64Override("");
    setImageMimeOverride("");
    setImagePreview("");
    setImageRemoved(false);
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
    notify("success", "Product deleted");
    loadAll();
  }

  function openCreateGroup() {
    setGroupModal({ ...EMPTY_GROUP_FORM });
    setGroupSearch("");
    setGroupRangeFilter({});
  }

  function openEditGroup(group) {
    const selectedMap = {};
    (group.productIds || []).forEach((pid) => {
      selectedMap[pid] = true;
    });
    setGroupModal({
      id: group.id,
      name: group.name || "",
      selected: selectedMap,
    });
    setGroupSearch("");
    setGroupRangeFilter({});
  }

  function closeGroupModal() {
    if (groupSaving) return;
    setGroupModal(null);
    setGroupSearch("");
    setGroupRangeFilter({});
  }

  async function saveGroup(e) {
    e.preventDefault();
    if (!groupModal) return;

    const name = groupModal.name.trim();
    const productIds = Object.entries(groupModal.selected)
      .filter(([, v]) => v)
      .map(([id]) => id);

    if (!name) {
      notify("error", "Group name is required");
      return;
    }
    setGroupSaving(true);
    const payload = { name, productIds };
    const d = groupModal.id
      ? await apiUpdateProductGroup(groupModal.id, payload)
      : await apiCreateProductGroup(payload);
    setGroupSaving(false);

    if (!d.ok) {
      notify("error", d.error || "Failed to save group");
      return;
    }

    notify("success", groupModal.id ? "Group updated" : "Group created");
    setGroupModal(null);
    loadAll();
  }

  async function removeGroup(id) {
    if (!confirm("Delete this product group?")) return;
    const d = await apiDeleteProductGroup(id);
    if (!d.ok) {
      notify("error", d.error || "Failed");
      return;
    }
    setSelGroups((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
    notify("success", "Group deleted");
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
    const d = await apiSendProducts({
      groupIds: [],
      productIds: selIds,
      channelIds: selChIds,
    });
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
    setSelGroups({});
  }

  async function startAuto() {
    if (!selIds.length || !selChIds.length) {
      notify("error", "Select products and channels");
      return;
    }
    const s = Number(seconds);
    if (isNaN(s) || s < 3) {
      notify("error", "Min 3 seconds");
      return;
    }
    setSavingInt(true);
    const d = await apiCreateInterval({
      groupIds: [],
      productIds: selIds,
      channelIds: selChIds,
      everySeconds: s,
    });
    setSavingInt(false);
    if (!d.ok) {
      notify("error", d.error || "Failed");
      return;
    }
    notify("success", `Auto-send every ${s}s started`);
    loadAll();
  }

  async function toggleAuto(iv) {
    if (isIntervalActive(iv)) {
      await apiStopInterval(iv.id);
      notify("success", "Auto-send paused");
    } else {
      await apiStartInterval(iv.id);
      notify("success", "Auto-send started");
    }
    loadAll();
  }

  async function createSchedule(e) {
    e.preventDefault();
    if (!selIds.length) {
      notify("error", "Select products first (in Products or Broadcast)");
      return;
    }
    if (!scheduleForm.channelId || !scheduleForm.sendAt) {
      notify("error", "Select a channel and date/time");
      return;
    }
    setSavingSched(true);
    const d = await apiCreateSchedule({
      channelId: scheduleForm.channelId,
      productIds: selIds,
      sendAt: new Date(scheduleForm.sendAt).toISOString(),
    });
    setSavingSched(false);
    if (!d.ok) {
      notify("error", d.error || "Failed to schedule");
      return;
    }
    setScheduleForm((s) => ({ ...s, sendAt: "" }));
    notify("success", "Broadcast scheduled");
    loadAll();
  }

  async function removeSchedule(id) {
    const d = await apiDeleteSchedule(id);
    if (!d.ok) {
      notify("error", d.error || "Failed");
      return;
    }
    notify("success", "Schedule removed");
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
    notify("success", "Channel added");
    loadAll();
  }

  async function removeChannel(id) {
    if (!confirm("Remove this channel?")) return;
    const d = await apiDeleteChannel(id);
    if (!d.ok) {
      notify("error", d.error || "Failed");
      return;
    }
    notify("success", "Channel removed");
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
    loadAll();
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
        row?.status ||
        row?.lifecycle ||
        row?.state ||
        (row?.inviteLink || row?.link ? "issued" : "n/a"),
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

  async function downloadProductsPdf() {
    const sourceProducts = selIds.length
      ? products.filter((p) => selected[p.id])
      : filteredCatalogProducts;
    if (!sourceProducts.length) {
      notify("error", "No products available to export");
      return;
    }

    setDownloadingPdf(true);
    try {
      const generatedAt = new Date().toLocaleString();
      const imageCache = new Map();
      const rows = await mapWithConcurrency(sourceProducts, 3, async (product, index) => {
        const imageUrl = getProductImageSrc(product);
        const fallbackUrl = product.id ? getProductImageFallbackUrl(product.id) : "";
        const cacheKey = `${imageUrl}|${fallbackUrl}`;
        if ((imageUrl || fallbackUrl) && !imageCache.has(cacheKey)) {
          imageCache.set(cacheKey, loadImageForTablePdf(imageUrl, fallbackUrl));
        }
        return {
          id: product.id || `${index}`,
          no: String(index + 1),
          name: shortText(product.name || "Unnamed Product", 48),
          price: shortText(product.price || "-", 24),
          details: shortText(product.details || "-", 110),
          imageSrc: imageUrl || fallbackUrl ? await imageCache.get(cacheKey) : null,
        };
      });
      const blob = await pdf(
        <ProductTablePdf rows={rows} generatedAt={generatedAt} />,
      ).toBlob();
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const stamp = new Date().toISOString().slice(0, 10);
      link.href = objectUrl;
      link.download = `product-catalog-table-${stamp}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(objectUrl);
      notify(
        "success",
        `PDF downloaded (${sourceProducts.length} product${sourceProducts.length > 1 ? "s" : ""})`,
      );
    } catch {
      notify("error", "Failed to generate PDF");
    } finally {
      setDownloadingPdf(false);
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

  const navCounts = {
    products: products.length,
    groups: groups.length,
    selected: selIds.length + selGroupIds.length || null,
    pendingSchedules: pendingSchedules.length || null,
    channels: channels.length,
  };

  const currentMeta =
    view === "add" && editId
      ? { group: "Catalog", title: "Edit Product", sub: "Update product details and photo" }
      : VIEW_META[view] || VIEW_META.dashboard;

  const imgPct = products.length ? Math.round((productsWithImages.length / products.length) * 100) : 0;
  const noImgPct = products.length ? Math.round((productsWithoutImages.length / products.length) * 100) : 0;
  const activeIntPct = intervals.length ? Math.round((activeIntervals.length / intervals.length) * 100) : 0;
  const schedPct = schedules.length ? Math.round((pendingSchedules.length / schedules.length) * 100) : 0;

  const alerts = [];
  if (!tg.loading && !tg.ok) {
    alerts.push({
      id: "tg-disconnected",
      tone: "red",
      text: tg.error || "Telegram bot is disconnected.",
      actionLabel: "Channels",
      actionView: "channels",
    });
  }
  if (productsWithoutImages.length > 0) {
    alerts.push({
      id: "missing-images",
      tone: "amber",
      text: `${productsWithoutImages.length} product(s) currently have no image.`,
      actionLabel: "View products",
      actionView: "products",
    });
  }

  return (
    <div className="app-shell">
      {mobileMenu && <div className="sb-backdrop" onClick={() => setMobileMenu(false)} />}

      {/* ── SIDEBAR ── */}
      <aside className={`sidebar${mobileMenu ? " sidebar-open" : ""}`}>
        <div className="sb-brand">
          <div className="sb-logo">
            <Icon name="brand" size={18} />
          </div>
          <div className="sb-brand-text">
            <span className="sb-title">Zaiko Enterprise</span>
            <span className="sb-sub">Broadcast portal</span>
          </div>
          <button className="sb-close" onClick={() => setMobileMenu(false)} aria-label="Close menu">
            <Icon name="close" size={16} />
          </button>
        </div>

        <nav className="sb-nav">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="sb-group">
              <div className="sb-group-title">{group.title}</div>
              {group.items.map((item) => {
                const count = item.countKey ? navCounts[item.countKey] : null;
                const active = view === item.id;
                return (
                  <button
                    key={item.id}
                    className={`sb-item${active ? " sb-item-active" : ""}`}
                    onClick={() => navigateTo(item.id)}
                  >
                    <span className="sb-item-icon">
                      <Icon name={item.icon} size={15} />
                    </span>
                    <span className="sb-item-label">{item.label}</span>
                    {count != null && <span className="sb-badge">{count}</span>}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>

      {/* ── WORKSPACE ── */}
      <div className="workspace">
        <header className="topbar">
          <div className="tb-left">
            <button className="tb-menu-btn" onClick={() => setMobileMenu(true)} aria-label="Open menu">
              <Icon name="menu" size={18} />
            </button>
            <div className="breadcrumb">
              <span className="bc-muted">{currentMeta.group}</span>
              <span className="bc-sep">›</span>
              <span className="bc-curr">{currentMeta.title}</span>
            </div>
          </div>

          <div className="tb-right">
            <button
              className={`live-pill${tg.ok ? " live-ok" : " live-warn"}`}
              onClick={checkTg}
              title={tg.ok ? `Connected as @${tg.user}` : tg.error || "Check bot status"}
            >
              <span className="live-dot" />
              <span>{tg.loading ? "Checking" : tg.ok ? "Live" : "Offline"}</span>
            </button>

            <button className="cta-pill" onClick={() => navigateTo("broadcast")}>
              <Icon name="broadcast" size={14} />
              <span>{selIds.length ? `Broadcast (${selIds.length})` : "Broadcast now"}</span>
            </button>

            <div className="user-pill">
              <span className="user-avatar">ZE</span>
              <span className="user-name">{tg.user ? `@${tg.user}` : "Zaiko Admin"}</span>
              <span className="role-tag">admin</span>
            </div>

            <button className="sync-btn" onClick={refreshAll} title="Sync server data">
              <Icon name="refresh" size={14} />
              <span>Sync</span>
            </button>
          </div>
        </header>

        {flash && (
          <div className={`flash flash-${flash.type}`} onClick={() => setFlash(null)}>
            <span>{flash.type === "success" ? "✓" : "✕"}</span>
            <span>{flash.text}</span>
          </div>
        )}

        <main className="main-content">
          {/* ── DASHBOARD ── */}
          {view === "dashboard" && (
            <section className="page-section">
              <div className="page-head">
                <div>
                  <h1 className="page-title">Dashboard</h1>
                  <p className="page-sub">Catalog &amp; Telegram overview · updating live</p>
                </div>
              </div>

              <div className="kpi-grid">
                <div className="kpi-card" onClick={() => navigateTo("products")}>
                  <div className="kpi-top">
                    <span className="dot dot-slate" />
                    <span>Total Products</span>
                  </div>
                  <div className="kpi-val">{products.length}</div>
                  <div className="kpi-bar">
                    <div className="kpi-fill fill-slate" style={{ width: products.length ? "100%" : "0%" }} />
                  </div>
                  <div className="kpi-foot">Whole catalog</div>
                </div>

                <div className="kpi-card" onClick={() => navigateTo("products")}>
                  <div className="kpi-top">
                    <span className="dot dot-green" />
                    <span>With Images</span>
                  </div>
                  <div className="kpi-val val-green">{productsWithImages.length}</div>
                  <div className="kpi-bar">
                    <div className="kpi-fill fill-green" style={{ width: `${imgPct}%` }} />
                  </div>
                  <div className="kpi-foot">{imgPct}%</div>
                </div>

                <div className="kpi-card" onClick={() => navigateTo("products")}>
                  <div className="kpi-top">
                    <span className="dot dot-red" />
                    <span>No Image</span>
                  </div>
                  <div className="kpi-val val-red">{productsWithoutImages.length}</div>
                  <div className="kpi-bar">
                    <div className="kpi-fill fill-red" style={{ width: `${noImgPct}%` }} />
                  </div>
                  <div className="kpi-foot">{noImgPct}%</div>
                </div>

                <div className="kpi-card" onClick={() => navigateTo("product-groups")}>
                  <div className="kpi-top">
                    <span className="dot dot-slate" />
                    <span>Product Groups</span>
                  </div>
                  <div className="kpi-val">{groups.length}</div>
                  <div className="kpi-bar">
                    <div className="kpi-fill fill-slate" style={{ width: groups.length ? "100%" : "0%" }} />
                  </div>
                  <div className="kpi-foot">Collections</div>
                </div>

                <div className="kpi-card" onClick={() => navigateTo("broadcast")}>
                  <div className="kpi-top">
                    <span className="dot dot-blue" />
                    <span>Active Auto-Sends</span>
                  </div>
                  <div className="kpi-val val-blue">{activeIntervals.length}</div>
                  <div className="kpi-bar">
                    <div className="kpi-fill fill-blue" style={{ width: `${activeIntPct}%` }} />
                  </div>
                  <div className="kpi-foot">{activeIntPct}%</div>
                </div>

                <div className="kpi-card" onClick={() => navigateTo("schedules")}>
                  <div className="kpi-top">
                    <span className="dot dot-amber" />
                    <span>Scheduled Jobs</span>
                  </div>
                  <div className="kpi-val val-amber">{pendingSchedules.length}</div>
                  <div className="kpi-bar">
                    <div className="kpi-fill fill-amber" style={{ width: `${schedPct}%` }} />
                  </div>
                  <div className="kpi-foot">{schedPct}%</div>
                </div>

                <div className="kpi-card" onClick={() => navigateTo("channels")}>
                  <div className="kpi-top">
                    <span className="dot dot-sky" />
                    <span>Channels</span>
                  </div>
                  <div className="kpi-val val-sky">{channels.length}</div>
                  <div className="kpi-bar">
                    <div className="kpi-fill fill-sky" style={{ width: channels.length ? "100%" : "0%" }} />
                  </div>
                  <div className="kpi-foot">{subscribers.length} subscribers</div>
                </div>
              </div>

              <div className="dash-two">
                <div className="panel">
                  <div className="panel-head">
                    <h2>Open alerts</h2>
                    <button className="link-btn" onClick={() => navigateTo("channels")}>
                      Channels
                    </button>
                  </div>
                  {alerts.length === 0 ? (
                    <p className="panel-empty">No open alerts.</p>
                  ) : (
                    <div className="alert-list">
                      {alerts.map((a) => (
                        <div key={a.id} className="alert-row">
                          <span className={`dot ${a.tone === "red" ? "dot-red" : "dot-amber"}`} />
                          <span className="alert-text">{a.text}</span>
                          <button className="link-btn" onClick={() => navigateTo(a.actionView)}>
                            {a.actionLabel}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="panel">
                  <div className="panel-head">
                    <h2>Next scheduled jobs</h2>
                    <button className="link-btn" onClick={() => navigateTo("schedules")}>
                      Schedules
                    </button>
                  </div>
                  {pendingSchedules.length === 0 ? (
                    <p className="panel-empty">Nothing scheduled.</p>
                  ) : (
                    <div className="alert-list">
                      {pendingSchedules.slice(0, 4).map((sc) => (
                        <div key={sc.id} className="alert-row">
                          <span className="dot dot-amber" />
                          <span className="alert-text">
                            {sc.channelName || sc.channelId} · {sc.productIds?.length || 0} product(s)
                          </span>
                          <span className="muted-xs">{formatDateTime(sc.sendAt)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="panel">
                <div className="panel-head">
                  <h2>Auto-sends in progress</h2>
                  <button className="link-btn" onClick={() => navigateTo("broadcast")}>
                    Broadcast
                  </button>
                </div>
                {activeIntervals.length === 0 ? (
                  <p className="panel-empty">No auto-send in progress.</p>
                ) : (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Interval</th>
                          <th>Targets</th>
                          <th>Status</th>
                          <th>Sent / failed</th>
                          <th>Last run</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeIntervals.map((iv) => (
                          <tr key={iv.id}>
                            <td className="link-cell">Every {getIntervalSeconds(iv)}s</td>
                            <td>
                              {iv.productIds?.length || 0} product(s), {iv.groupIds?.length || 0} group(s) →{" "}
                              {iv.channelIds?.length || 0} channel(s)
                            </td>
                            <td>
                              <span className="status-pill pill-green">active</span>
                            </td>
                            <td>
                              {iv.sent || 0} / {iv.failed || 0}
                            </td>
                            <td className="muted-cell">{formatDateTime(iv.lastRunAt || iv.createdAt)}</td>
                            <td className="align-right">
                              <button className="btn-ghost-sm" onClick={() => toggleAuto(iv)}>
                                Stop
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div className="dash-two">
                <div className="panel">
                  <div className="panel-head">
                    <h2>Catalog snapshot ({products.length})</h2>
                    <button className="link-btn" onClick={() => navigateTo("products")}>
                      All products
                    </button>
                  </div>
                  {products.length === 0 ? (
                    <p className="panel-empty">No products added yet.</p>
                  ) : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Product</th>
                            <th>Price</th>
                            <th>Image</th>
                          </tr>
                        </thead>
                        <tbody>
                          {products.slice(0, 6).map((p) => {
                            const hasPhoto = Boolean(getProductImageSrc(p));
                            return (
                              <tr key={p.id}>
                                <td>
                                  <button className="link-btn-inline" onClick={() => openEdit(p)}>
                                    <span className={`dot ${hasPhoto ? "dot-green" : "dot-red"}`} />
                                    <span>{p.name}</span>
                                  </button>
                                </td>
                                <td>{p.price || "—"}</td>
                                <td className="muted-cell">{hasPhoto ? "attached" : "missing"}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="panel">
                  <div className="panel-head">
                    <h2>Recent jobs</h2>
                    <button className="link-btn" onClick={() => navigateTo("schedules")}>
                      All jobs
                    </button>
                  </div>
                  {recentJobs.length === 0 ? (
                    <p className="panel-empty">No broadcast jobs yet.</p>
                  ) : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Action</th>
                            <th>Target</th>
                            <th>Status</th>
                            <th>Done / failed / total</th>
                            <th>By</th>
                            <th>Created</th>
                          </tr>
                        </thead>
                        <tbody>
                          {recentJobs.map((job) => (
                            <tr key={job.id}>
                              <td className="link-cell">{job.action}</td>
                              <td>{job.target}</td>
                              <td>
                                <span className={`status-pill ${statusClass(job.status)}`}>
                                  {job.status}
                                </span>
                              </td>
                              <td>
                                {job.done} / {job.failed} / {job.total}
                              </td>
                              <td>{job.by}</td>
                              <td className="muted-cell">{formatDateTime(job.createdAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* ── PRODUCTS ── */}
          {view === "products" && (
            <section className="page-section">
              <div className="page-head">
                <div>
                  <h1 className="page-title">Product Catalog</h1>
                  <p className="page-sub">
                    {products.length} products
                    {productSearch.trim() ? ` · ${filteredCatalogProducts.length} matching` : ""}
                    {selIds.length ? ` · ${selIds.length} selected` : ""}
                  </p>
                </div>
                <div className="head-actions">
                  <button
                    className="btn-secondary inline-flex-btn"
                    onClick={downloadProductsPdf}
                    disabled={products.length === 0 || downloadingPdf}
                  >
                    <Icon name="download" size={14} />
                    <span>
                      {downloadingPdf
                        ? "Preparing PDF..."
                        : `Download PDF${selIds.length ? ` (${selIds.length})` : ""}`}
                    </span>
                  </button>
                  {selIds.length > 0 && (
                    <button className="btn-primary" onClick={() => navigateTo("broadcast")}>
                      Broadcast {selIds.length} →
                    </button>
                  )}
                  <button
                    className="btn-primary"
                    onClick={() => {
                      if (imagePreview) URL.revokeObjectURL(imagePreview);
                      setEditId("");
                      setForm(EMPTY);
                      setImageFile(null);
                      setImageBase64Override("");
                      setImageMimeOverride("");
                      setImagePreview("");
                      setImageRemoved(false);
                      setView("add");
                    }}
                  >
                    + Add Product
                  </button>
                </div>
              </div>

              <div className="toolbar-panel">
                <div className="search-box">
                  <Icon name="search" size={15} />
                  <input
                    type="search"
                    placeholder="Search products by name, price, or details..."
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                  />
                  {productSearch && (
                    <button
                      type="button"
                      className="search-clear"
                      onClick={() => setProductSearch("")}
                      aria-label="Clear search"
                    >
                      <Icon name="close" size={14} />
                    </button>
                  )}
                </div>

                <div className="sel-bar">
                  <button
                    className="link-btn"
                    onClick={() => {
                      const n = { ...selected };
                      visibleCatalogProducts.forEach((p) => (n[p.id] = true));
                      setSelected(n);
                    }}
                  >
                    Select visible ({visibleCatalogProducts.length})
                  </button>
                  <button
                    className="link-btn"
                    onClick={() => {
                      const n = {};
                      filteredCatalogProducts.forEach((p) => (n[p.id] = true));
                      setSelected(n);
                    }}
                  >
                    Select all ({filteredCatalogProducts.length})
                  </button>
                  {selIds.length > 0 && (
                    <button className="link-btn" onClick={() => setSelected({})}>
                      Clear ({selIds.length})
                    </button>
                  )}
                </div>
              </div>

              {loading ? (
                <div className="panel center-state">
                  <div className="spin" />
                </div>
              ) : filteredCatalogProducts.length === 0 ? (
                <div className="panel center-state">
                  <p className="empty-icon">📦</p>
                  <h2>{products.length === 0 ? "No products yet" : "No matching products"}</h2>
                  <p className="page-sub">
                    {products.length === 0
                      ? "Start by adding your first product"
                      : "Try clearing or changing your search keyword"}
                  </p>
                  {products.length === 0 ? (
                    <button className="btn-primary mt" onClick={() => navigateTo("add")}>
                      + Add Product
                    </button>
                  ) : (
                    <button className="btn-secondary mt" onClick={() => setProductSearch("")}>
                      Clear search
                    </button>
                  )}
                </div>
              ) : (
                <>
                  <div className="prod-grid">
                    {visibleCatalogProducts.map((p) => {
                      const imgSrc = getProductImageSrc(p);
                      return (
                        <div
                          key={p.id}
                          className={`prod-card${selected[p.id] ? " prod-card-sel" : ""}`}
                          onClick={() => setSelected((s) => ({ ...s, [p.id]: !s[p.id] }))}
                        >
                          {selected[p.id] && <div className="card-tick">✓</div>}
                          <img
                            src={
                              imgSrc ||
                              (p.id ? getProductImageFallbackUrl(p.id) : "") ||
                              "https://placehold.co/400x300/f1f5f9/94a3b8?text=No+Image"
                            }
                            alt={p.name}
                            className="card-img"
                            loading="lazy"
                            decoding="async"
                            onError={(e) =>
                              handleProductImgError(
                                e,
                                p.id,
                                "https://placehold.co/400x300/f1f5f9/94a3b8?text=No+Image",
                              )
                            }
                          />
                          <div className="card-body">
                            <h3 className="card-name">{p.name}</h3>
                            {p.price && <p className="card-price">{p.price}</p>}
                            {p.details && <p className="card-desc">{p.details}</p>}
                          </div>
                          <div className="card-foot" onClick={(e) => e.stopPropagation()}>
                            <button className="foot-edit" onClick={() => openEdit(p)}>
                              Edit
                            </button>
                            <button className="foot-del" onClick={() => deleteProduct(p.id)}>
                              Delete
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {!productSearch.trim() && filteredCatalogProducts.length > PRODUCTS_PAGE_SIZE && (
                    <div className="pagination-bar">
                      <span className="muted-sm">
                        {showAllProducts
                          ? `Showing all ${filteredCatalogProducts.length} products`
                          : `Showing ${(safeProductPage - 1) * PRODUCTS_PAGE_SIZE + 1}–${Math.min(
                              safeProductPage * PRODUCTS_PAGE_SIZE,
                              filteredCatalogProducts.length,
                            )} of ${filteredCatalogProducts.length}`}
                      </span>
                      <div className="head-actions">
                        {!showAllProducts && (
                          <>
                            <button
                              className="btn-secondary btn-sm"
                              disabled={safeProductPage <= 1}
                              onClick={() => setProductPage((p) => Math.max(1, p - 1))}
                            >
                              Prev
                            </button>
                            <span className="muted-sm">
                              Page {safeProductPage} / {totalProductPages}
                            </span>
                            <button
                              className="btn-secondary btn-sm"
                              disabled={safeProductPage >= totalProductPages}
                              onClick={() =>
                                setProductPage((p) => Math.min(totalProductPages, p + 1))
                              }
                            >
                              Next
                            </button>
                          </>
                        )}
                        <button
                          className="link-btn"
                          onClick={() => setShowAllProducts((v) => !v)}
                        >
                          {showAllProducts ? "Paginate (60)" : "Show all"}
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* ── PRODUCT GROUPS ── */}
          {view === "product-groups" && (
            <section className="page-section">
              <div className="page-head">
                <div>
                  <h1 className="page-title">Product Groups</h1>
                  <p className="page-sub">{groups.length} group(s)</p>
                </div>
                <div className="head-actions">
                  <button className="btn-primary" onClick={openCreateGroup}>
                    + Create Group
                  </button>
                </div>
              </div>

              {groups.length === 0 ? (
                <div className="panel center-state">
                  <p className="empty-icon">🗂️</p>
                  <h2>No product groups yet</h2>
                  <p className="page-sub">Create groups to reuse product selections quickly.</p>
                  <button className="btn-primary mt" onClick={openCreateGroup}>
                    + Create Group
                  </button>
                </div>
              ) : (
                <div className="group-list">
                  {groups.map((group) => {
                    const productIds = group.productIds || [];
                    const previewNames = productIds
                      .map((pid) => productById[pid]?.name)
                      .filter(Boolean)
                      .slice(0, 3);

                    return (
                      <div key={group.id} className="panel group-row">
                        <div className="group-main">
                          <h3>{group.name || "Untitled Group"}</h3>
                          <p className="page-sub">{productIds.length} selected product(s)</p>
                          {previewNames.length > 0 && (
                            <p className="group-preview">{previewNames.join(", ")}</p>
                          )}
                        </div>
                        <div className="group-actions">
                          <button
                            className="btn-secondary btn-sm"
                            onClick={() => openEditGroup(group)}
                          >
                            Edit
                          </button>
                          <button className="rm-btn" onClick={() => removeGroup(group.id)}>
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* ── BROADCAST ── */}
          {view === "broadcast" && (
            <section className="page-section">
              <div className="page-head">
                <div>
                  <h1 className="page-title">Broadcast</h1>
                  <p className="page-sub">Send products/groups to your Telegram channels</p>
                </div>
              </div>

              {channels.length === 0 ? (
                <div className="panel center-state">
                  <p className="empty-icon">📡</p>
                  <h2>No channels connected</h2>
                  <button className="btn-primary mt" onClick={() => navigateTo("channels")}>
                    Add Channel
                  </button>
                </div>
              ) : (
                <div className="bc-layout">
                  <div className="bc-col bc-col-sticky">
                    <div className="panel">
                      <div className="panel-head">
                        <h2>Send Now</h2>
                      </div>
                      <div className="sum-row">
                        <span className="muted-sm">Resolved products</span>
                        <strong>{selectedGroupProductsCount}</strong>
                      </div>
                      <div className="sum-row">
                        <span className="muted-sm">Selected groups</span>
                        <strong>{selGroupIds.length}</strong>
                      </div>
                      <div className="sum-row">
                        <span className="muted-sm">Selected channels</span>
                        <strong>{selChIds.length}</strong>
                      </div>
                      {progress > 0 && (
                        <div className="prog mt4">
                          <div className="prog-fill" style={{ width: `${progress}%` }} />
                        </div>
                      )}
                      <button
                        className="btn-send mt"
                        onClick={sendNow}
                        disabled={sending || !canSendOrSchedule}
                      >
                        {sending
                          ? `Sending... ${Math.round(progress)}%`
                          : `Send ${selectedGroupProductsCount || ""} Product${selectedGroupProductsCount !== 1 ? "s" : ""} Now`}
                      </button>
                    </div>

                    <div className="panel">
                      <div className="panel-head">
                        <h2>Select Channels</h2>
                      </div>
                      <div className="chip-wrap">
                        {channels.map((c) => (
                          <button
                            key={c.id}
                            className={`chip${selCh[c.channelIdNormalized] ? " chip-on" : ""}`}
                            onClick={() =>
                              setSelCh((s) => ({
                                ...s,
                                [c.channelIdNormalized]: !s[c.channelIdNormalized],
                              }))
                            }
                          >
                            {selCh[c.channelIdNormalized] ? "✓ " : ""}
                            {c.chatTitle || c.name}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="panel">
                      <div className="panel-head">
                        <h2>
                          Select Groups ({selGroupIds.length}/{groups.length})
                        </h2>
                        <div className="bc-btns">
                          <button
                            className="link-btn"
                            onClick={() => {
                              const next = {};
                              groups.forEach((g) => {
                                next[g.id] = true;
                              });
                              setSelGroups(next);
                            }}
                          >
                            All
                          </button>
                          <button className="link-btn" onClick={() => setSelGroups({})}>
                            None
                          </button>
                        </div>
                      </div>
                      {groups.length === 0 ? (
                        <p className="muted-sm">No groups yet. Create one from Product Groups.</p>
                      ) : (
                        <div className="chip-wrap">
                          {groups.map((group) => (
                            <button
                              key={group.id}
                              className={`chip${selGroups[group.id] ? " chip-on" : ""}`}
                              onClick={() =>
                                setSelGroups((prev) => ({
                                  ...prev,
                                  [group.id]: !prev[group.id],
                                }))
                              }
                            >
                              {selGroups[group.id] ? "✓ " : ""}
                              {group.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="panel">
                      <div className="panel-head">
                        <h2>Create Interval</h2>
                      </div>
                      <div className="auto-row">
                        <span className="muted-sm">Every</span>
                        <input
                          className="num-input"
                          type="number"
                          min="3"
                          value={seconds}
                          onChange={(e) => setSeconds(e.target.value)}
                        />
                        <span className="muted-sm">seconds</span>
                        <button
                          className="btn-secondary btn-sm"
                          onClick={startAuto}
                          disabled={savingInt || !canSendOrSchedule || Number(seconds) < 3}
                        >
                          {savingInt ? "..." : "Start"}
                        </button>
                      </div>
                      <p className="muted-xs mt4">Minimum interval is 3 seconds.</p>
                      {intervals.length > 0 && (
                        <div className="int-list">
                          {intervals.map((iv) => {
                            const active = isIntervalActive(iv);
                            return (
                              <div key={iv.id} className="int-row">
                                <span>
                                  Every {getIntervalSeconds(iv)}s ·{" "}
                                  {(iv.productIds?.length || 0) + (iv.groupIds?.length || 0)}{" "}
                                  selections
                                </span>
                                <span
                                  className={`status-pill ${active ? "pill-green" : "pill-slate"}`}
                                >
                                  {active ? "Active" : "Paused"}
                                </span>
                                <button className="link-btn" onClick={() => toggleAuto(iv)}>
                                  {active ? "Stop" : "Start"}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="panel">
                    <div className="panel-head">
                      <h2>
                        Select Products ({visibleSelectedCount}/
                        {rangeFilteredBroadcastProducts.length})
                      </h2>
                      <div className="bc-btns">
                        <button
                          className="link-btn"
                          onClick={() => {
                            const n = {};
                            rangeFilteredBroadcastProducts.forEach((p) => (n[p.id] = true));
                            setSelected(n);
                          }}
                        >
                          All
                        </button>
                        <button className="link-btn" onClick={() => setSelected({})}>
                          None
                        </button>
                      </div>
                    </div>

                    <div className="search-box mb12">
                      <Icon name="search" size={14} />
                      <input
                        type="search"
                        placeholder="Search products by name or price..."
                        value={broadcastSearch}
                        onChange={(e) => setBroadcastSearch(e.target.value)}
                      />
                    </div>

                    <div className="range-toolbar">
                      <div className="range-chips">
                        {broadcastRanges.map((r) => (
                          <button
                            key={r.key}
                            type="button"
                            className={`range-chip${broadcastRangeFilter[r.key] ? " range-chip-on" : ""}`}
                            onClick={() =>
                              setBroadcastRangeFilter((prev) =>
                                prev[r.key] ? {} : { [r.key]: true },
                              )
                            }
                          >
                            {r.label}
                          </button>
                        ))}
                      </div>
                      {Object.values(broadcastRangeFilter).some(Boolean) && (
                        <button
                          type="button"
                          className="link-btn"
                          onClick={() => setBroadcastRangeFilter({})}
                        >
                          Clear range
                        </button>
                      )}
                    </div>

                    <div className="bc-products-scroll">
                      {broadcastProducts.length === 0 ? (
                        <p className="muted-sm">No products found in selected groups.</p>
                      ) : filteredBroadcastProducts.length === 0 ? (
                        <p className="muted-sm">No products match your search.</p>
                      ) : rangeFilteredBroadcastProducts.length === 0 ? (
                        <p className="muted-sm">No products in selected ranges.</p>
                      ) : (
                        <div className="mini-grid">
                          {rangeFilteredBroadcastProducts.map((p) => {
                            const imgSrc = getProductImageSrc(p);
                            return (
                              <div
                                key={p.id}
                                className={`mini${selected[p.id] ? " mini-on" : ""}`}
                                onClick={() =>
                                  setSelected((s) => ({ ...s, [p.id]: !s[p.id] }))
                                }
                              >
                                <img
                                  src={
                                    imgSrc ||
                                    (p.id ? getProductImageFallbackUrl(p.id) : "") ||
                                    "https://placehold.co/200x140/f1f5f9/94a3b8?text=?"
                                  }
                                  alt={p.name}
                                  className="mini-img"
                                  loading="lazy"
                                  decoding="async"
                                  onError={(e) =>
                                    handleProductImgError(
                                      e,
                                      p.id,
                                      "https://placehold.co/200x140/f1f5f9/94a3b8?text=?",
                                    )
                                  }
                                />
                                <div className="mini-info">
                                  <p className="mini-name">{p.name}</p>
                                  {p.price && <p className="mini-price">{p.price}</p>}
                                </div>
                                {selected[p.id] && <span className="mini-ck">✓</span>}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* ── ADD / EDIT PRODUCT ── */}
          {view === "add" && (
            <section className="page-section">
              <div className="page-head">
                <div>
                  <h1 className="page-title">{editId ? "Edit Product" : "Add Product"}</h1>
                  <p className="page-sub">
                    {editId ? "Update product details" : "Fill in the product information"}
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
                      setImageBase64Override("");
                      setImageMimeOverride("");
                      setImagePreview("");
                      setImageRemoved(false);
                      setView("products");
                    }}
                  >
                    Cancel
                  </button>
                )}
              </div>

              <form className="panel form-wrap" onSubmit={handleSubmit}>
                <div className="field">
                  <label>Product Name *</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Silicone Lids"
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                  />
                </div>
                <div className="field">
                  <label>Price</label>
                  <input
                    type="text"
                    placeholder="e.g. 250 INR"
                    value={form.price}
                    onChange={(e) => setForm((f) => ({ ...f, price: e.target.value }))}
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
                        onError={(e) => {
                          if (!imagePreview && editId) {
                            handleProductImgError(
                              e,
                              editId,
                              "https://placehold.co/400x300/f1f5f9/94a3b8?text=No+Image",
                            );
                          }
                        }}
                      />
                    ) : (
                      <div className="file-placeholder">
                        <span className="file-icon">
                          <Icon name="image" size={26} />
                        </span>
                        <span className="file-hint">Click to choose an image</span>
                        <span className="file-sub">JPG, PNG, WEBP · stored in Firebase Storage</span>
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
                      className="link-btn mt4"
                      onClick={() => {
                        if (imagePreview) URL.revokeObjectURL(imagePreview);
                        setImageFile(null);
                        setImageBase64Override("");
                        setImageMimeOverride("");
                        setImagePreview("");
                        setImageRemoved(true);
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
                    placeholder="Write a short description..."
                    value={form.details}
                    onChange={(e) => setForm((f) => ({ ...f, details: e.target.value }))}
                  />
                </div>
                <button type="submit" className="btn-primary btn-block" disabled={submitting}>
                  {submitting ? "Saving..." : editId ? "Save Changes" : "Add Product"}
                </button>
              </form>
            </section>
          )}

          {/* ── SCHEDULES ── */}
          {view === "schedules" && (
            <section className="page-section">
              <div className="page-head">
                <div>
                  <h1 className="page-title">Schedules</h1>
                  <p className="page-sub">Queue timed broadcasts and inspect job history</p>
                </div>
                <button className="btn-secondary" onClick={() => navigateTo("products")}>
                  Select Products ({selIds.length})
                </button>
              </div>

              <div className="dash-two">
                <div className="panel">
                  <div className="panel-head">
                    <h2>New Scheduled Broadcast</h2>
                  </div>
                  <form onSubmit={createSchedule}>
                    <div className="field">
                      <label>Channel</label>
                      <select
                        value={scheduleForm.channelId}
                        onChange={(e) =>
                          setScheduleForm((s) => ({ ...s, channelId: e.target.value }))
                        }
                      >
                        <option value="">Select channel...</option>
                        {channels.map((c) => (
                          <option key={c.id} value={c.channelIdNormalized}>
                            {c.chatTitle || c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="field">
                      <label>Send At</label>
                      <input
                        type="datetime-local"
                        value={scheduleForm.sendAt}
                        onChange={(e) =>
                          setScheduleForm((s) => ({ ...s, sendAt: e.target.value }))
                        }
                      />
                    </div>
                    <p className="muted-sm mb12">
                      Products selected: <strong>{selIds.length}</strong>{" "}
                      {selIds.length === 0 && "(pick products from Products or Broadcast)"}
                    </p>
                    <button
                      type="submit"
                      className="btn-primary btn-block"
                      disabled={savingSched || !selIds.length || !channels.length}
                    >
                      {savingSched ? "Scheduling..." : "Schedule Broadcast"}
                    </button>
                  </form>
                </div>

                <div className="panel">
                  <div className="panel-head">
                    <h2>Scheduled Jobs ({schedules.length})</h2>
                  </div>
                  {schedules.length === 0 ? (
                    <p className="panel-empty">No scheduled jobs yet.</p>
                  ) : (
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Channel</th>
                            <th>Products</th>
                            <th>Status</th>
                            <th>Send at</th>
                            <th></th>
                          </tr>
                        </thead>
                        <tbody>
                          {schedules.map((sc) => (
                            <tr key={sc.id}>
                              <td className="link-cell">{sc.channelName || sc.channelId}</td>
                              <td>{sc.productIds?.length || 0}</td>
                              <td>
                                <span className={`status-pill ${statusClass(sc.status)}`}>
                                  {sc.status}
                                </span>
                              </td>
                              <td className="muted-cell">{formatDateTime(sc.sendAt)}</td>
                              <td className="align-right">
                                <button
                                  className="rm-btn"
                                  onClick={() => removeSchedule(sc.id)}
                                >
                                  Delete
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* ── CHANNELS ── */}
          {view === "channels" && (
            <section className="page-section">
              <div className="page-head">
                <div>
                  <h1 className="page-title">Channels</h1>
                  <p className="page-sub">{channels.length} connected channels</p>
                </div>
              </div>

              <div className="dash-two">
                <div className="bc-col">
                  <div className="panel">
                    <div className="panel-head">
                      <h2>Add Channel</h2>
                    </div>
                    <form onSubmit={addChannel} className="inline-form">
                      <input
                        type="text"
                        placeholder="@channel or -100123456..."
                        value={chInput}
                        onChange={(e) => setChInput(e.target.value)}
                        required
                      />
                      <button type="submit" className="btn-primary">
                        Add
                      </button>
                    </form>
                  </div>

                  <div className="panel">
                    <div className="panel-head">
                      <h2>Add Subscribers</h2>
                    </div>
                    <form onSubmit={saveSubscribers}>
                      <div className="field">
                        <label>Channel</label>
                        <select
                          value={subForm.channelId}
                          onChange={(e) =>
                            setSubForm((s) => ({ ...s, channelId: e.target.value }))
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
                          rows={4}
                          placeholder={"+971501234567\n+971509876543"}
                          value={subForm.rawNumbers}
                          onChange={(e) =>
                            setSubForm((s) => ({ ...s, rawNumbers: e.target.value }))
                          }
                        />
                      </div>
                      <button
                        type="submit"
                        className="btn-primary btn-block"
                        disabled={savingSub}
                      >
                        {savingSub ? "Saving..." : "Add Subscribers"}
                      </button>
                    </form>
                  </div>

                  <div className="panel">
                    <div className="panel-head">
                      <h2>Join Invite Links</h2>
                    </div>
                    <form onSubmit={generateJoinInvites}>
                      <div className="field">
                        <label>Channel</label>
                        <select
                          value={joinForm.channelId}
                          onChange={(e) =>
                            setJoinForm((s) => ({ ...s, channelId: e.target.value }))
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
                            setJoinForm((s) => ({ ...s, expireSeconds: e.target.value }))
                          }
                        />
                      </div>
                      <div className="field">
                        <label>Phone Numbers</label>
                        <textarea
                          rows={4}
                          placeholder={"+919900001111\n+919900002222"}
                          value={joinForm.rawNumbers}
                          onChange={(e) =>
                            setJoinForm((s) => ({ ...s, rawNumbers: e.target.value }))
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
                      <p className="muted-xs mt12">
                        Telegram bot cannot DM by phone number; share generated invite links via SMS/WhatsApp.
                      </p>
                    </form>
                  </div>
                </div>

                <div className="bc-col">
                  <div className="panel">
                    <div className="panel-head">
                      <h2>Connected Channels ({channels.length})</h2>
                    </div>
                    {channels.length === 0 ? (
                      <p className="panel-empty">No channels yet</p>
                    ) : (
                      <div className="table-wrap">
                        <table className="data-table">
                          <thead>
                            <tr>
                              <th>Channel</th>
                              <th>ID</th>
                              <th></th>
                            </tr>
                          </thead>
                          <tbody>
                            {channels.map((c) => (
                              <tr key={c.id}>
                                <td className="link-cell">
                                  <span className="dot dot-green" /> {c.chatTitle || c.name}
                                </td>
                                <td className="muted-cell">{c.channelIdNormalized}</td>
                                <td className="align-right">
                                  <button
                                    className="rm-btn"
                                    onClick={() => removeChannel(c.id)}
                                  >
                                    Remove
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div className="panel">
                    <div className="panel-head">
                      <h2>Generated Invite Links</h2>
                      {joinRows.length > 0 && (
                        <button
                          type="button"
                          className="link-btn"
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
                      <p className="panel-empty">No invite links loaded yet.</p>
                    ) : (
                      <div className="table-wrap">
                        <table className="data-table">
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
                                <td>{row.number || "Unknown"}</td>
                                <td>
                                  <span className={`status-pill ${statusClass(row.status)}`}>
                                    {row.status || "n/a"}
                                  </span>
                                  {row.error && <div className="join-err">{row.error}</div>}
                                </td>
                                <td className="muted-cell">{formatDateTime(row.expiresAt)}</td>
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
                                    <span className="muted-xs">No link</span>
                                  )}
                                </td>
                                <td>
                                  {row.inviteLink && (
                                    <div className="join-side">
                                      <button
                                        type="button"
                                        className="link-btn"
                                        onClick={() => copyText(row.inviteLink, "Link copied")}
                                      >
                                        Copy
                                      </button>
                                      <button
                                        type="button"
                                        className="link-btn"
                                        onClick={() => shareInviteLink(row)}
                                      >
                                        Share
                                      </button>
                                    </div>
                                  )}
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
      </div>

      {/* ── GROUP MODAL ── */}
      {groupModal && (
        <div className="overlay" onClick={closeGroupModal}>
          <div className="modal modal-group" onClick={(e) => e.stopPropagation()}>
            <h2>{groupModal.id ? "Edit Product Group" : "Create Product Group"}</h2>
            <form onSubmit={saveGroup}>
              <div className="modal-group-body">
                <div className="modal-group-left">
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>Group Name *</label>
                    <input
                      type="text"
                      required
                      value={groupModal.name}
                      onChange={(e) =>
                        setGroupModal((prev) => ({
                          ...prev,
                          name: e.target.value,
                        }))
                      }
                      placeholder="e.g. Kitchen Items"
                    />
                  </div>
                  <div className="sum-row group-count-box">
                    <span className="muted-sm">Selected</span>
                    <strong>{groupModalProductIds.length}</strong>
                  </div>
                </div>

                <div className="modal-group-right">
                  <div className="group-products-header">
                    <label>
                      Products ({rangeFilteredGroupProducts.length}
                      {groupSearch.trim() ? " matching" : " total"})
                    </label>
                  </div>
                  <div className="search-box mb12">
                    <Icon name="search" size={14} />
                    <input
                      type="search"
                      placeholder="Search by name or price..."
                      value={groupSearch}
                      onChange={(e) => setGroupSearch(e.target.value)}
                    />
                  </div>
                  <div className="range-toolbar">
                    <div className="range-chips">
                      {groupRanges.map((r) => (
                        <button
                          key={r.key}
                          type="button"
                          className={`range-chip${groupRangeFilter[r.key] ? " range-chip-on" : ""}`}
                          onClick={() =>
                            setGroupRangeFilter((prev) =>
                              prev[r.key] ? {} : { [r.key]: true },
                            )
                          }
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                    {Object.values(groupRangeFilter).some(Boolean) && (
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => setGroupRangeFilter({})}
                      >
                        Clear range
                      </button>
                    )}
                  </div>
                  <div className="group-product-list">
                    {filteredGroupProducts.length === 0 ? (
                      <p className="muted-sm" style={{ padding: "0.75rem", gridColumn: "1/-1" }}>
                        No products match your search.
                      </p>
                    ) : rangeFilteredGroupProducts.length === 0 ? (
                      <p className="muted-sm" style={{ padding: "0.75rem", gridColumn: "1/-1" }}>
                        No products in selected ranges.
                      </p>
                    ) : (
                      rangeFilteredGroupProducts.map((p) => {
                        const imgSrc = getProductImageSrc(p);
                        return (
                          <label
                            key={p.id}
                            className={`group-product-item${groupModal.selected[p.id] ? " group-product-item-on" : ""}`}
                          >
                            <input
                              type="checkbox"
                              checked={Boolean(groupModal.selected[p.id])}
                              onChange={() =>
                                setGroupModal((prev) => ({
                                  ...prev,
                                  selected: {
                                    ...prev.selected,
                                    [p.id]: !prev.selected[p.id],
                                  },
                                }))
                              }
                            />
                            <img
                              src={
                                imgSrc ||
                                (p.id ? getProductImageFallbackUrl(p.id) : "") ||
                                "https://placehold.co/110x80/f1f5f9/94a3b8?text=?"
                              }
                              alt={p.name}
                              className="group-product-img"
                              loading="lazy"
                              decoding="async"
                              onError={(e) =>
                                handleProductImgError(
                                  e,
                                  p.id,
                                  "https://placehold.co/110x80/f1f5f9/94a3b8?text=?",
                                )
                              }
                            />
                            <div className="group-product-meta">
                              <strong>{p.name}</strong>
                              {p.price && <span>{p.price}</span>}
                            </div>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              <div className="group-modal-actions">
                <button type="button" className="btn-secondary" onClick={closeGroupModal}>
                  Cancel
                </button>
                <button type="submit" className="btn-primary" disabled={groupSaving}>
                  {groupSaving
                    ? "Saving..."
                    : groupModal.id
                      ? "Save Changes"
                      : "Create Group"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODAL ── */}
      {modal && (
        <div className="overlay" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <p className="modal-icon">🎉</p>
            <h2>Broadcast Complete</h2>
            <div className="modal-row">
              <div className="modal-stat">
                <span className="modal-num ok">{modal.sent}</span>
                <span className="muted-sm">Sent</span>
              </div>
              <div className="modal-stat">
                <span className="modal-num fail">{modal.failed}</span>
                <span className="muted-sm">Failed</span>
              </div>
            </div>
            <button className="btn-primary btn-block" onClick={() => setModal(null)}>
              Done
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
