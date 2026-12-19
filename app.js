"use strict";
/* MasterHub — buyurtma, ombor, vozvrat, hisobot va 58mm chek. */
const CFG = window.MASTERHUB_CONFIG;
const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY);
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $("#app");
const TZ = "Asia/Tashkent";

const ST = { qoralama: "Qoralama", tasdiqlangan: "Tasdiqlangan", jonatildi: "Yo'lda", yetkazildi: "Yetkazildi", qaytmoqda: "Qaytmoqda", qaytdi: "Qaytdi", bekor: "Bekor" };
const UST = { omborda: "Omborda", buyurtmada: "Buyurtmada", yolda: "Yo'lda", sotildi: "Sotildi", qaytmoqda: "Qaytmoqda", qaytdi: "Qaytdi (omborda)" };
const STOCK_OK = ["omborda", "qaytdi"]; // buyurtmaga biriktirsa bo'ladigan donalar

let USER = null, SETTINGS = {}, PRODUCTS = [];
let ordersTab = "hammasi", ordersQ = "", ordersF = { region: "", product: "", from: "", to: "" };
let PREFILL = null;

/* ---------- yordamchilar ---------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDT = (iso) => iso ? new Date(iso).toLocaleString("en-GB", { timeZone: TZ, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
const dayStr = (iso) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: TZ });
const todayStr = () => dayStr(new Date().toISOString());
const money = (n) => (Math.round(Number(n) || 0)).toLocaleString("en-US").replace(/,/g, " ") + " so'm";
const num = (v) => { const n = parseInt(String(v ?? "").replace(/\D/g, ""), 10); return isNaN(n) ? 0 : n; };
const daysSince = (iso) => Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
const addDays = (iso, d) => fmtDT(new Date(new Date(iso).getTime() + d * 864e5).toISOString()).slice(0, 10);
function normPhone(p) {
  const d = String(p || "").replace(/\D/g, "");
  if (d.length === 9) return "+998" + d;
  if (d.length === 12) return "+" + d;
  return String(p || "").trim();
}
function fmtPhone(p) {
  const m = /^\+998(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(p || "");
  return m ? `+998 ${m[1]} ${m[2]} ${m[3]} ${m[4]}` : (p || "");
}
function toast(msg, err) {
  const t = document.createElement("div");
  t.className = "toast" + (err ? " err" : "");
  t.textContent = msg;
  $("#toast").appendChild(t);
  setTimeout(() => t.remove(), err ? 5000 : 2200);
}
const fail = (e) => { console.error(e); toast(e?.message || String(e), true); };
async function q(p) { const r = await p; if (r.error) throw r.error; return r.data; }
function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch { /* ruxsat yo'q */ } }

function modal(title, body, onOk, okText = "Saqlash") {
  const m = document.createElement("div");
  m.className = "modal";
  m.innerHTML = `<div class="sheet"><h2>${esc(title)}</h2><form>${body}<div class="row end"><button type="button" class="btn ghost" data-x>Bekor</button><button class="btn primary">${esc(okText)}</button></div></form></div>`;
  document.body.appendChild(m);
  $("[data-x]", m).onclick = () => m.remove();
  m.addEventListener("click", (e) => { if (e.target === m) m.remove(); });
  $("form", m).onsubmit = async (e) => {
    e.preventDefault();
    try { await onOk(new FormData(e.target)); m.remove(); } catch (err) { fail(err); }
  };
  const f = $("input,select", m); if (f) f.focus();
}

/* ---------- tema ---------- */
function applyTheme() {
  const t = lsGet("theme");
  document.documentElement.setAttribute("data-theme", t === "light" ? "light" : "dark");
}
function toggleTheme() {
  const cur = document.documentElement.getAttribute("data-theme") || "dark";
  const next = cur === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  lsSet("theme", next);
}
applyTheme();

/* ---------- ma'lumotlarni yuklash ---------- */
async function loadSettings() {
  const rows = await q(sb.from("settings").select("*").eq("id", 1));
  SETTINGS = rows[0] || {};
}
async function loadProducts() {
  PRODUCTS = await q(sb.from("products").select("*").order("name"));
}
async function ev(orderId, kind, detail) {
  await q(sb.from("order_events").insert({ order_id: orderId, kind, detail: detail || "" }));
}
const genNumber = () => {
  const c = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; let s = "";
  for (let i = 0; i < 8; i++) s += c[Math.floor(Math.random() * c.length)];
  return `#${SETTINGS.order_prefix || "ORD"}-${s}`;
};
const unitStatusFor = (os) => ({ qoralama: "buyurtmada", tasdiqlangan: "buyurtmada", jonatildi: "yolda", yetkazildi: "sotildi", qaytmoqda: "qaytmoqda" }[os] || "buyurtmada");

/* ---------- kirish ---------- */
function renderLogin(msg) {
  app.innerHTML = `<div class="login"><div class="hero"><h1>MasterHub</h1>
  <p>Buyurtmalar va ombor hisobi</p></div>
  <form id="lf" class="card stack">
    <div><label>Email</label><input name="email" type="email" autocomplete="username" required></div>
    <div><label>Parol</label><input name="password" type="password" autocomplete="current-password" required></div>
    ${msg ? `<div class="neg small">${esc(msg)}</div>` : ""}
    <button class="btn primary" style="width:100%">Kirish</button>
  </form></div>`;
  $("#lf").onsubmit = async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const { error } = await sb.auth.signInWithPassword({ email: f.get("email"), password: f.get("password") });
    if (error) return renderLogin("Email yoki parol noto'g'ri");
    boot();
  };
}

async function boot() {
  const { data } = await sb.auth.getSession();
  USER = data.session?.user || null;
  if (!USER) return renderLogin();
  const staff = await sb.from("staff").select("role").eq("user_id", USER.id);
  if (staff.error || !staff.data?.length) {
    await sb.auth.signOut();
    return renderLogin("Bu hisobga ruxsat berilmagan");
  }
  try { await Promise.all([loadSettings(), loadProducts()]); } catch (e) { return renderLogin("Baza ulanmadi: " + (e.message || e)); }
  route();
}
window.addEventListener("hashchange", () => USER && route());

/* ---------- qobiq va marshrut ---------- */
const MAIN_NAV = [["orders", "Buyurtmalar", "#/orders", "☷"], ["ai", "AI buyurtmalar", "#/ai", "✦"], ["stock", "Mahsulotlarim (ombor)", "#/stock", "▣"], ["report", "Hisobot", "#/report", "≡"], ["settings", "Sozlamalar", "#/settings", "⚙"]];
const SOON = {
  home: ["⌂", "Bosh sahifa", "Kunlik sotuv, daromad va oxirgi 7 kun grafigi bir joyda ko'rinadi."],
  leads: ["☺", "Lidlar CRM", "Instagram va Facebook'dan kelgan lidlar jadvali, har bir lid bilan ishlash tarixi."],
  leadstat: ["◴", "Lid statistikasi", "Qaysi reklama qancha lid va buyurtma keltirgani, lidning buyurtmaga aylanish foizi."],
  logistics: ["⇄", "Logistika", "Chopar Express bilan yuk holatini avtomatik kuzatish va kechikkanlarni ko'rsatish."],
  analytics: ["▥", "Analitika", "Mahsulotlar bo'yicha sotuv, foyda va konversiya tahlili."],
  finance: ["₿", "Moliya", "Daromad, xarajat va reklama sarfini bir joyda hisoblash."],
  cash: ["▤", "Kassa", "Naqd va karta tushumlarini yuritish."],
  flows: ["⑂", "Oqimlar", "Mahsulot bo'yicha reklama oqimlari va ularning natijasi."],
  staff: ["⚇", "Xodimlar", "Operator va ishchilarni qo'shish, ularga huquq berish."],
  agent: ["✧", "AI Agent", "AI Instagram va Facebook lichkasida mijoz bilan gaplashadi, raqam, manzil va mahsulotni aniqlaydi, so'ng \"AI buyurtmalar\" bo'limiga yuboradi."],
  target: ["◎", "Target AI", "AI yordamida reklama (target) yaratish va boshqarish."],
  telegram: ["➤", "Telegram bot", "Yangi buyurtma va lid haqida Telegramga xabar yuborish."],
};
function shell(active, inner) {
  const nm = SETTINGS.seller_name || "MasterHub";
  const ini = nm.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  const link = ([k, t, h, ic]) => `<a href="${h}" class="${active === k ? "on" : ""}"><span class="ic">${ic}</span>${t}${k === "ai" ? `<span class="bd" id="aibd" hidden></span>` : ""}</a>`;
  app.innerHTML = `<div class="layout">
  <aside class="side" id="side">
    <div class="brand"><i>M</i><span>MasterHub</span></div>
    <h4>Asosiy</h4>${MAIN_NAV.map(link).join("")}
    <h4>Tez orada</h4>${Object.entries(SOON).map(([k, v]) => `<a href="#/soon/${k}" class="${active === "soon:" + k ? "on" : ""}"><span class="ic">${v[0]}</span>${v[1]}</a>`).join("")}
    <button class="out" id="out">Chiqish</button>
  </aside>
  <div class="backdrop" id="bd"></div>
  <div class="content">
    <div class="topbar">
      <button class="iconbtn burger" id="burger" aria-label="Menyu">☰</button><span class="logo">MasterHub</span>
      <form class="search" id="sf"><input id="sq" placeholder="Raqam, telefon yoki ism" enterkeyhint="search"><button class="iconbtn" type="button" id="scan" title="Skaner">▦</button></form>
      <button class="iconbtn" id="theme" title="Kunduzgi/tungi rejim">◐</button>
      <div class="userpill"><i>${esc(ini)}</i>${esc(nm)}</div>
    </div>
    <main class="shell" id="main">${inner}</main>
  </div></div>
  <nav class="nav">${MAIN_NAV.map(([k, t, h]) => `<a href="${h}" class="${active === k ? "on" : ""}">${t.replace(" (ombor)", "").replace("Mahsulotlarim", "Ombor").replace("AI buyurtmalar", "AI")}</a>`).join("")}</nav>`;
  $("#theme").onclick = toggleTheme;
  $("#sf").onsubmit = (e) => { e.preventDefault(); const v = $("#sq").value.trim(); if (v) location.hash = "#/find/" + encodeURIComponent(v); };
  $("#scan").onclick = scan;
  const side = $("#side"), bd = $("#bd");
  const tog = (on) => { side.classList.toggle("open", on); bd.classList.toggle("open", on); };
  $("#burger").onclick = () => tog(!side.classList.contains("open"));
  bd.onclick = () => tog(false);
  $("#out").onclick = async () => { await sb.auth.signOut(); USER = null; renderLogin(); };
  sb.from("ai_leads").select("id", { count: "exact", head: true }).eq("status", "yangi").then((r) => {
    const n = r.count || 0, el = $("#aibd"); if (el && n) { el.textContent = n; el.hidden = false; }
  }).catch(() => {});
}

