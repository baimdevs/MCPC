// Konfigurasi frontend Topup Baimstore (memanggil Vercel Serverless Function /api/kipay)
const CONFIG = {
  storeName: "Topup Baimstore",
  whatsappNumber: "6281234567890",
  apiEndpoint: "/api/kipay",
  storageKey: "baimstore_kipay_history_v1",
  pollIntervalMs: 3000,
  promoCodes: {
    BAIMHEMAT: { type: "flat", value: 1000, minOrder: 20000, label: "Potongan Rp1.000" },
    MLBB5: { type: "percent", value: 5, minOrder: 50000, label: "Diskon 5%" },
  },
};

const PRODUCTS = [
  { id: "ml-86", name: "86 Diamonds", price: 19500, oldPrice: 21500 },
  { id: "ml-wdp", name: "Weekly Diamond Pass", price: 27000, oldPrice: 29500 },
  { id: "ml-172", name: "172 Diamonds", price: 39000, oldPrice: 43000 },
  { id: "ml-257", name: "257 Diamonds", price: 58000, oldPrice: 63000 },
  { id: "ml-344", name: "344 Diamonds", price: 77500, oldPrice: 84000 },
  { id: "ml-429", name: "429 Diamonds", price: 96500, oldPrice: 105000 },
];

const state = {
  selectedProduct: PRODUCTS[1],
  activePromo: null,
  activeTrx: null,
  pollTimer: null,
};

const rupiah = (n) => "Rp" + Math.max(0, Math.round(Number(n) || 0)).toLocaleString("id-ID");

const formatDateTime = (iso) => {
  if (!iso) return "-";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? String(iso) : d.toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" });
};

// --- Penyimpanan sementara (localStorage) ---
function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(CONFIG.storageKey) || "[]");
  } catch {
    return [];
  }
}

function saveHistory(list) {
  localStorage.setItem(CONFIG.storageKey, JSON.stringify(list.slice(0, 50)));
  document.getElementById("historyCount").textContent = String(list.length);
}

function upsertTransaction(trx) {
  const list = loadHistory();
  const idx = list.findIndex((item) => item.trx_id === trx.trx_id);
  const record = { ...trx, saved_at: new Date().toISOString() };
  if (idx >= 0) {
    list[idx] = { ...list[idx], ...record };
  } else {
    list.unshift(record);
  }
  saveHistory(list);
  renderHistory();
}

function renderHistory() {
  const list = loadHistory();
  document.getElementById("historyCount").textContent = String(list.length);
  const container = document.getElementById("historyList");

  if (!list.length) {
    container.innerHTML = `<p class="hint" style="margin:0;">Belum ada transaksi tersimpan.</p>`;
    return;
  }

  container.innerHTML = list.map((tx) => {
    const status = (tx.status || "pending").toLowerCase();
    return `
      <div class="history-item">
        <div>
          <div class="history-title">${tx.trx_id} • ${rupiah(tx.amount)}</div>
          <div class="history-meta">${tx.note || "-"} • ${formatDateTime(tx.created_at || tx.saved_at)}</div>
        </div>
        <div style="display:flex; align-items:center; gap:8px;">
          <span class="status-badge badge-${status}">${status}</span>
          <button type="button" class="btn-secondary btn-sm" data-view="${tx.trx_id}">Lihat QR</button>
        </div>
      </div>
    `;
  }).join("");

  container.querySelectorAll("[data-view]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const found = loadHistory().find((t) => t.trx_id === btn.dataset.view);
      if (found) showTrxModal(found);
    });
  });
}

// --- API KiPay via Vercel Serverless Function ---
async function createKiPayTransaction(amount, note) {
  const res = await fetch(CONFIG.apiEndpoint, {
    method: "POST",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ amount: Math.round(amount), note }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || `Gagal membuat transaksi (HTTP ${res.status})`);
  }
  return data.data ?? data;
}

async function fetchKiPayStatus(trxId) {
  const url = `${CONFIG.apiEndpoint}?trx_id=${encodeURIComponent(trxId)}`;
  const res = await fetch(url, { headers: { "Accept": "application/json" } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || `Gagal cek status (HTTP ${res.status})`);
  }
  return data.data ?? data;
}

