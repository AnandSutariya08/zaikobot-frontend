import { useEffect, useMemo, useState } from "react";
import {
  apiAddChannel,
  apiAddProduct,
  apiBulkAddSubscribers,
  apiBulkCreateJoinInvites,
  apiCreateProductGroup,
  apiCreateInterval,
  apiDeleteChannel,
  apiDeleteProductGroup,
  apiDeleteProduct,
  apiGetChannels,
  apiGetIntervals,
  apiGetJoinInvitesStatus,
  apiGetProductGroups,
  apiGetProducts,
  apiGetSubscribers,
  apiStopInterval,
  apiUpdateProductGroup,
  apiSendProducts,
  apiTelegramCheck,
  apiUpdateProduct,
} from "./api";
import {
  Document as PdfDocument,
  Image,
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

async function loadImageForTablePdf(url) {
  if (!url) return null;
  try {
    const response = await fetch(url);
    if (!response.ok) return null;
    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) return null;
    return await readBlobAsDataUrl(blob);
  } catch {
    return null;
  }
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
  imageCol: { width: "18%", borderRightWidth: 0 },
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
                    <Image src={row.imageSrc} style={pdfStyles.imageThumb} />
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

const RANGE_SIZE = 100;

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
  return items.filter((_, idx) =>
    active.some((r) => idx >= r.start && idx < r.end),
  );
}