async function route() {
  const [, view, arg] = location.hash.split("/");
  try {
    if (view === "order") return await viewOrder(arg);
    if (view === "stock") return await viewStock();
    if (view === "unit") return await viewUnit(arg);
    if (view === "ai") return await viewAI();
    if (view === "soon") return viewSoon(arg);
    if (view === "report") return await viewReport();
    if (view === "settings") return await viewSettings();
    if (view === "find") return await viewFind(decodeURIComponent(arg || ""));
    return await viewOrders();
  } catch (e) { fail(e); }
}

/* ---------- skaner (kamera) ---------- */
async function scan() {
  if (!("BarcodeDetector" in window)) return toast("Bu brauzerda kamera skaneri yo'q. Skaner qurilmasi yoki qidiruvdan foydalaning", true);
  let stream;
  const box = document.createElement("div");
  box.className = "scanbox";
  box.innerHTML = `<video playsinline muted></video><button class="btn">Yopish</button>`;
  document.body.appendChild(box);
  const stop = () => { stream?.getTracks().forEach((t) => t.stop()); box.remove(); };
  $("button", box).onclick = stop;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
    const v = $("video", box); v.srcObject = stream; await v.play();
    const det = new BarcodeDetector({ formats: ["data_matrix", "qr_code"] });
    const tick = async () => {
      if (!box.isConnected) return;
      try {
        const r = await det.detect(v);
        if (r.length) { const val = r[0].rawValue.trim().split(/\s+/)[0]; stop(); location.hash = "#/find/" + encodeURIComponent(val); return; }
      } catch { /* keyingi kadr */ }
      setTimeout(tick, 250);
    };
    tick();
  } catch (e) { stop(); fail(e); }
}

/* ---------- 1. Buyurtmalar ---------- */
function returnBadge(o) {
  if (o.status !== "qaytmoqda" || !o.cancelled_at) return "";
  const d = daysSince(o.cancelled_at), mn = SETTINGS.return_min_days || 7, mx = SETTINGS.return_max_days || 10;
  if (d > mx) return `<span class="chip st-late">Kechikdi (${d}-kun)</span>`;
  if (d >= mn) return `<span class="chip st-jonatildi">Qaytishi mumkin (${d}-kun)</span>`;
  return `<span class="chip st-qaytmoqda">Kutilmoqda (${d}-kun)</span>`;
}
async function viewOrders() {
  shell("orders", `<div class="empty">Yuklanmoqda…</div>`);
  const all = await q(sb.from("orders").select("*, order_items(name,price,cost)").order("created_at", { ascending: false }).limit(1000));
  const groups = {
    hammasi: () => true, qoralama: (o) => o.status === "qoralama", tasdiqlangan: (o) => o.status === "tasdiqlangan",
    jonatildi: (o) => o.status === "jonatildi", yetkazildi: (o) => o.status === "yetkazildi",
    qaytmoqda: (o) => o.status === "qaytmoqda", yopiq: (o) => o.status === "qaytdi" || o.status === "bekor",
  };
  const names = { hammasi: "Hammasi", qoralama: "Qoralama", tasdiqlangan: "Tasdiqlangan", jonatildi: "Yo'lda", yetkazildi: "Yetkazilgan", qaytmoqda: "Qaytmoqda", yopiq: "Qaytgan/bekor" };
  const draw = () => {
    const needle = ordersQ.toLowerCase(), F = ordersF;
    let list = all.filter(groups[ordersTab]).filter((o) => !needle || [o.number, o.customer_name, o.phone, o.tracking_number].join(" ").toLowerCase().includes(needle))
      .filter((o) => !F.region || o.region === F.region)
      .filter((o) => !F.product || (o.order_items || []).some((i) => i.name === F.product))
      .filter((o) => !F.from || dayStr(o.created_at) >= F.from)
      .filter((o) => !F.to || dayStr(o.created_at) <= F.to);
    if (ordersTab === "qaytmoqda") list.sort((a, b) => new Date(a.cancelled_at) - new Date(b.cancelled_at));
    const opt = (arr, v) => arr.map((x) => `<option ${x === v ? "selected" : ""}>${esc(x)}</option>`).join("");
    $("#main").innerHTML = `
      <div class="phead"><div><h1>Buyurtmalar</h1><p>Barcha buyurtmalar, ularning holati va qayerdaligi.</p></div>
        <div class="acts"><button class="btn" id="goai">✦ AI buyurtmalar</button><button class="btn primary" id="newo">+ Yangi buyurtma</button></div></div>
      <div class="tabs">${Object.keys(names).map((k) => `<button class="tab ${k === ordersTab ? "on" : ""}" data-t="${k}">${names[k]}<i>${all.filter(groups[k]).length}</i></button>`).join("")}</div>
      <div class="filters">
        <div class="wide"><label>Qidiruv: mijoz, telefon yoki raqam</label><input id="oq" value="${esc(ordersQ)}"></div>
        <div><label>Viloyat</label><select id="fr"><option value="">Barcha viloyatlar</option>${opt(Object.keys(window.REGIONS), F.region)}</select></div>
        <div><label>Mahsulot</label><select id="fp"><option value="">Barcha mahsulotlar</option>${opt(PRODUCTS.map((p) => p.name), F.product)}</select></div>
        <div><label>Sanadan</label><input type="date" id="ff" value="${F.from}"></div>
        <div><label>Sanagacha</label><input type="date" id="ft" value="${F.to}"></div>
        <button class="btn" id="fclear">Tozalash</button>
      </div>
      <div class="otable"><div class="orow ohead"><div>№</div><div>Mijoz</div><div>Manzil</div><div>Mahsulotlar</div><div class="tot">Jami</div><div>Holat</div><div>Sana</div></div>
      ${list.length ? list.map((o) => `<a class="orow" href="#/order/${o.id}">
        <div class="no">${esc(o.number)}</div>
        <div><b>${esc(o.customer_name || "Ismsiz")}</b><div class="sub">${esc(fmtPhone(o.phone))}</div></div>
        <div>${esc(o.region)}<div class="sub">${esc(o.district)}</div></div>
        <div class="small">${esc(groupNames(o.order_items || []).join(", ") || "Mahsulotsiz")}</div>
        <div class="tot">${money(o.total)}</div>
        <div><span class="chip st-${o.status}">${ST[o.status]}</span> ${returnBadge(o)}</div>
        <div class="sub">${fmtDT(o.created_at)}</div></a>`).join("") : `<div class="empty">Bu bo'limda buyurtma yo'q</div>`}</div>`;
    $("#newo").onclick = () => (location.hash = "#/order/new");
    $("#goai").onclick = () => (location.hash = "#/ai");
    $$(".tab").forEach((b) => (b.onclick = () => { ordersTab = b.dataset.t; draw(); }));
    const oq = $("#oq"); oq.oninput = () => { ordersQ = oq.value; const p = oq.selectionStart; draw(); const n = $("#oq"); n.focus(); n.setSelectionRange(p, p); };
    $("#fr").onchange = (e) => { ordersF.region = e.target.value; draw(); };
    $("#fp").onchange = (e) => { ordersF.product = e.target.value; draw(); };
    $("#ff").onchange = (e) => { ordersF.from = e.target.value; draw(); };
    $("#ft").onchange = (e) => { ordersF.to = e.target.value; draw(); };
    $("#fclear").onclick = () => { ordersQ = ""; ordersF = { region: "", product: "", from: "", to: "" }; draw(); };
  };
  draw();
}

/* ---------- 2. Buyurtma sahifasi ---------- */
let cur = null; // {order, items, events, manualTotal, disc, discTouched}
/* Chegirma: 2 va undan ko'p mahsulotga avtomatik 5%. Foizni o'zgartirsa yoki jami summani qo'lda yozsa bo'ladi. */
const DISC_PCT = 5, DISC_MIN_ITEMS = 2;
const autoDisc = (n) => (n >= DISC_MIN_ITEMS ? DISC_PCT : 0);
const calcTotal = (sum, d) => Math.round(sum * (1 - (d || 0) / 100));
function initDisc(c) { // saqlangan buyurtma uchun chegirma foizini jami summadan topadi
  const sum = c.items.reduce((s, i) => s + (i.price || 0), 0), t = c.order.total || 0;
  c.disc = sum > 0 && t < sum ? Math.round((1 - t / sum) * 100) : 0;
  c.discTouched = c.disc !== autoDisc(c.items.length);
  c.manualTotal = t !== calcTotal(sum, c.disc);
}
const FIELD_NAMES = { customer_name: "Ism", phone: "Telefon", region: "Viloyat", district: "Tuman/shahar", address: "Mahalla va uy", note: "Izoh", total: "Jami summa", delivery_cost: "Pochta narxi", tracking_number: "Kuzatuv raqami" };

async function viewOrder(id) {
  shell("orders", `<div class="empty">Yuklanmoqda…</div>`);
  if (id === "new" && PREFILL) {
    const P = PREFILL; PREFILL = null;
    const txt = (P.product_text || "").toLowerCase();
    const p = txt && PRODUCTS.find((x) => txt.includes(x.name.toLowerCase()) || x.name.toLowerCase().includes(txt));
    const n = Math.max(1, Math.min(50, P.qty || 1));
    const each = p ? p.sell_price : Math.round((P.price || 0) / n);
    const items = Array.from({ length: n }, () => p ? { product_id: p.id, name: p.name, price: each, cost: p.cost_price } : { product_id: "", name: P.product_text || "", price: each, cost: 0 });
    const sum0 = items.reduce((s, i) => s + i.price, 0);
    cur = { order: { status: "qoralama", total: P.price || calcTotal(sum0, autoDisc(n)), delivery_cost: 0, tracking_number: "", ...P.order }, items, events: [], manualTotal: false, leadId: P.leadId };
    initDisc(cur);
  } else if (id === "new") {
    cur = { order: { status: "qoralama", customer_name: "", phone: "", region: "", district: "", address: "", note: "", total: 0, delivery_cost: 0, tracking_number: "" }, items: [], events: [], manualTotal: false, disc: 0, discTouched: false };
  } else {
    const [o] = await q(sb.from("orders").select("*").eq("id", id));
    if (!o) { $("#main").innerHTML = `<div class="empty">Buyurtma topilmadi</div>`; return; }
    const items = await q(sb.from("order_items").select("*").eq("order_id", id).order("created_at"));
    const ids = items.map((i) => i.unit_id).filter(Boolean);
    const units = ids.length ? await q(sb.from("units").select("id,serial,status,auto").in("id", ids)) : [];
    items.forEach((i) => { const u = units.find((x) => x.id === i.unit_id); i.serial = u?.serial || ""; i.ustatus = u?.status || ""; i.auto = !!u?.auto; });
    const events = await q(sb.from("order_events").select("*").eq("order_id", id).order("at"));
    cur = { order: o, items, events, manualTotal: false };
    initDisc(cur);
  }
  drawOrder();
}