// --- Modal QRIS & Polling ---
function updateModalStatus(status) {
  const badge = document.getElementById("modalStatusBadge");
  const s = (status || "pending").toLowerCase();
  badge.textContent = s;
  badge.className = `status-badge badge-${s}`;
}

function showTrxModal(trx) {
  state.activeTrx = trx;
  const status = (trx.status || "pending").toLowerCase();

  document.getElementById("modalTrxId").textContent = trx.trx_id || "-";
  document.getElementById("modalNote").textContent = trx.note || "-";
  document.getElementById("modalReqAmount").textContent = rupiah(trx.requested_amount ?? trx.amount);
  document.getElementById("modalUniqueCode").textContent = "+" + (trx.unique_code ?? 0);
  document.getElementById("modalAmount").textContent = rupiah(trx.amount);
  document.getElementById("modalExpires").textContent = formatDateTime(trx.expires_at);
  updateModalStatus(status);

  const img = document.getElementById("qrImage");
  if (trx.qr_url) {
    img.src = trx.qr_url;
    img.onerror = () => {
      if (trx.qr_payload) {
        img.onerror = null;
        img.src = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(trx.qr_payload)}`;
      }
    };
  } else if (trx.qr_payload) {
    img.src = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(trx.qr_payload)}`;
  } else {
    img.src = "";
  }

  const waText = [
    `Halo ${CONFIG.storeName}, konfirmasi pembayaran:`,
    `TRX ID: ${trx.trx_id}`,
    `Catatan: ${trx.note || "-"}`,
    `Total Final: ${rupiah(trx.amount)}`,
    `Status: ${status}`,
  ].join("\n");
  document.getElementById("waConfirmBtn").href =
    `https://wa.me/${CONFIG.whatsappNumber}?text=${encodeURIComponent(waText)}`;

  const modal = document.getElementById("qrisModal");
  modal.classList.remove("hidden");
  modal.setAttribute("aria-hidden", "false");
  document.getElementById("modalMsg").textContent = "";

  startPolling(trx.trx_id, status);
}

function stopPolling() {
  if (state.pollTimer) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
}

function startPolling(trxId, currentStatus) {
  stopPolling();
  if (!trxId || currentStatus !== "pending") return;

  state.pollTimer = setInterval(async () => {
    try {
      const updated = await fetchKiPayStatus(trxId);
      upsertTransaction(updated);
      updateModalStatus(updated.status);
      if ((updated.status || "").toLowerCase() !== "pending") {
        stopPolling();
        document.getElementById("modalMsg").textContent = `Status terbaru: ${updated.status}`;
      }
    } catch {
      // Abaikan error polling sementara
    }
  }, CONFIG.pollIntervalMs);
}

function closeModal() {
  stopPolling();
  const modal = document.getElementById("qrisModal");
  modal.classList.add("hidden");
  modal.setAttribute("aria-hidden", "true");
}

// --- UI Produk MLBB ---
function calcTotals() {
  const base = state.selectedProduct ? state.selectedProduct.price : 0;
  let discount = 0;
  if (state.activePromo && base >= state.activePromo.minOrder) {
    discount = state.activePromo.type === "percent"
      ? (base * state.activePromo.value) / 100
      : state.activePromo.value;
  }
  return { base, discount: Math.round(discount), total: Math.max(0, Math.round(base - discount)) };
}

function renderProducts() {
  const grid = document.getElementById("productGrid");
  grid.innerHTML = PRODUCTS.map((item) => {
    const pct = item.oldPrice > item.price
      ? Math.round(((item.oldPrice - item.price) / item.oldPrice) * 100)
      : 0;
    const isActive = state.selectedProduct?.id === item.id;
    return `
      <button type="button" class="product-item ${isActive ? "active" : ""}" data-id="${item.id}">
        ${pct > 0 ? `<span class="discount-badge">-${pct}%</span>` : ""}
        <div class="product-name">${item.name}</div>
        <div class="product-price">${rupiah(item.price)}</div>
        ${item.oldPrice > item.price ? `<div class="product-old">${rupiah(item.oldPrice)}</div>` : ""}
      </button>
    `;
  }).join("");

  grid.querySelectorAll(".product-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.selectedProduct = PRODUCTS.find((p) => p.id === btn.dataset.id);
      renderProducts();
      renderSummary();
    });
  });
}