const EMPTY_GROUP_FORM = {
  id: "",
  name: "",
  selected: {},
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
  const [groups, setGroups] = useState([]);
  const [selGroups, setSelGroups] = useState({});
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
  const selectedGroupProductsCount = useMemo(() => {
    return selIds.length;
  }, [selIds]);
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
    () =>
      filterItemsByRanges(filteredGroupProducts, groupRanges, groupRangeFilter),
    [filteredGroupProducts, groupRanges, groupRangeFilter],
  );
  const visibleSelectedCount = useMemo(
    () => rangeFilteredBroadcastProducts.filter((p) => selected[p.id]).length,
    [rangeFilteredBroadcastProducts, selected],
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
    if (!value) return "-";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return "-";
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
    const [p, ch, iv, grp] = await Promise.all([
      apiGetProducts(),
      apiGetChannels(),
      apiGetIntervals(),
      apiGetProductGroups(),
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

  async function downloadProductsPdf() {
    const sourceProducts = selIds.length
      ? products.filter((p) => selected[p.id])
      : products;
    if (!sourceProducts.length) {
      notify("error", "No products available to export");
      return;
    }

    setDownloadingPdf(true);
    try {
      const generatedAt = new Date().toLocaleString();
      const imageCache = new Map();
      const rows = await mapWithConcurrency(sourceProducts, 3, async (product, index) => {
        const imageUrl = String(product.imageUrl || "").trim();
        if (imageUrl && !imageCache.has(imageUrl)) {
          imageCache.set(imageUrl, loadImageForTablePdf(imageUrl));
        }
        return {
          id: product.id || `${index}`,
          no: String(index + 1),
          name: shortText(product.name || "Unnamed Product", 48),
          price: shortText(product.price || "-", 24),
          details: shortText(product.details || "-", 110),
          imageSrc: imageUrl ? await imageCache.get(imageUrl) : null,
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

  const NAV = [
    { id: "products", label: "Products", count: products.length },
    {
      id: "broadcast",
      label: "Broadcast",
      count: selIds.length + selGroupIds.length || null,
    },
    { id: "product-groups", label: "Product Groups", count: groups.length },
    { id: "add", label: editId ? "Edit Product" : "Add Product" },
    { id: "channels", label: "Channels", count: channels.length },
  ];

  return (
    <div className="root">
      {/* HEADER */}
      <header className="header">
        <div className="header-inner">
          <div className="logo">
            {/* <span className="logo-gem">Logo</span> */}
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
                  ? "Checking..."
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

      {/* FLASH */}
      {flash && (
        <div
          className={`flash flash-${flash.type}`}
          onClick={() => setFlash(null)}
        >
          {flash.type === "success" ? "Success:" : "Error:"} {flash.text}
        </div>
      )}

      {/* MAIN */}
      <main className="main">
        {/* PRODUCTS */}
        {view === "products" && (
          <section>
            <div className="page-head">
              <div>
                <h1>Product Catalog</h1>
                <p className="sub">
                  {products.length} products
                  {selIds.length ? ` - ${selIds.length} selected` : ""}
                </p>
              </div>
              <div className="head-actions">
                <button
                  className="btn-secondary"
                  onClick={downloadProductsPdf}
                  disabled={products.length === 0 || downloadingPdf}
                >
                  {downloadingPdf
                    ? "Preparing PDF..."
                    : `Download PDF${selIds.length ? ` (${selIds.length})` : ""}`}
                </button>
                {selIds.length > 0 && (
                  <button
                    className="btn-primary"
                    onClick={() => setView("broadcast")}
                  >
                    Broadcast {selIds.length} to selected channels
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
                <p className="empty-icon">No products</p>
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
                      {selected[p.id] && <div className="card-tick">Selected</div>}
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

        {/* PRODUCT GROUPS */}
        {view === "product-groups" && (
          <section>
            <div className="page-head">
              <div>
                <h1>Product Groups</h1>
                <p className="sub">{groups.length} group(s)</p>
              </div>
              <div className="head-actions">
                <button className="btn-primary" onClick={openCreateGroup}>
                  + Create Group
                </button>
              </div>
            </div>

            {groups.length === 0 ? (
              <div className="center-state">
                <p className="empty-icon"></p>
                <h2>No product groups yet</h2>
                <p className="sub">
                  Create groups to reuse product selections quickly.
                </p>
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
                    <div key={group.id} className="group-row">
                      <div className="group-main">
                        <h3>{group.name || "Untitled Group"}</h3>
                        <p className="sub">
                          {productIds.length} selected product(s)
                        </p>
                        {previewNames.length > 0 && (
                          <p className="group-preview">
                            {previewNames.join(", ")}
                          </p>
                        )}
                      </div>
                      <div className="group-actions">
                        <button
                          className="btn-secondary btn-sm"
                          onClick={() => openEditGroup(group)}
                        >
                          Edit
                        </button>
                        <button
                          className="rm-btn"
                          onClick={() => removeGroup(group.id)}
                        >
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

        {/* BROADCAST */}
        {view === "broadcast" && (
          <section>
            <div className="page-head">
              <div>
                <h1>Broadcast</h1>
                <p className="sub">
                  Send products/groups to your Telegram channels
                </p>
              </div>
            </div>

            {channels.length === 0 ? (
              <div className="center-state">
                <p className="empty-icon">Channels</p>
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
                <div className="bc-col bc-col-sticky">
                  <div className="bc-card">
                    <h3 className="bc-title">Send Now</h3>
                    <div className="sum-row">
                      <span className="sub">Resolved products</span>
                      <strong>{selectedGroupProductsCount}</strong>
                    </div>
                    <div className="sum-row">
                      <span className="sub">Selected groups</span>
                      <strong>{selGroupIds.length}</strong>
                    </div>
                    <div className="sum-row">
                      <span className="sub">Selected channels</span>
                      <strong>{selChIds.length}</strong>
                    </div>
                    {progress > 0 && (
                      <div className="prog mt4">
                        <div
                          className="prog-fill"
                          style={{ width: progress + "%" }}
                        ></div>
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
                          {selCh[c.channelIdNormalized] ? "Selected: " : ""}
                          {c.chatTitle || c.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="bc-card">
                    <div className="bc-head-row">
                      <h3 className="bc-title">
                        Select Groups ({selGroupIds.length}/{groups.length})
                      </h3>
                      <div className="bc-btns">
                        <button
                          className="btn-text"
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
                        <button
                          className="btn-text"
                          onClick={() => setSelGroups({})}
                        >
                          None
                        </button>
                      </div>
                    </div>
                    {groups.length === 0 ? (
                      <p className="sub">
                        No groups yet. Create one from Product Groups page.
                      </p>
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
                            {selGroups[group.id] ? "Selected: " : ""}
                            {group.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bc-card">
                    <h3 className="bc-title">Create Interval</h3>
                    <div className="auto-row">
                      <span className="sub">Every</span>
                      <input
                        className="num-input"
                        type="number"
                        min="3"
                        value={seconds}
                        onChange={(e) => setSeconds(e.target.value)}
                      />
                      <span className="sub">seconds</span>
                      <button
                        className="btn-secondary btn-sm"
                        onClick={startAuto}
                        disabled={
                          savingInt || !canSendOrSchedule || Number(seconds) < 3
                        }
                      >
                        {savingInt ? "..." : "Start"}
                      </button>
                    </div>
                    <p className="sub mt4">Minimum interval is 3 seconds.</p>
                    {intervals.length > 0 && (
                      <div className="int-list">
                        {intervals.map((iv) => (
                          <div key={iv.id} className="int-row">
                            <span>
                              Every{" "}
                              {Math.max(
                                3,
                                Math.round(
                                  iv.everySeconds ||
                                    (iv.everyMinutes || 0) * 60,
                                ),
                              )}
                              sec -{" "}
                              {(iv.productIds?.length || 0) +
                                (iv.groupIds?.length || 0)}{" "}
                              selections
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
                        Select Products ({visibleSelectedCount}/{rangeFilteredBroadcastProducts.length})
                      </h3>
                      <div className="bc-btns">
                        <button
                          className="btn-text"
                          onClick={() => {
                            const n = {};
                            rangeFilteredBroadcastProducts.forEach(
                              (p) => (n[p.id] = true),
                            );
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
                    <input
                      type="search"
                      className="bc-search-input"
                      placeholder="Search products by name or price..."
                      value={broadcastSearch}
                      onChange={(e) => setBroadcastSearch(e.target.value)}
                    />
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
                          className="btn-text"
                          onClick={() => setBroadcastRangeFilter({})}
                        >
                          Clear range
                        </button>
                      )}
                    </div>
                    <div className="bc-products-scroll">
                      {broadcastProducts.length === 0 ? (
                        <p className="sub">No products found in selected groups.</p>
                      ) : filteredBroadcastProducts.length === 0 ? (
                        <p className="sub">No products match your search.</p>
                      ) : rangeFilteredBroadcastProducts.length === 0 ? (
                        <p className="sub">No products in selected ranges.</p>
                      ) : (
                        <div className="mini-grid">
                          {rangeFilteredBroadcastProducts.map((p) => (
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
                                  "https://placehold.co/200x140/f8fafc/cbd5e1?text=?"
                                }
                                alt={p.name}
                                className="mini-img"
                                onError={(e) => {
                                  e.target.src =
                                    "https://placehold.co/200x140/f8fafc/cbd5e1?text=?";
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
                      )}
                    </div>
                  </div>
                </div>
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
                      <span className="file-icon">Image</span>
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
                  placeholder="Write a short description..."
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
                  ? "Saving..."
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
                      {savingSub ? "Saving..." : "Add Subscribers"}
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
                        <div className="ch-icon">Channel</div>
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
                                <span
                                  className={`status-pill ${statusClass(row.status)}`}
                                >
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
                                          copyText(
                                            row.inviteLink,
                                            "Link copied",
                                          )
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

      {groupModal && (
        <div className="overlay" onClick={closeGroupModal}>
          <div
            className="modal modal-group"
            onClick={(e) => e.stopPropagation()}
          >
            <h2>
              {groupModal.id ? "Edit Product Group" : "Create Product Group"}
            </h2>
            <form onSubmit={saveGroup}>
              <div className="modal-group-body">
                {/* LEFT: group name */}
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
                  <div className="sum-row" style={{ padding: "0.5rem 0.75rem", background: "var(--bg)", borderRadius: "var(--r-sm)", border: "1px solid var(--border)" }}>
                    <span className="sub">Selected</span>
                    <strong>{groupModalProductIds.length}</strong>
                  </div>
                </div>

                {/* RIGHT: product search + list */}
                <div className="modal-group-right">
                  <div className="group-products-header">
                    <label>
                      Products ({rangeFilteredGroupProducts.length}
                      {groupSearch.trim() ? " matching" : " total"})
                    </label>
                  </div>
                  <input
                    type="search"
                    className="bc-search-input"
                    placeholder="Search by name or price..."
                    value={groupSearch}
                    onChange={(e) => setGroupSearch(e.target.value)}
                    style={{ marginBottom: "0.5rem" }}
                  />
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
                        className="btn-text"
                        onClick={() => setGroupRangeFilter({})}
                      >
                        Clear range
                      </button>
                    )}
                  </div>
                  <div className="group-product-list">
                    {filteredGroupProducts.length === 0 ? (
                      <p className="sub" style={{ padding: "0.75rem", gridColumn: "1/-1" }}>
                        No products match your search.
                      </p>
                    ) : rangeFilteredGroupProducts.length === 0 ? (
                      <p className="sub" style={{ padding: "0.75rem", gridColumn: "1/-1" }}>
                        No products in selected ranges.
                      </p>
                    ) : (
                      rangeFilteredGroupProducts.map((p) => (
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
                              p.imageUrl ||
                              "https://placehold.co/110x80/f8fafc/cbd5e1?text=?"
                            }
                            alt={p.name}
                            className="group-product-img"
                            onError={(e) => {
                              e.target.src =
                                "https://placehold.co/110x80/f8fafc/cbd5e1?text=?";
                            }}
                          />
                          <div className="group-product-meta">
                            <strong>{p.name}</strong>
                            {p.price && <span>{p.price}</span>}
                          </div>
                        </label>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div className="group-modal-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={closeGroupModal}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={groupSaving}
                >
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

      {/* MODAL */}
      {modal && (
        <div className="overlay" onClick={() => setModal(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <p className="modal-icon">Done</p>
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