const sameGrp = (a, b) => a && b && a.product_id && a.product_id === b.product_id && a.price === b.price && a.cost === b.cost;
const grpSize = (i) => { let n = 1; while (sameGrp(cur.items[i], cur.items[i + n])) n++; return n; };
function groupNames(list) {
  const m = new Map();
  list.forEach((i) => { const k = i.name; m.set(k, (m.get(k) || 0) + 1); });
  return [...m].map(([n, c]) => (c > 1 ? `${n} ×${c}` : n));
}
function itemsHtml() {
  if (!cur.items.length) return `<div class="muted small">Mahsulot qo'shilmagan</div>`;
  let html = "";
  for (let i = 0; i < cur.items.length;) {
    const it = cur.items[i], g = grpSize(i), grp = cur.items.slice(i, i + g);
    const serials = grp.filter((x) => x.serial).map((x) => `<a href="#/unit/${x.unit_id}">${esc(x.serial)}</a>`).join(", ");
    html += `<div class="ln" data-i="${i}">
    <div class="nm"><label>Mahsulot</label><select data-f="product_id">
      <option value="">— qo'lda yozish —</option>${PRODUCTS.map((p) => `<option value="${p.id}" ${p.id === it.product_id ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>
      ${it.product_id ? "" : `<input data-f="name" placeholder="Mahsulot nomi" value="${esc(it.name)}" style="margin-top:6px">`}</div>
    ${it.product_id ? `<div><label>Soni</label><input data-f="qty" inputmode="numeric" value="${g}"></div>` : `<div></div>`}
    <div><label>Sotish narxi</label><input data-f="price" inputmode="numeric" value="${it.price || ""}"></div>
    <div><label>Tan narx</label><input data-f="cost" inputmode="numeric" value="${it.cost || ""}"></div>
    <button type="button" class="btn sm danger" data-del="${i}">✕</button>
    ${serials ? `<div class="serial">Raqam: ${serials}</div>` : ""}
    ${grp.some((x) => x.auto) ? `<div class="serial" style="color:#d97706;font-weight:600">⏳ Omborda yo'q — ${grp.filter((x) => x.auto).length} ta mahsulotni olib kelish kerak. Kelgach "Ombor"da dona qo'shsangiz, o'zi biriktiriladi</div>` : ""}</div>`;
    i += g;
  }
  return html;
}

function actionButtons(s) {
  const b = (k, t, cls = "") => `<button type="button" class="btn ${cls}" data-act="${k}">${t}</button>`;
  const m = {
    new: [b("confirm", "Saqlash va tasdiqlash", "primary")],
    qoralama: [b("confirm", "Tasdiqlash", "primary"), b("delete", "O'chirish", "danger")],
    tasdiqlangan: [b("ship", "Jo'natildi", "primary"), b("cancel", "Bekor qilish", "danger")],
    jonatildi: [b("deliver", "Yetkazildi", "primary"), b("return", "Mijoz atmen qildi", "danger")],
    qaytmoqda: [b("received", "Qabul qildim (qaytdi)", "primary"), b("customer", "Mijoz oldi")],
  };
  return (m[s] || []).join("");
}

function drawOrder() {
  const o = cur.order, isNew = !o.id, regions = Object.keys(window.REGIONS);
  const dists = window.REGIONS[o.region] || [];
  $("#main").innerHTML = `<a class="back" href="#/orders">← Buyurtmalarga qaytish</a>
  <div class="phead"><div><h1>${isNew ? "Yangi buyurtma" : "Buyurtma " + esc(o.number)}</h1>${isNew ? "" : `<p><span class="chip st-${o.status}">${ST[o.status]}</span> ${returnBadge(o)}</p>`}</div></div>
  <div class="cols"><div>
  <form id="of" autocomplete="off">
  <div class="card stack"><h2>Mijoz</h2><div class="grid2">
    <div><label>Ism</label><input name="customer_name" value="${esc(o.customer_name)}"></div>
    <div><label>Telefon</label><input name="phone" inputmode="tel" placeholder="90 123 45 67" value="${esc(o.phone)}"></div></div></div>
  <div class="card stack"><h2>Manzil</h2><div class="grid2">
    <div><label>Viloyat</label><select name="region"><option value="">Tanlang</option>${regions.map((r) => `<option ${r === o.region ? "selected" : ""}>${esc(r)}</option>`).join("")}</select></div>
    <div><label>Tuman / shahar</label><select name="district"><option value="">Tanlang</option>${dists.map((d) => `<option ${d === o.district ? "selected" : ""}>${esc(d)}</option>`).join("")}</select></div></div>
    <div><label>Mahalla va uy</label><input name="address" placeholder="Mahalla, ko'cha, uy raqami, mo'ljal" value="${esc(o.address)}"></div></div>
  <div class="card"><h2>Mahsulotlar</h2><div class="lines" id="lines">${itemsHtml()}</div>
    <div class="row end" style="justify-content:flex-start"><button type="button" class="btn sm" id="additem">+ Mahsulot qo'shish</button></div></div>
  <div class="card stack"><div class="grid2">
    <div><label>Chegirma (%) — ${DISC_MIN_ITEMS} va undan ko'p mahsulotga avtomatik ${DISC_PCT}%</label><input name="discount" inputmode="numeric" value="${cur.disc || ""}" placeholder="0"></div>
    <div><label>Jami (mijozdan olinadi)</label><input name="total" inputmode="numeric" value="${o.total || ""}"></div>
    <div><label>Pochta xizmati narxi</label><input name="delivery_cost" inputmode="numeric" value="${o.delivery_cost || ""}"></div></div>
    <div><label>Chopar kuzatuv raqami</label><div class="row"><input name="tracking_number" class="grow" placeholder="16 xonali raqam" value="${esc(o.tracking_number)}">
      <button type="button" class="btn sm" id="track">Chopar'da ko'rish</button></div></div>
    <div><label>Izoh</label><textarea name="note">${esc(o.note)}</textarea></div>
    <dl class="kv" id="calc"></dl></div>
  ${o.status === "qaytmoqda" ? retPanel(o) : ""}
  <div class="row"><button class="btn primary">Saqlash</button>${actionButtons(isNew ? "new" : o.status)}
    ${isNew ? "" : `<button type="button" class="btn right" data-act="label">Chek</button><button type="button" class="btn" data-act="itemlabels">Mahsulot cheklari</button>`}</div>
  </form></div>
  <div>${isNew ? "" : progressHtml(o) + `<div class="card"><h2>Holatlar tarixi</h2><ul class="timeline">${cur.events.slice().reverse().map((e) => `<li><b>${esc(e.kind)}</b> ${esc(e.detail)}<div class="when">${fmtDT(e.at)}</div></li>`).join("")}</ul></div>`}</div></div>`;
  bindOrder();
  recalc();
}

function progressHtml(o) {
  const st = [["Yaratildi", o.created_at], ["Tasdiqlandi", o.confirmed_at], ["Pochtaga berildi", o.shipped_at], ["Yetkazildi", o.delivered_at]];
  if (o.status === "bekor") st.push(["Bekor qilindi", o.cancelled_at, "bad"]);
  if (o.status === "qaytmoqda" || o.status === "qaytdi") st.push(["Qaytmoqda", o.cancelled_at, "bad"]);
  if (o.status === "qaytdi") st.push(["Qaytib keldi", o.returned_at, "bad"]);
  return `<div class="card"><h2>Buyurtma qayerda</h2><ul class="steps">${st.map(([t, d, c]) => `<li class="${d ? (c || "done") : ""}"><span class="dot">✓</span><b>${t}</b>${d ? `<small>${fmtDT(d)}</small>` : ""}</li>`).join("")}</ul></div>`;
}
function retPanel(o) {
  const mn = SETTINGS.return_min_days || 7, mx = SETTINGS.return_max_days || 10;
  return `<div class="card"><h2>Qaytish</h2>
  <div class="small">Bekor qilingan: <b>${fmtDT(o.cancelled_at)}</b> (${daysSince(o.cancelled_at)}-kun)<br>
  Kutilayotgan muddat: <b>${addDays(o.cancelled_at, mn)}</b> dan <b>${addDays(o.cancelled_at, mx)}</b> gacha</div>
  <div class="row" style="margin-top:10px"><label style="margin:0;display:flex;gap:8px;align-items:center;color:var(--ink)"><input type="checkbox" id="feechk" ${o.return_fee_charged ? "checked" : ""}> Vozvrat haqi olindi (${money(o.return_fee)})</label></div></div>`;
}

function readForm() {
  const f = new FormData($("#of"));
  return {
    customer_name: String(f.get("customer_name") || "").trim(), phone: normPhone(f.get("phone")),
    region: f.get("region") || "", district: f.get("district") || "", address: String(f.get("address") || "").trim(),
    note: String(f.get("note") || "").trim(), total: num(f.get("total")), delivery_cost: num(f.get("delivery_cost")),
    tracking_number: String(f.get("tracking_number") || "").replace(/\s+/g, ""),
  };
}
function recalc() {
  const sum = cur.items.reduce((s, i) => s + (i.price || 0), 0);
  const cost = cur.items.reduce((s, i) => s + (i.cost || 0), 0);
  const tot = num($("#of [name=total]").value), dl = num($("#of [name=delivery_cost]").value);
  const profit = tot - cost - dl;
  $("#calc").innerHTML = `<dt>Mahsulotlar narxi</dt><dd>${money(sum)}</dd>${sum > tot && sum > 0 ? `<dt>Chegirma (${Math.round((1 - tot / sum) * 100)}%)</dt><dd>− ${money(sum - tot)}</dd>` : ""}<dt>Tan narx</dt><dd>${money(cost)}</dd><dt>Pochta</dt><dd>${money(dl)}</dd>
  <dt><b>Taxminiy foyda</b></dt><dd class="sum ${profit < 0 ? "neg" : "pos"}">${money(profit)}</dd>`;
}
function bindOrder() {
  const form = $("#of");
  form.region.onchange = () => {
    const d = window.REGIONS[form.region.value] || [];
    form.district.innerHTML = `<option value="">Tanlang</option>` + d.map((x) => `<option>${esc(x)}</option>`).join("");
  };
  form.total.oninput = () => {
    cur.manualTotal = true;
    const sum = cur.items.reduce((s, i) => s + (i.price || 0), 0), t = num(form.total.value);
    form.discount.value = sum > 0 && t < sum ? Math.round((1 - t / sum) * 100) || "" : ""; // faqat ko'rsatish uchun
    recalc();
  };
  form.discount.oninput = () => { cur.disc = Math.min(100, num(form.discount.value)); cur.discTouched = true; cur.manualTotal = false; syncTotal(); };
  form.delivery_cost.oninput = recalc;
  $("#additem").onclick = () => { cur.items.push({ product_id: "", name: "", price: 0, cost: 0 }); $("#lines").innerHTML = itemsHtml(); };
  $("#lines").addEventListener("change", (e) => {
    const row = e.target.closest(".ln"); if (!row) return;
    if (e.target.dataset.f === "qty") { setTimeout(() => { $("#lines").innerHTML = itemsHtml(); syncTotal(); }, 0); return; }
    if (e.target.dataset.f !== "product_id") return;
    const i0 = +row.dataset.i, p = PRODUCTS.find((x) => x.id === e.target.value), g0 = grpSize(i0);
    for (let k = i0; k < i0 + g0; k++) { const it = cur.items[k]; it.product_id = e.target.value; if (p) { it.name = p.name; it.price = p.sell_price; it.cost = p.cost_price; } }
    $("#lines").innerHTML = itemsHtml(); syncTotal();
  });
  $("#lines").addEventListener("input", (e) => {
    const row = e.target.closest(".ln"); if (!row || !e.target.dataset.f || e.target.dataset.f === "product_id") return;
    const i0 = +row.dataset.i, it = cur.items[i0], f = e.target.dataset.f;
    if (f === "qty") {
      const n = Math.max(1, Math.min(50, num(e.target.value) || 1)), g = grpSize(i0);
      if (n > g) cur.items.splice(i0 + g, 0, ...Array.from({ length: n - g }, () => ({ product_id: it.product_id, name: it.name, price: it.price, cost: it.cost })));
      else if (n < g) cur.items.splice(i0 + n, g - n);
      return syncTotal();
    }
    const g0 = grpSize(i0), val = f === "name" ? e.target.value : num(e.target.value);
    for (let k = i0; k < i0 + g0; k++) cur.items[k][f] = val;
    if (f === "price") syncTotal(); else recalc();
  });
  $("#lines").addEventListener("click", (e) => {
    const d = e.target.closest("[data-del]"); if (!d) return;
    cur.items.splice(+d.dataset.del, grpSize(+d.dataset.del)); $("#lines").innerHTML = itemsHtml(); syncTotal();
  });
  $("#track").onclick = async () => {
    const t = form.tracking_number.value.trim();
    if (t) { try { await navigator.clipboard.writeText(t); toast("Raqam nusxalandi, saytdagi maydonga qo'ying"); } catch { /* nusxalanmadi */ } }
    window.open("https://choparexpress.uz/#kuzatuv", "_blank", "noopener");
  };
  const fee = $("#feechk");
  if (fee) fee.onchange = async () => { try { await q(sb.from("orders").update({ return_fee_charged: fee.checked }).eq("id", cur.order.id)); await ev(cur.order.id, "Vozvrat haqi", fee.checked ? "olindi" : "olinmadi"); toast("Saqlandi"); } catch (e) { fail(e); fee.checked = !fee.checked; } };
  form.onsubmit = (e) => {
    e.preventDefault();
    run(async () => {
      await saveOrder(); toast("Saqlandi");
      const target = "#/order/" + cur.order.id;
      if (location.hash === target) viewOrder(cur.order.id); else location.hash = target;
    });
  };
  $$("[data-act]", form).forEach((b) => (b.onclick = () => run(() => doAction(b.dataset.act))));
}
function syncTotal() {
  const before = cur.disc || 0;
  if (!cur.discTouched) { cur.disc = autoDisc(cur.items.length); $("#of [name=discount]").value = cur.disc || ""; }
  if (!cur.manualTotal) $("#of [name=total]").value = calcTotal(cur.items.reduce((s, i) => s + (i.price || 0), 0), cur.disc) || "";
  if (!cur.discTouched && (cur.disc || 0) !== before) toast(cur.disc ? `${cur.items.length} ta mahsulot: ${cur.disc}% chegirma qo'shildi (o'zgartirsangiz bo'ladi)` : "Chegirma olib tashlandi");
  recalc();
}
let busy = false;
async function run(fn) {
  if (busy) return; busy = true;
  $$("#of button").forEach((b) => (b.disabled = true));
  try { await fn(); } catch (e) { fail(e); } finally { busy = false; $$("#of button").forEach((b) => (b.disabled = false)); }
}

async function allocUnit(item, order) {
  const p = PRODUCTS.find((x) => x.id === item.product_id); if (!p) return null;
  const st = unitStatusFor(order.status);
  const free = await q(sb.from("units").select("*").eq("product_id", p.id).in("status", STOCK_OK).is("order_id", null).order("created_at").limit(1));
  if (free[0]) { await q(sb.from("units").update({ status: st, order_id: order.id }).eq("id", free[0].id)); return free[0]; }
  const [u] = await q(sb.from("units").insert({ product_id: p.id, cost_price: item.cost || p.cost_price, status: st, order_id: order.id, auto: true, serial: "" }).select());
  return u;
}
async function releaseUnit(it) {
  if (!it.unit_id) return;
  const [u] = await q(sb.from("units").select("id,auto").eq("id", it.unit_id));
  if (!u) return;
  if (u.auto) await q(sb.from("units").delete().eq("id", u.id));
  else await q(sb.from("units").update({ status: "omborda", order_id: null }).eq("id", u.id));
}

async function saveOrder() {
  const data = readForm();
  if (!data.customer_name && !data.phone) throw new Error("Ism yoki telefonni yozing");
  let order = cur.order;
  const log = [];
  if (!order.id) {
    const [o] = await q(sb.from("orders").insert({ ...data, number: genNumber(), status: "qoralama", updated_by: USER.id }).select());
    order = o; cur.order = o;
    const sumNow = cur.items.reduce((s, i) => s + (i.price || 0), 0);
    await ev(o.id, "Yaratildi", (cur.leadId ? "AI lididan yaratildi" : "Buyurtma yaratildi") + (sumNow > data.total && data.total > 0 ? `. Chegirma: ${Math.round((1 - data.total / sumNow) * 100)}% (${money(sumNow - data.total)})` : ""));
    if (cur.leadId) {
      try { await q(sb.from("ai_leads").update({ status: "tasdiqlandi", order_id: o.id, decided_at: new Date().toISOString(), decided_by: USER.id }).eq("id", cur.leadId)); } catch (e) { console.error(e); }
      cur.leadId = null;
    }
  } else {
    for (const k of Object.keys(FIELD_NAMES)) {
      if (String(order[k] ?? "") !== String(data[k] ?? "")) log.push(`${FIELD_NAMES[k]}: ${order[k] || "—"} → ${data[k] || "—"}`);
    }
    if (log.length) { const [o] = await q(sb.from("orders").update({ ...data, updated_by: USER.id }).eq("id", order.id).select()); cur.order = order = o; }
  }
  // mahsulotlar
  const old = order.id ? await q(sb.from("order_items").select("*").eq("order_id", order.id)) : [];
  const keep = new Set(cur.items.filter((i) => i.id).map((i) => i.id));
  for (const it of old.filter((x) => !keep.has(x.id))) { await releaseUnit(it); await q(sb.from("order_items").delete().eq("id", it.id)); log.push(`Mahsulot o'chirildi: ${it.name}`); }
  for (const it of cur.items) {
    const name = it.product_id ? (PRODUCTS.find((p) => p.id === it.product_id)?.name || it.name) : (it.name || "").trim();
    if (!name) continue;
    if (it.id) {
      const prev = old.find((x) => x.id === it.id);
      if (prev && (prev.price !== it.price || prev.cost !== it.cost || prev.name !== name)) { await q(sb.from("order_items").update({ name, price: it.price, cost: it.cost }).eq("id", it.id)); log.push(`Mahsulot o'zgardi: ${name} (${money(prev.price)} → ${money(it.price)})`); }
    } else {
      let unit = null;
      if (it.product_id) unit = await allocUnit(it, order);
      const cost = unit ? unit.cost_price : it.cost;
      await q(sb.from("order_items").insert({ order_id: order.id, unit_id: unit?.id || null, product_id: it.product_id || null, name, price: it.price, cost }));
      log.push(`Mahsulot qo'shildi: ${name}${unit ? " (" + unit.serial + ")" : ""}`);
    }
  }
  if (log.length && data) await ev(order.id, "Tahrirlandi", log.join("; "));
  return order;
}

async function setStatus(to, extra = {}, note = "") {
  const o = cur.order, from = o.status;
  await q(sb.from("orders").update({ status: to, updated_by: USER.id, ...extra }).eq("id", o.id));
  const map = { tasdiqlangan: "buyurtmada", jonatildi: "yolda", yetkazildi: "sotildi", qaytmoqda: "qaytmoqda" };
  if (map[to]) await q(sb.from("units").update({ status: map[to] }).eq("order_id", o.id));
  if (to === "qaytdi") await q(sb.from("units").update({ status: "qaytdi", order_id: null }).eq("order_id", o.id));
  if (to === "bekor") {
    const us = await q(sb.from("units").select("id,auto").eq("order_id", o.id));
    for (const u of us) { if (u.auto) await q(sb.from("units").delete().eq("id", u.id)); else await q(sb.from("units").update({ status: "omborda", order_id: null }).eq("id", u.id)); }
  }
  await ev(o.id, "Holat", `${ST[from]} → ${ST[to]}${note ? ". " + note : ""}`);
}

async function doAction(act) {
  const now = new Date().toISOString();
  if (act === "label" || act === "itemlabels") { await saveOrder(); return act === "label" ? printOrderLabel() : printItemLabels(); }
  if (act === "delete") {
    if (!confirm("Qoralamani o'chirasizmi?")) return;
    for (const it of cur.items) await releaseUnit(it);
    try { await q(sb.from("ai_leads").update({ status: "yangi", order_id: null, decided_at: null, decided_by: null }).eq("order_id", cur.order.id)); } catch (e) { /* lid jadvali yo'q bo'lishi mumkin */ }
    await q(sb.from("orders").delete().eq("id", cur.order.id));
    toast("O'chirildi"); location.hash = "#/orders"; return;
  }
  await saveOrder();
  if (act === "confirm") await setStatus("tasdiqlangan", { confirmed_at: now });
  else if (act === "ship") await setStatus("jonatildi", { shipped_at: now });
  else if (act === "deliver") await setStatus("yetkazildi", { delivered_at: now });
  else if (act === "cancel") {
    const lead = await leadOfOrder(cur.order.id);
    let reason = "";
    if (lead) { reason = await askReason("AI buyurtmani bekor qilish", "Bekor qilish sababi"); if (!reason) return; }
    else if (!confirm("Buyurtmani bekor qilasizmi? (jo'natilmagan)")) return;
    await setStatus("bekor", { cancelled_at: now }, reason ? "Sabab: " + reason : "");
    if (lead) await q(sb.from("ai_leads").update({ status: "bekor", cancel_reason: reason, decided_at: now, decided_by: USER.id }).eq("id", lead.id));
  }
  else if (act === "return") { if (!confirm("Mijoz atmen qildimi? Vozvrat boshlanadi")) return; await setStatus("qaytmoqda", { cancelled_at: now, return_fee: SETTINGS.return_fee || 0, return_fee_charged: false }); }
  else if (act === "customer") await setStatus("jonatildi", { cancelled_at: null, return_fee: 0, return_fee_charged: false }, "Mijoz qaytayotgan mahsulotni olishini aytdi");
  else if (act === "received") await setStatus("qaytdi", { returned_at: now }, "Mahsulot sizga qaytib keldi, omborga qo'shildi");
  toast("Bajarildi");
  const id = cur.order.id;
  if (location.hash === "#/order/" + id) viewOrder(id); else location.hash = "#/order/" + id;
}

/* ---------- 3. Chek chiqarish (58mm) — "Bilet" uslubi ---------- */
function dmCanvas(text, cls) { return `<div class="${cls || "code"}"><canvas data-dm="${esc(text)}"></canvas></div>`; }
function printLabels(htmlList, heightMm) {
  const area = $("#printArea");
  area.innerHTML = htmlList.map((h) => `<div class="tk">${h}</div>`).join("");
  $$("canvas[data-dm]", area).forEach((c) => {
    try { window.bwipjs.toCanvas(c, { bcid: "datamatrix", text: c.dataset.dm, scale: 4, paddingwidth: 0, paddingheight: 0 }); } catch (e) { console.error(e); }
  });
  // O'lchash uchun chekni ekrandan tashqarida vaqtincha ko'rsatamiz (aks holda o'lcham 0 chiqadi)
  area.style.cssText = "display:block;position:absolute;left:-9999px;top:0;visibility:hidden";
  fitText(area);
  let hmm = 0;
  $$(".tk", area).forEach((t) => { t.style.height = "auto"; hmm = Math.max(hmm, t.getBoundingClientRect().height / 3.7795); });
  hmm = Math.max(Math.ceil(hmm + 1.5), 30);
  $$(".tk", area).forEach((t) => { t.style.height = hmm + "mm"; });
  area.style.cssText = "";
  let st = $("#pageStyle"); if (!st) { st = document.createElement("style"); st.id = "pageStyle"; document.head.appendChild(st); }
  st.textContent = `@media print{@page{size:58mm ${hmm}mm;margin:0}}`;
  document.body.classList.add("printing");
  const off = () => { document.body.classList.remove("printing"); window.removeEventListener("afterprint", off); };
  window.addEventListener("afterprint", off);
  setTimeout(() => window.print(), 200);
}
const moneyNum = (n) => (Math.round(Number(n) || 0)).toLocaleString("en-US").replace(/,/g, " ");
function fitText(root) {
  $$(".fit", root).forEach((el) => {
    let fs = parseFloat(getComputedStyle(el).fontSize), n = 0;
    while (el.scrollWidth > el.clientWidth && fs > 3 && n++ < 120) { fs *= 0.96; el.style.fontSize = fs + "px"; }
  });
}
function ticketHead(s, tag, big) {
  return `<div class="top"><b class="fit">${esc(s.site_name || "MasterHub")}</b><span>${esc(tag)}</span></div><div class="no fit">${esc(big)}</div>`;
}
function printOrderLabel() {
  const o = cur.order, s = SETTINGS;
  const m = new Map();
  cur.items.forEach((i) => {
    const k = i.name + "|" + (i.price || 0);
    const e = m.get(k) || { name: i.name, price: i.price || 0, qty: 0 };
    e.qty++; m.set(k, e);
  });
  const rows = [...m.values()];
  const lines = rows.map((r) => `<div class="ln fit"><span>${r.qty}× ${esc(r.name)}</span><span class="p">${moneyNum(r.price * r.qty)}</span></div>`).join("") || `<div class="ln"><span>—</span></div>`;
  const sumAll = cur.items.reduce((s, i) => s + (i.price || 0), 0), discAmt = sumAll - (o.total || 0);
  const discLine = discAmt > 0 && sumAll > 0 ? `<div class="ln fit"><span>Chegirma ${Math.round((discAmt / sumAll) * 100)}%</span><span class="p">−${moneyNum(discAmt)}</span></div>` : "";
  const date = fmtDT(o.created_at).slice(0, 10);
  const html = `${ticketHead(s, date, o.number)}
    <div class="body">
      <div class="k">KIMGA</div>
      <div class="who fit">${esc(o.customer_name)}</div>
      <div class="tel fit">${esc(fmtPhone(o.phone))}</div>
      <div class="cut"></div>
      <div class="k">QAYERGA</div>
      ${o.region ? `<div class="w1 fit">${esc(o.region)}</div>` : ""}
      ${o.district ? `<div class="w2 fit">${esc(o.district)}</div>` : ""}
      ${o.address ? `<div class="w3 fit">${esc(o.address)}</div>` : ""}
      <div class="cut"></div>
      <div class="k">BUYURTMA (${cur.items.length} ta)</div>
      ${lines}${discLine}
      <div class="pay"><span>MIJOZDAN OLINADI</span><b class="fit">${moneyNum(o.total)} so'm</b></div>
      <div class="foot"><div class="info"><div class="fit">Sotuvchi: <b>${esc(s.seller_name)}</b></div><div class="fit">${esc(s.seller_phone)}</div></div>${dmCanvas(o.number + " " + (o.phone || ""))}</div>
    </div>`;
  printLabels([html], Math.max(s.label_height || 0, Math.ceil(96 + rows.length * 6)));
}
function unitTicket(s, tag, name, serial, infoHtml) {
  return `${ticketHead(s, tag, serial)}<div class="body"><div class="k">MAHSULOT</div><div class="big fit">${esc(name)}</div>
    ${infoHtml ? `<div class="cut"></div><div class="foot"><div class="info">${infoHtml}</div>${dmCanvas(serial)}</div>` : `${dmCanvas(serial, "center")}`}</div>`;
}
function printItemLabels() {
  const o = cur.order, s = SETTINGS;
  const list = cur.items.filter((i) => i.serial);
  if (!list.length) return toast("Raqamli mahsulot yo'q. Avval mahsulotni ombordagi ro'yxatdan tanlang", true);
  printLabels(list.map((i) => unitTicket(s, "DONA", i.name, i.serial, `<div class="fit"><b>${esc(o.number)}</b></div><div class="fit">${esc(o.customer_name)}</div>`)), 62);
}

/* ---------- AI lid va buyurtma o'rtasidagi bog'lanish ---------- */
async function leadOfOrder(orderId) {
  try { const r = await q(sb.from("ai_leads").select("id").eq("order_id", orderId).limit(1)); return r[0] || null; } catch (e) { return null; }
}
// Lid bekor qilinsa, unga bog'langan buyurtma ham (jo'natilmagan bo'lsa) bekor bo'ladi va donalar omborga qaytadi
async function cancelOrderForLead(orderId, reason) {
  const [o] = await q(sb.from("orders").select("id,status").eq("id", orderId));
  if (!o || o.status === "bekor" || o.status === "qaytdi") return;
  if (!["qoralama", "tasdiqlangan"].includes(o.status)) throw new Error("Buyurtma allaqachon jo'natilgan (" + ST[o.status] + "). Uni buyurtma sahifasidan boshqaring");
  await q(sb.from("orders").update({ status: "bekor", cancelled_at: new Date().toISOString(), updated_by: USER.id }).eq("id", orderId));
  const us = await q(sb.from("units").select("id,auto").eq("order_id", orderId));
  for (const u of us) { if (u.auto) await q(sb.from("units").delete().eq("id", u.id)); else await q(sb.from("units").update({ status: "omborda", order_id: null }).eq("id", u.id)); }
  await ev(orderId, "Holat", `${ST[o.status]} → Bekor. AI lid bekor qilindi: ${reason}`);
}
function askReason(title, label) {
  return new Promise((resolve) => {
    let done = false;
    modal(title, `<div><label>${esc(label)} (majburiy)</label><textarea name="reason" required></textarea></div>`, async (f) => {
      const r = String(f.get("reason") || "").trim(); if (!r) throw new Error("Sababini yozing");
      done = true; resolve(r);
    }, "Bekor qilish");
    const m = [...document.querySelectorAll(".modal")].pop();
    const obs = new MutationObserver(() => { if (!m.isConnected) { obs.disconnect(); if (!done) resolve(null); } });
    obs.observe(document.body, { childList: true });
  });
}

/* ---------- AI buyurtmalar (lidlar) ---------- */
let aiTab = "yangi";
const AI_ST = { yangi: "Yangi", tasdiqlandi: "Tasdiqlangan", bekor: "Bekor qilingan" };
const SRC = { instagram: "Instagram", facebook: "Facebook", telegram: "Telegram", qolda: "Qo'lda" };
function findProduct(txt) {
  const t = String(txt || "").toLowerCase().trim(); if (!t) return null;
  return PRODUCTS.find((p) => t === p.code.toLowerCase() || t === p.name.toLowerCase())
    || PRODUCTS.find((p) => t.length >= 3 && (t.includes(p.name.toLowerCase()) || p.name.toLowerCase().includes(t))) || null;
}
async function viewAI() {
  shell("ai", `<div class="empty">Yuklanmoqda…</div>`);
  let leads;
  try { leads = await q(sb.from("ai_leads").select("*").order("created_at", { ascending: false }).limit(500)); }
  catch (e) {
    $("#main").innerHTML = `<div class="phead"><div><h1>AI buyurtmalar</h1></div></div><div class="card stack"><h2>Jadval hali yaratilmagan</h2>
      <div class="small">Bu bo'lim ishlashi uchun Supabase da bir marta <b>3-ai.sql</b> faylini ishga tushiring: Supabase → SQL Editor → faylning ichidagini qo'yib RUN bosing. Keyin sahifani yangilang.</div>
      <div class="small muted">Xato: ${esc(e.message || e)}</div></div>`;
    return;
  }
  try { await loadProducts(); } catch (e) { /* mahsulotlar yuklanmasa ham sahifa ishlayveradi */ }
  let counts = [];
  try { counts = await q(sb.from("unit_counts").select("*")); } catch (e) { counts = []; }
  // Hali hech kimga va'da qilinmagan (erkin) donalar soni. Bu raqamni faqat siz ko'rasiz.
  const freeOf = (pid) => counts.filter((c) => c.product_id === pid && STOCK_OK.includes(c.status)).reduce((s, c) => s + c.n, 0);
  // AI xato yozgan bo'lishi mumkin: shubhali joylarni oldindan ko'rsatamiz
  const issues = (l) => {
    const r = [];
    if (!/^\+998\d{9}$/.test(l.phone || "")) r.push("telefon raqami to'liq emas");
    if (!l.region) r.push("viloyat yo'q"); else if (!l.district) r.push("tuman yo'q");
    if (!l.address) r.push("mahalla/uy yo'q");
    const t = String(l.product_text || "").toLowerCase().trim();
    if (!t) r.push("mahsulot yozilmagan");
    else if (!PRODUCTS.some((p) => t === p.name.toLowerCase() || t === p.code.toLowerCase())) r.push("mahsulot nomi ombordagi bilan mos emas");
    return r;
  };
  const stockChip = (l) => {
    const p = findProduct(l.product_text); if (!p) return "";
    const f = freeOf(p.id), need = l.qty || 1;
    return f >= need ? `<span class="chip st-omborda">Omborda bor</span>` : `<span class="chip st-late">Omborda yetmaydi: kerak ${need}, bor ${f}</span>`;
  };
  const names = { yangi: "Yangi", tasdiqlandi: "Tasdiqlangan", bekor: "Bekor qilingan", hammasi: "Hammasi" };
  const cnt = (k) => (k === "hammasi" ? leads.length : leads.filter((l) => l.status === k).length);
  const draw = () => {
    const list = leads.filter((l) => aiTab === "hammasi" || l.status === aiTab);
    $("#main").innerHTML = `<div class="phead"><div><h1>AI buyurtmalar</h1><p>AI Instagram va Facebook lichkasida mijoz bilan gaplashib, yetarli ma'lumot yig'gach shu yerga yuboradi. Siz mijoz bilan gaplashib tasdiqlaysiz yoki sabab yozib bekor qilasiz.</p></div>
      <div class="acts"><button class="btn primary" id="addlead">+ Qo'lda lid qo'shish</button></div></div>
      <div class="tabs">${Object.keys(names).map((k) => `<button class="tab ${k === aiTab ? "on" : ""}" data-t="${k}">${names[k]}<i>${cnt(k)}</i></button>`).join("")}</div>
      ${list.length ? list.map((l) => `<div class="card lead">
        <div class="row"><span class="chip src src-${esc(l.source)}">${SRC[l.source] || esc(l.source)}</span><b>${esc(l.customer_name || "Ismsiz")} · ${esc(fmtPhone(l.phone) || "telefon yo'q")}</b><span class="chip st-${l.status}">${AI_ST[l.status]}</span>${l.status === "yangi" ? stockChip(l) : ""}<span class="muted small right">${fmtDT(l.created_at)}</span></div>
        <div class="small" style="margin-top:6px">${esc([l.region, l.district, l.address].filter(Boolean).join(", ") || "Manzil aniqlanmagan")}</div>
        <div class="row small" style="margin-top:4px"><span>${esc(l.product_text || "Mahsulot aniqlanmagan")}${l.qty > 1 ? " × " + l.qty : ""}</span><b class="right">${l.price ? money(l.price) : ""}</b></div>
        ${l.summary ? `<div class="quote">${esc(l.summary)}</div>` : ""}
        ${l.status === "yangi" && issues(l).length ? `<div class="small" style="margin-top:6px;color:#d97706;font-weight:600">⚠ Tekshiring: ${esc(issues(l).join(", "))}</div>` : ""}
        ${l.status === "bekor" ? `<div class="small neg">Bekor sababi: ${esc(l.cancel_reason)}</div>` : ""}
        <div class="row end" style="justify-content:flex-start;margin-top:8px">
          ${l.status === "yangi" ? `<button class="btn primary sm" data-ok="${l.id}">Tasdiqlash (buyurtma yaratish)</button><button class="btn sm" data-ledit="${l.id}">✏️ Tahrirlash</button><button class="btn danger sm" data-no="${l.id}">Bekor qilish</button>` : ""}
          ${l.status === "tasdiqlandi" ? `<button class="btn danger sm" data-no="${l.id}">Bekor qilish</button>` : ""}
          ${l.status === "bekor" ? `<button class="btn sm" data-restore="${l.id}">↩ Qayta tiklash (yangi)</button>` : ""}
          ${l.order_id ? `<a class="btn sm" href="#/order/${l.order_id}">Buyurtmani ochish</a>` : ""}</div></div>`).join("") : `<div class="empty">Bu bo'limda lid yo'q</div>`}`;
    $$(".tab").forEach((b) => (b.onclick = () => { aiTab = b.dataset.t; draw(); }));
    $("#addlead").onclick = () => leadForm(viewAI);
    $$("[data-ledit]").forEach((b) => (b.onclick = () => leadForm(viewAI, leads.find((x) => x.id === b.dataset.ledit))));
    $$("[data-ok]").forEach((b) => (b.onclick = () => {
      const l = leads.find((x) => x.id === b.dataset.ok);
      PREFILL = { leadId: l.id, product_text: l.product_text, qty: l.qty, price: l.price,
        order: { customer_name: l.customer_name, phone: l.phone, region: l.region, district: l.district, address: l.address, note: ("AI lid (" + (SRC[l.source] || l.source) + "). " + (l.summary || "")).trim() } };
      location.hash = "#/order/new";
    }));
    $$("[data-no]").forEach((b) => (b.onclick = () => {
      const l = leads.find((x) => x.id === b.dataset.no);
      modal("Lidni bekor qilish", `<div class="small muted" style="margin-bottom:8px">${esc(l.customer_name || "Ismsiz")} · ${esc(fmtPhone(l.phone))}</div>
        ${l.order_id ? `<div class="small" style="color:#d97706;margin-bottom:8px">Bu lidga buyurtma yaratilgan. Jo'natilmagan bo'lsa, buyurtma ham bekor bo'ladi va mahsulot omborga qaytadi.</div>` : ""}
        <div><label>Bekor qilish sababi (majburiy)</label><textarea name="reason" required placeholder="Masalan: mijoz fikridan qaytdi, telefon ko'tarmadi, manzil noto'g'ri…"></textarea></div>`,
      async (f) => {
        const reason = String(f.get("reason") || "").trim();
        if (!reason) throw new Error("Bekor qilish sababini yozing");
        if (l.order_id) await cancelOrderForLead(l.order_id, reason);
        await q(sb.from("ai_leads").update({ status: "bekor", cancel_reason: reason, decided_at: new Date().toISOString(), decided_by: USER.id }).eq("id", l.id));
        toast("Bekor qilindi"); viewAI();
      }, "Bekor qilish");
    }));
    $$("[data-restore]").forEach((b) => (b.onclick = async () => {
      try {
        await q(sb.from("ai_leads").update({ status: "yangi", cancel_reason: "", order_id: null, decided_at: null, decided_by: null }).eq("id", b.dataset.restore));
        toast("Lid qayta tiklandi: Yangi bo'limida"); aiTab = "yangi"; viewAI();
      } catch (e) { fail(e); }
    }));
  };
  draw();
}
function leadForm(done, l) {
  const v = l || {};
  const dists = (r) => window.REGIONS[r] || [];
  const distOpts = (r, cur) => `<option value="">Tanlang</option>` + [...new Set([...dists(r), ...(cur ? [cur] : [])])].map((x) => `<option ${x === cur ? "selected" : ""}>${esc(x)}</option>`).join("");
  modal(l ? "Lidni tahrirlash" : "Qo'lda lid qo'shish", `<div class="stack">
    <div class="grid2"><div><label>Ism</label><input name="customer_name" value="${esc(v.customer_name)}"></div><div><label>Telefon</label><input name="phone" inputmode="tel" placeholder="90 123 45 67" value="${esc(v.phone)}"></div></div>
    <div class="grid2"><div><label>Viloyat</label><select name="region"><option value="">Tanlang</option>${Object.keys(window.REGIONS).map((r) => `<option ${r === v.region ? "selected" : ""}>${esc(r)}</option>`).join("")}</select></div><div><label>Tuman / shahar</label><select name="district">${distOpts(v.region, v.district)}</select></div></div>
    <div><label>Mahalla va uy</label><input name="address" value="${esc(v.address)}"></div>
    <div class="grid2"><div><label>Mahsulot (ro'yxatdan tanlang)</label><input name="product_text" list="plist" value="${esc(v.product_text)}"><datalist id="plist">${PRODUCTS.map((p) => `<option value="${esc(p.name)}">`).join("")}</datalist></div><div><label>Soni</label><input name="qty" inputmode="numeric" value="${v.qty || 1}"></div></div>
    <div class="grid2"><div><label>Umumiy narx (2 va undan ko'p donaga 5% chegirma)</label><input name="price" inputmode="numeric" value="${v.price || ""}"></div><div><label>Qayerdan</label><select name="source">${Object.entries(SRC).map(([k, t]) => `<option value="${k}" ${k === (v.source || "qolda") ? "selected" : ""}>${t}</option>`).join("")}</select></div></div>
    <div><label>Izoh / suhbat mazmuni</label><textarea name="summary">${esc(v.summary)}</textarea></div></div>`,
  async (f) => {
    const row = { source: f.get("source"), customer_name: String(f.get("customer_name") || "").trim(), phone: normPhone(f.get("phone")), region: f.get("region") || "", district: String(f.get("district") || "").trim(), address: String(f.get("address") || "").trim(), product_text: String(f.get("product_text") || "").trim(), qty: Math.max(1, num(f.get("qty")) || 1), price: num(f.get("price")), summary: String(f.get("summary") || "").trim() };
    if (l) await q(sb.from("ai_leads").update(row).eq("id", l.id)); else await q(sb.from("ai_leads").insert(row));
    toast(l ? "Lid yangilandi" : "Lid qo'shildi"); done();
  });
  const m = [...document.querySelectorAll(".modal")].pop(), rs = $("[name=region]", m), ds = $("[name=district]", m);
  const pr = $("[name=product_text]", m), pc = $("[name=price]", m), qt = $("[name=qty]", m);
  rs.onchange = () => { ds.innerHTML = distOpts(rs.value, ""); };
  // mahsulot tanlansa va narx bo'sh bo'lsa, narxni o'zi hisoblaydi (2 va undan ko'p dona: 5% chegirma bilan)
  const autoPrice = () => {
    const p = PRODUCTS.find((x) => x.name.toLowerCase() === pr.value.trim().toLowerCase());
    if (p && (!pc.value || pc.dataset.auto)) { const n = Math.max(1, num(qt.value) || 1); pc.value = calcTotal(p.sell_price * n, autoDisc(n)); pc.dataset.auto = "1"; }
  };
  pr.onchange = autoPrice; qt.oninput = autoPrice; pc.oninput = () => { delete pc.dataset.auto; };
}
function viewSoon(k) {
  const v = SOON[k] || ["•", "Bo'lim", ""];
  shell("soon:" + k, `<div class="phead"><div><h1>${v[1]}</h1></div></div>
    <div class="card soonbox"><div class="big">${v[0]}</div><h2>Tez orada qo'shiladi</h2><p class="muted">${v[2]}</p>
    ${k === "agent" ? `<a class="btn primary" href="#/ai">AI buyurtmalar bo'limiga o'tish</a>` : `<p class="muted small">Bu bo'lim keyinroq birin-ketin qo'shiladi.</p>`}</div>`);
}

/* ---------- 4. Ombor ---------- */
async function viewStock() {
  shell("stock", `<div class="empty">Yuklanmoqda…</div>`);
  await loadProducts();
  const counts = await q(sb.from("unit_counts").select("*"));
  const by = (pid, sts) => counts.filter((c) => c.product_id === pid && sts.includes(c.status)).reduce((s, c) => s + c.n, 0);
  // Qoralama/tasdiqlangan buyurtmadagi donalar ("buyurtmada") jo'natilguncha omborda hisoblanadi.
  // Omborda turmagan, buyurtma paytida o'zi ochilgan donalar (auto) esa hisobga olinmaydi.
  const autoRows = await q(sb.from("units").select("product_id").eq("auto", true).eq("status", "buyurtmada"));
  const autoN = (pid) => autoRows.filter((r) => r.product_id === pid).length;
  const reserved = (pid) => Math.max(0, by(pid, ["buyurtmada"]) - autoN(pid));
  const inStock = (pid) => by(pid, STOCK_OK) + reserved(pid);
  // Buyurtmalar uchun kerak = hali jo'natilmagan barcha buyurtmalardagi donalar. Yetmagani = kerak - bor.
  // Yangi (hali tasdiqlanmagan) AI lidlar ham mahsulotga talab bo'ladi, lekin ombordan hech narsa kamaytirmaydi.
  let leadRows = [];
  try { leadRows = await q(sb.from("ai_leads").select("product_text,qty").eq("status", "yangi")); } catch (e) { leadRows = []; }
  const leadOf = (txt) => {
    const t = String(txt || "").toLowerCase().trim(); if (!t) return null;
    return PRODUCTS.find((p) => t === p.code.toLowerCase() || t === p.name.toLowerCase())
      || PRODUCTS.find((p) => t.length >= 3 && (t.includes(p.name.toLowerCase()) || p.name.toLowerCase().includes(t))) || null;
  };
  const leadN = (pid) => leadRows.filter((l) => leadOf(l.product_text)?.id === pid).reduce((a, l) => a + (Number(l.qty) || 1), 0);
  const need = (pid) => by(pid, ["buyurtmada"]) + leadN(pid);
  const miss = (pid) => Math.max(0, need(pid) - inStock(pid));
  const sorted = [...PRODUCTS].sort((a, b) => miss(b.id) - miss(a.id));
  const lack = sorted.filter((p) => miss(p.id) > 0);
  const lackText = lack.map((p) => `${p.name} — ${miss(p.id)} ta`).join("\n");
  $("#main").innerHTML = `<div class="row" style="margin-bottom:10px"><button class="btn primary" id="np">+ Yangi mahsulot</button></div>
  ${lack.length ? `<div class="card" style="border:2px solid #d97706"><b>🛒 Olib kelish ro'yxati</b>
    <div class="small muted" style="margin:2px 0 8px">Buyurtmalar uchun omborda yetmayotgan mahsulotlar:</div>
    ${lack.map((p) => `<div class="row"><span class="grow">${esc(p.name)}</span><b style="color:#d97706">yana ${miss(p.id)} ta</b></div>`).join("")}
    <div class="row" style="margin-top:8px"><button class="btn sm" id="copylack">Ro'yxatni nusxalash</button></div></div>` : ""}
  ${PRODUCTS.length ? sorted.map((p) => `<div class="card" data-p="${p.id}">
    <div class="row"><b class="grow">${esc(p.name)} <span class="muted small">(${esc(p.code)})</span></b><span class="chip st-omborda">Omborda: ${inStock(p.id)}</span></div>
    ${need(p.id) ? `<div class="row small" style="margin-top:6px"><span>Buyurtma va lidlar uchun kerak: <b>${need(p.id)}</b>${leadN(p.id) ? ` <span class="muted">(shundan yangi lidlarda: ${leadN(p.id)})</span>` : ""}</span><span class="grow"></span>${miss(p.id) ? `<b style="color:#d97706">⚠ Yetmaydi: yana ${miss(p.id)} ta kerak</b>` : `<b class="pos">✓ Hammasi yetadi</b>`}</div>` : ""}
    <div class="small muted">Sotish: ${money(p.sell_price)} · Tan narx: ${money(p.cost_price)} · Jo'natilmagan buyurtmada: ${reserved(p.id)} · Yo'lda: ${by(p.id, ["yolda"])} · Sotilgan: ${by(p.id, ["sotildi"])} · Qaytmoqda: ${by(p.id, ["qaytmoqda"])}</div>
    <div class="row" style="margin-top:8px"><button class="btn sm" data-add="${p.id}">+ Dona qo'shish</button><button class="btn sm" data-edit="${p.id}">Tahrirlash</button><button class="btn sm" data-list="${p.id}">Donalar</button><button class="btn sm" data-lbl="${p.id}">Ombordagilar cheki</button></div>
    <div class="ul" id="ul-${p.id}"></div></div>`).join("") : `<div class="empty">Hali mahsulot yo'q. "+ Yangi mahsulot" ni bosing</div>`}`;
  $("#np").onclick = () => productForm();
  const cl = $("#copylack"); if (cl) cl.onclick = async () => { try { await navigator.clipboard.writeText(lackText); toast("Ro'yxat nusxalandi"); } catch { toast("Nusxalab bo'lmadi", true); } };
  $$("[data-edit]").forEach((b) => (b.onclick = () => productForm(PRODUCTS.find((p) => p.id === b.dataset.edit))));
  $$("[data-add]").forEach((b) => (b.onclick = () => addUnits(PRODUCTS.find((p) => p.id === b.dataset.add))));
  $$("[data-list]").forEach((b) => (b.onclick = () => listUnits(b.dataset.list)));
  $$("[data-lbl]").forEach((b) => (b.onclick = () => stockLabels(b.dataset.lbl)));
}
function productForm(p) {
  modal(p ? "Mahsulotni tahrirlash" : "Yangi mahsulot",
    `<div class="stack"><div><label>Nomi</label><input name="name" required value="${esc(p?.name)}"></div>
     <div><label>Qisqa kod (raqam shundan boshlanadi, masalan SOAT)</label><input name="code" required maxlength="10" value="${esc(p?.code)}" ${p ? "readonly" : ""}></div>
     <div class="grid2"><div><label>Sotish narxi</label><input name="sell" inputmode="numeric" value="${p?.sell_price ?? ""}"></div>
     <div><label>Tan narx (olib kelgan narx)</label><input name="cost" inputmode="numeric" value="${p?.cost_price ?? ""}"></div></div>
     ${p ? `<div class="small muted">Tan narxni o'zgartirsangiz, eski donalar o'z narxida qoladi. Yangi donalar yangi narxda bo'ladi.</div>` : ""}</div>`,
    async (f) => {
      const row = { name: String(f.get("name")).trim(), sell_price: num(f.get("sell")), cost_price: num(f.get("cost")) };
      if (p) await q(sb.from("products").update(row).eq("id", p.id));
      else await q(sb.from("products").insert({ ...row, code: String(f.get("code")).trim().toUpperCase().replace(/[^A-Z0-9]/g, "") || "P" }));
      toast("Saqlandi"); viewStock();
    });
}
// Yangi dona kelganda, omborda yo'qligi uchun kutib turgan buyurtmalarga (auto dona) haqiqiy donani biriktiradi.
async function fillWaiting(pid) {
  const waiting = await q(sb.from("units").select("id,order_id").eq("product_id", pid).eq("auto", true).eq("status", "buyurtmada").order("created_at"));
  if (!waiting.length) return 0;
  const free = await q(sb.from("units").select("id,serial").eq("product_id", pid).eq("auto", false).in("status", STOCK_OK).is("order_id", null).order("created_at").limit(waiting.length));
  let n = 0;
  for (let i = 0; i < free.length; i++) {
    const a = waiting[i], r = free[i];
    await q(sb.from("units").update({ status: "buyurtmada", order_id: a.order_id }).eq("id", r.id));
    await q(sb.from("order_items").update({ unit_id: r.id }).eq("unit_id", a.id));
    await q(sb.from("units").delete().eq("id", a.id));
    if (a.order_id) await ev(a.order_id, "Ombor", `Dona keldi va biriktirildi: ${r.serial}`);
    n++;
  }
  return n;
}
function addUnits(p) {
  modal(`${p.name}: dona qo'shish`,
    `<div class="stack"><div><label>Nechta dona keldi</label><input name="n" inputmode="numeric" required value="1"></div>
     <div><label>Har birining tan narxi</label><input name="cost" inputmode="numeric" value="${p.cost_price || ""}"></div></div>`,
    async (f) => {
      const n = Math.min(num(f.get("n")), 500); if (n < 1) throw new Error("Sonni yozing");
      const rows = Array.from({ length: n }, () => ({ product_id: p.id, cost_price: num(f.get("cost")), status: "omborda", serial: "" }));
      const made = await q(sb.from("units").insert(rows).select());
      const filled = await fillWaiting(p.id);
      toast(`${n} ta dona qo'shildi: ${made[0].serial} …${filled ? ` · ${filled} tasi kutayotgan buyurtmalarga biriktirildi` : ""}`);
      viewStock();
    });
}
async function listUnits(pid) {
  const box = $("#ul-" + pid);
  if (box.innerHTML) { box.innerHTML = ""; return; }
  const us = await q(sb.from("units").select("id,serial,status,cost_price").eq("product_id", pid).order("created_at", { ascending: false }).limit(100));
  box.innerHTML = us.length ? `<div class="tbwrap" style="margin-top:8px"><table class="tb"><tr><th>Raqam</th><th>Holat</th><th>Tan narx</th></tr>${us.map((u) => `<tr><td><a href="#/unit/${u.id}">${esc(u.serial)}</a></td><td><span class="chip st-${u.status}">${UST[u.status]}</span></td><td>${money(u.cost_price)}</td></tr>`).join("")}</table></div>` : `<div class="muted small" style="margin-top:8px">Dona yo'q</div>`;
}
async function stockLabels(pid) {
  const p = PRODUCTS.find((x) => x.id === pid);
  const us = await q(sb.from("units").select("serial").eq("product_id", pid).in("status", STOCK_OK).order("serial").limit(200));
  if (!us.length) return toast("Omborda dona yo'q", true);
  printLabels(us.map((u) => unitTicket(SETTINGS, "OMBOR", p.name, u.serial, "")), 62);
}

/* ---------- 5. Dona sahifasi ---------- */
async function viewUnit(id) {
  shell("stock", `<div class="empty">Yuklanmoqda…</div>`);
  const [u] = await q(sb.from("units").select("*").eq("id", id));
  if (!u) { $("#main").innerHTML = `<div class="empty">Topilmadi</div>`; return; }
  const p = PRODUCTS.find((x) => x.id === u.product_id);
  const hist = await q(sb.from("order_items").select("*, orders(*)").eq("unit_id", id).order("created_at", { ascending: false }));
  $("#main").innerHTML = `<a class="back" href="#/stock">← Ombor</a>
  <div class="card"><div class="row"><h1>${esc(u.serial)}</h1><span class="chip st-${u.status}">${UST[u.status]}</span></div>
  <dl class="kv" style="margin-top:10px"><dt>Mahsulot</dt><dd>${esc(p?.name || "—")}</dd><dt>Tan narx</dt><dd>${money(u.cost_price)}</dd><dt>Omborga kirgan</dt><dd>${fmtDT(u.created_at)}</dd><dt>Oxirgi o'zgarish</dt><dd>${fmtDT(u.updated_at)}</dd></dl>
  <div class="row end" style="justify-content:flex-start"><button class="btn sm" id="ulbl">Chek chiqarish</button></div></div>
  <div class="card"><h2>Tarixi (qaysi buyurtmalarda bo'lgan)</h2>${hist.length ? `<ul class="timeline">${hist.map((h) => `<li><a href="#/order/${h.order_id}"><b>${esc(h.orders?.number || "")}</b></a> · ${esc(h.orders?.customer_name || "")} · <span class="chip st-${h.orders?.status}">${ST[h.orders?.status] || ""}</span>
    <div class="small">Sotish ${money(h.price)}, tan narx ${money(h.cost)}${h.orders?.status === "yetkazildi" ? `, foyda <b class="pos">${money(h.price - h.cost)}</b>` : ""}</div><div class="when">${fmtDT(h.created_at)}</div></li>`).join("")}</ul>` : `<div class="muted small">Hali hech qaysi buyurtmada bo'lmagan</div>`}</div>`;
  $("#ulbl").onclick = () => printLabels([unitTicket(SETTINGS, "OMBOR", p?.name || "", u.serial, "")], 62);
}

/* ---------- 6. Qidiruv ---------- */
async function viewFind(term) {
  shell("orders", `<div class="empty">Qidirilmoqda…</div>`);
  $("#sq").value = term;
  const t = term.replace(/[,()%*]/g, " ").trim();
  const digits = t.replace(/\D/g, "");
  const units = await q(sb.from("units").select("id,serial,status").ilike("serial", `%${t}%`).limit(20));
  const ors = [`number.ilike.%${t}%`, `customer_name.ilike.%${t}%`, `tracking_number.ilike.%${t}%`];
  if (digits.length >= 3) ors.push(`phone.ilike.%${digits}%`);
  const orders = await q(sb.from("orders").select("*").or(ors.join(",")).order("created_at", { ascending: false }).limit(30));
  if (units.length === 1 && !orders.length) { location.hash = "#/unit/" + units[0].id; return; }
  $("#main").innerHTML = `<h1 style="margin-bottom:10px">Qidiruv: ${esc(term)}</h1>
  ${units.length ? `<h2>Mahsulot raqamlari</h2>${units.map((u) => `<a class="item" href="#/unit/${u.id}"><div class="t"><b>${esc(u.serial)}</b><span class="chip st-${u.status}">${UST[u.status]}</span></div></a>`).join("")}` : ""}
  ${orders.length ? `<h2 style="margin-top:12px">Buyurtmalar</h2>${orders.map((o) => `<a class="item" href="#/order/${o.id}"><div class="t"><b>${esc(o.customer_name)} · ${esc(fmtPhone(o.phone))}</b><span class="chip st-${o.status}">${ST[o.status]}</span></div><div class="small muted">${esc(o.number)} · ${money(o.total)}</div></a>`).join("")}` : ""}
  ${!units.length && !orders.length ? `<div class="empty">Hech narsa topilmadi</div>` : ""}`;
}

/* ---------- 7. Hisobot ---------- */
let rep = { from: "", to: "" };
async function viewReport() {
  shell("report", `<div class="empty">Yuklanmoqda…</div>`);
  const t = todayStr();
  if (!rep.from) { rep.from = t; rep.to = t; }
  const [orders, ads] = await Promise.all([
    q(sb.from("orders").select("*, order_items(name,price,cost,product_id)").limit(1000)),
    q(sb.from("ad_spend").select("*").order("day", { ascending: false }).limit(1000)),
  ]);
  const inR = (iso) => iso && dayStr(iso) >= rep.from && dayStr(iso) <= rep.to;
  const delivered = orders.filter((o) => o.status === "yetkazildi" && inR(o.delivered_at));
  const returned = orders.filter((o) => (o.status === "qaytmoqda" || o.status === "qaytdi") && inR(o.cancelled_at));
  const adsR = ads.filter((a) => a.day >= rep.from && a.day <= rep.to);
  const rev = delivered.reduce((s, o) => s + o.total, 0);
  const cost = delivered.reduce((s, o) => s + o.order_items.reduce((x, i) => x + i.cost, 0), 0);
  const dlv = [...delivered, ...returned].reduce((s, o) => s + (o.delivery_cost || 0), 0);
  const fees = returned.filter((o) => o.return_fee_charged).reduce((s, o) => s + o.return_fee, 0);
  const adSum = adsR.reduce((s, a) => s + a.amount, 0);
  const net = rev - cost - dlv - fees - adSum;
  const rate = delivered.length + returned.length ? Math.round((returned.length / (delivered.length + returned.length)) * 100) : 0;
  const prod = {};
  delivered.forEach((o) => o.order_items.forEach((i) => { const k = i.name; prod[k] = prod[k] || { n: 0, rev: 0, cost: 0 }; prod[k].n++; prod[k].rev += i.price; prod[k].cost += i.cost; }));
  const preset = (a, b) => `<button class="tab" data-pf="${a}" data-pt="${b}">`;
  const ago = (d) => { const x = new Date(Date.now() - d * 864e5); return dayStr(x.toISOString()); };
  $("#main").innerHTML = `<div class="card"><div class="tabs" style="padding-bottom:6px">
    ${preset(t, t)}Bugun</button>${preset(ago(6), t)}7 kun</button>${preset(ago(29), t)}30 kun</button>${preset("2000-01-01", t)}Hammasi</button></div>
    <div class="grid2"><div><label>Dan</label><input type="date" id="rf" value="${rep.from}"></div><div><label>Gacha</label><input type="date" id="rt" value="${rep.to}"></div></div></div>
  <div class="card"><h2>Sof foyda</h2><div class="sum ${net < 0 ? "neg" : "pos"}" style="font-size:26px">${money(net)}</div>
  <dl class="kv" style="margin-top:10px"><dt>Yetkazilgan buyurtmalar</dt><dd>${delivered.length} ta</dd><dt>Tushum</dt><dd>${money(rev)}</dd><dt>Mahsulot tan narxi</dt><dd>− ${money(cost)}</dd><dt>Pochta xizmati</dt><dd>− ${money(dlv)}</dd><dt>Vozvrat haqi</dt><dd>− ${money(fees)}</dd><dt>Reklama (target)</dt><dd>− ${money(adSum)}</dd></dl></div>
  <div class="card"><h2>Vozvratlar</h2><dl class="kv"><dt>Qaytgan/qaytayotgan</dt><dd>${returned.length} ta</dd><dt>Vozvrat foizi</dt><dd>${rate}%</dd></dl></div>
  <div class="card"><h2>Mahsulot bo'yicha</h2>${Object.keys(prod).length ? `<div class="tbwrap"><table class="tb"><tr><th>Mahsulot</th><th>Soni</th><th>Tushum</th><th>Foyda</th></tr>${Object.entries(prod).map(([k, v]) => `<tr><td>${esc(k)}</td><td>${v.n}</td><td>${money(v.rev)}</td><td class="${v.rev - v.cost < 0 ? "neg" : "pos"}">${money(v.rev - v.cost)}</td></tr>`).join("")}</table></div>` : `<div class="muted small">Bu davrda sotuv yo'q</div>`}</div>
  <div class="card"><h2>Reklama xarajati</h2><div class="row"><input type="date" id="ad-d" value="${t}" style="width:auto"><input id="ad-a" inputmode="numeric" placeholder="Summa (so'm)" class="grow"><button class="btn primary" id="ad-add">Qo'shish</button></div>
  ${adsR.length ? `<table class="tb" style="margin-top:8px">${adsR.map((a) => `<tr><td>${a.day}</td><td>${money(a.amount)}</td><td><button class="btn sm danger" data-ad="${a.id}">✕</button></td></tr>`).join("")}</table>` : ""}</div>
  ${orders.length >= 1000 ? `<div class="muted small">Eslatma: oxirgi 1000 ta buyurtma hisobga olindi.</div>` : ""}`;
  $$("[data-pf]").forEach((b) => (b.onclick = () => { rep = { from: b.dataset.pf, to: b.dataset.pt }; viewReport(); }));
  $("#rf").onchange = () => { rep.from = $("#rf").value; viewReport(); };
  $("#rt").onchange = () => { rep.to = $("#rt").value; viewReport(); };
  $("#ad-add").onclick = async () => { try { const a = num($("#ad-a").value); if (!a) return toast("Summani yozing", true); await q(sb.from("ad_spend").insert({ day: $("#ad-d").value, amount: a })); viewReport(); } catch (e) { fail(e); } };
  $$("[data-ad]").forEach((b) => (b.onclick = async () => { try { await q(sb.from("ad_spend").delete().eq("id", b.dataset.ad)); viewReport(); } catch (e) { fail(e); } }));
}

/* ---------- 8. Sozlamalar ---------- */
async function viewSettings() {
  shell("settings", "");
  await loadSettings();
  const s = SETTINGS;
  $("#main").innerHTML = `<form id="sf2" class="card stack"><h2>Sotuvchi va chek</h2>
  <div class="grid2"><div><label>Sotuvchi ismi</label><input name="seller_name" value="${esc(s.seller_name)}"></div><div><label>Sotuvchi telefoni</label><input name="seller_phone" value="${esc(s.seller_phone)}"></div>
  <div><label>Chekdagi "Sayt"</label><input name="site_name" value="${esc(s.site_name)}"></div><div><label>Buyurtma raqami prefiksi</label><input name="order_prefix" value="${esc(s.order_prefix)}"></div>
  <div><label>Chek balandligi (mm)</label><input name="label_height" inputmode="numeric" value="${s.label_height}"></div><div><label>Pochta xizmati</label><input name="courier_name" value="${esc(s.courier_name)}"></div></div>
  <h2 style="margin-top:8px">Vozvrat</h2>
  <div class="grid2"><div><label>Vozvrat haqi (so'm)</label><input name="return_fee" inputmode="numeric" value="${s.return_fee}"></div><div></div>
  <div><label>Qaytish: eng kam kun</label><input name="return_min_days" inputmode="numeric" value="${s.return_min_days}"></div><div><label>Qaytish: eng ko'p kun</label><input name="return_max_days" inputmode="numeric" value="${s.return_max_days}"></div></div>
  <div class="row end"><button class="btn primary">Saqlash</button></div></form>
  <div class="card stack"><h2>Hisob</h2><div class="small muted">Kirgan: ${esc(USER.email)}</div>
  <div class="row"><button class="btn" id="pw">Parolni o'zgartirish</button><button class="btn" id="th">Kunduzgi/tungi rejim</button><button class="btn danger" id="out">Chiqish</button></div></div>`;
  $("#sf2").onsubmit = async (e) => {
    e.preventDefault();
    try {
      const f = new FormData(e.target), row = {};
      for (const [k, v] of f.entries()) row[k] = ["label_height", "return_fee", "return_min_days", "return_max_days"].includes(k) ? num(v) : String(v).trim();
      await q(sb.from("settings").update(row).eq("id", 1)); await loadSettings(); toast("Saqlandi");
    } catch (er) { fail(er); }
  };
  $("#th").onclick = toggleTheme;
  $("#out").onclick = async () => { await sb.auth.signOut(); USER = null; renderLogin(); };
  $("#pw").onclick = () => modal("Parolni o'zgartirish", `<div><label>Yangi parol (kamida 8 belgi)</label><input name="p" type="password" minlength="8" required autocomplete="new-password"></div>`, async (f) => {
    const { error } = await sb.auth.updateUser({ password: f.get("p") }); if (error) throw error; toast("Parol o'zgardi");
  });
}

boot();