function renderSummary() {
  const { base, discount, total } = calcTotals();
  document.getElementById("sumProduct").textContent = state.selectedProduct ? state.selectedProduct.name : "Belum dipilih";
  document.getElementById("sumBase").textContent = rupiah(base);
  document.getElementById("sumDiscount").textContent = "-" + rupiah(discount);
  document.getElementById("sumTotal").textContent = rupiah(total);
}

// --- Events ---
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
  });
});

document.getElementById("applyPromoBtn").addEventListener("click", () => {
  const code = document.getElementById("promoInput").value.trim().toUpperCase();
  const msg = document.getElementById("promoMsg");
  if (!code) { state.activePromo = null; msg.textContent = ""; renderSummary(); return; }

  const promo = CONFIG.promoCodes[code];
  if (!promo) {
    state.activePromo = null;
    msg.textContent = "Kode promo tidak ditemukan.";
    msg.style.color = "var(--danger)";
    renderSummary();
    return;
  }
  const base = state.selectedProduct ? state.selectedProduct.price : 0;
  if (base < promo.minOrder) {
    state.activePromo = null;
    msg.textContent = `Minimal belanja ${rupiah(promo.minOrder)} untuk kode ${code}.`;
    msg.style.color = "var(--gold)";
    renderSummary();
    return;
  }
  state.activePromo = promo;
  msg.textContent = `Promo ${code} aktif: ${promo.label}`;
  msg.style.color = "var(--green)";
  renderSummary();
});

document.getElementById("checkoutBtn").addEventListener("click", async () => {
  const userId = document.getElementById("userId").value.trim();
  const zoneId = document.getElementById("zoneId").value.trim();
  const errEl = document.getElementById("formError");
  const btn = document.getElementById("checkoutBtn");

  if (!userId || !zoneId) { errEl.textContent = "Isi User ID dan Zone ID terlebih dahulu."; return; }
  if (!state.selectedProduct) { errEl.textContent = "Pilih nominal diamond terlebih dahulu."; return; }
  errEl.textContent = "";

  const { total } = calcTotals();
  const note = `${state.selectedProduct.name} | ${userId}(${zoneId})`;

  btn.disabled = true;
  btn.textContent = "Membuat QRIS...";
  try {
    const trx = await createKiPayTransaction(total, note);
    upsertTransaction(trx);
    showTrxModal(trx);
  } catch (err) {
    errEl.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = "Buat QRIS Pembayaran";
  }
});

document.querySelectorAll(".btn-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    document.getElementById("customAmount").value = chip.dataset.amt;
  });
});

document.getElementById("customPayBtn").addEventListener("click", async () => {
  const amount = Number(document.getElementById("customAmount").value);
  const note = document.getElementById("customNote").value.trim() || `custom_test_${Date.now().toString().slice(-5)}`;
  const errEl = document.getElementById("customError");
  const btn = document.getElementById("customPayBtn");

  if (!amount || amount < 100) { errEl.textContent = "Masukkan nominal valid (minimal Rp100)."; return; }
  errEl.textContent = "";

  btn.disabled = true;
  btn.textContent = "Membuat QRIS...";
  try {
    const trx = await createKiPayTransaction(amount, note);
    upsertTransaction(trx);
    showTrxModal(trx);
  } catch (err) {
    errEl.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = "Generate QRIS Custom";
  }
});

document.getElementById("checkStatusBtn").addEventListener("click", async () => {
  if (!state.activeTrx?.trx_id) return;
  const msg = document.getElementById("modalMsg");
  msg.textContent = "Mengecek status...";
  try {
    const updated = await fetchKiPayStatus(state.activeTrx.trx_id);
    upsertTransaction(updated);
    updateModalStatus(updated.status);
    msg.textContent = `Status terbaru: ${updated.status}`;
  } catch (err) {
    msg.textContent = err.message;
  }
});

document.getElementById("clearHistoryBtn").addEventListener("click", () => {
  localStorage.removeItem(CONFIG.storageKey);
  renderHistory();
});

document.getElementById("closeModalBtn").addEventListener("click", closeModal);
document.getElementById("modalBackdrop").addEventListener("click", closeModal);

renderProducts();
renderSummary();
renderHistory();
