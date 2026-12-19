const state = {
  tabs: [
    { id: "dashboard", title: "首页", closable: false },
    { id: "pos", title: "会员刷卡", closable: true }
  ],
  activeTab: "dashboard",
  members: [],
  services: [],
  technicians: [],
  rooms: [],
  levels: [],
  posMember: null,
  posCart: [],
  trendData: [],
  visibleSeries: { new_members: true, recharge: true, total_income: true, sales: true }
};

const SERIES_CFG = [
  { key: "new_members", label: "新增会员", color: "#f26d5f" },
  { key: "recharge", label: "会员充值", color: "#f5a623" },
  { key: "total_income", label: "总收入", color: "#13b363" },
  { key: "sales", label: "销售额", color: "#7597f7" }
];

function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.style.display = "block";
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => { el.style.display = "none"; }, 2600);
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...opts
  });
  const data = await res.json();
  if (!res.ok) {
    toast(data.error || "操作失败");
    throw new Error(data.error || "Request failed");
  }
  return data;
}

// ==================== 多标签页与导航 ====================
function renderTabs() {
  const bar = document.getElementById("tabsBar");
  bar.innerHTML = `<span class="tabs-collapse">«</span>`;
  state.tabs.forEach(t => {
    const div = document.createElement("div");
    div.className = "tab-item" + (state.activeTab === t.id ? " active" : "");
    div.innerHTML = `<span>${t.title}</span>${t.closable ? `<span class="tab-close" data-close="${t.id}">×</span>` : ""}`;
    div.onclick = (e) => {
      if (e.target.dataset.close) {
        closeTab(e.target.dataset.close);
      } else {
        switchTab(t.id);
      }
    };
    bar.appendChild(div);
  });
}

function openTab(id, title) {
  if (!state.tabs.find(t => t.id === id)) {
    state.tabs.push({ id, title, closable: id !== "dashboard" });
  }
  switchTab(id);
}

function closeTab(id) {
  state.tabs = state.tabs.filter(t => t.id !== id);
  if (state.activeTab === id) {
    switchTab("dashboard");
  } else {
    renderTabs();
  }
}

function switchTab(id) {
  state.activeTab = id;
  renderTabs();
  document.querySelectorAll(".view-panel").forEach(p => p.classList.remove("active"));
  const target = document.getElementById("view-" + id);
  if (target) target.classList.add("active");

  document.querySelectorAll(".menu-item").forEach(m => {
    m.classList.toggle("active", m.dataset.tab === id || (id === "pos" && m.dataset.tab === "dashboard"));
  });

  if (id === "dashboard") loadDashboard();
  if (id === "pos") { loadBaseData().then(() => { renderPosServices(); loadOrders(); }); }
  if (id === "members") loadMembers();
  if (id === "services") loadServices();
  if (id === "rooms") loadRoomsAndTechs();
  if (id === "expenses") loadExpenses();
  if (id === "marketing") loadMarketing();
  if (id === "reports") loadReports();
  if (id === "wechat" || id === "settings") loadSettings();
}

// ==================== 首页 Dashboard ====================
async function loadDashboard() {
  const data = await api("/api/dashboard");
  const { summary, trend, meta } = data;
  document.getElementById("topStoreName").textContent = meta.store_name;
  document.getElementById("pillRooms").textContent = `房态：${meta.active_rooms}/${meta.total_rooms} 使用中`;
  document.getElementById("pillMembers").textContent = `会员总数：${meta.total_members}`;

  const rows = [
    ["昨日", summary.yesterday],
    ["今日", summary.today],
    ["本月", summary.month]
  ];
  document.getElementById("dashboardTableBody").innerHTML = rows.map(([label, s]) => `
    <tr>
      <td class="td-label">${label}</td>
      <td class="td-num">${s.new_members}</td>
      <td class="td-num">${s.recharge.toFixed(2)}</td>
      <td class="td-num">${s.sales.toFixed(2)}</td>
      <td class="td-num">${s.refund.toFixed(2)}</td>
      <td class="td-num"><b>${s.total_income.toFixed(2)}</b></td>
    </tr>
  `).join("");

  state.trendData = trend;
  renderLegend();
  drawTrendChart();
}

function renderLegend() {
  const box = document.getElementById("chartLegend");
  box.innerHTML = SERIES_CFG.map(s => `
    <span class="legend-item" style="opacity:${state.visibleSeries[s.key] ? 1 : 0.35}" onclick="toggleSeries('${s.key}')">
      <span class="legend-dot" style="border-color:${s.color}"></span>
      <span>${s.label}</span>
    </span>
  `).join("");
}

function toggleSeries(key) {
  state.visibleSeries[key] = !state.visibleSeries[key];
  renderLegend();
  drawTrendChart();
}

function drawTrendChart(hoverIdx = -1) {
  const container = document.getElementById("chartContainer");
  const canvas = document.getElementById("trendCanvas");
  const dpr = window.devicePixelRatio || 1;
  const W = container.clientWidth || 800;
  const H = 265;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  canvas.style.width = W + "px";
  canvas.style.height = H + "px";
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, W, H);

  const data = state.trendData;
  if (!data.length) return;

  const pad = { top: 24, right: 34, bottom: 32, left: 56 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  let maxVal = 100;
  data.forEach(d => {
    SERIES_CFG.forEach(s => {
      if (state.visibleSeries[s.key] && d[s.key] > maxVal) maxVal = d[s.key];
    });
  });
  maxVal = Math.ceil(maxVal / 500) * 500 || 500;

  // 水平网格线
  ctx.strokeStyle = "#eef1f5";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#8c96a8";
  ctx.font = "11px sans-serif";
  ctx.textAlign = "right";
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    const val = Math.round(maxVal * (1 - i / 4));
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(W - pad.right, y);
    ctx.stroke();
    ctx.fillText(val, pad.left - 8, y + 4);
  }

  const xPos = (i) => pad.left + (data.length === 1 ? plotW / 2 : (plotW * i) / (data.length - 1));
  const yPos = (v) => pad.top + plotH - (v / maxVal) * plotH;

  // X轴月份
  ctx.textAlign = "center";
  ctx.fillStyle = "#7a8599";
  data.forEach((d, i) => {
    ctx.fillText(d.month, xPos(i), H - 10);
  });

  // 悬停竖线
  if (hoverIdx >= 0 && hoverIdx < data.length) {
    const hx = xPos(hoverIdx);
    ctx.save();
    ctx.strokeStyle = "#cfd6e3";
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(hx, pad.top);
    ctx.lineTo(hx, pad.top + plotH);
    ctx.stroke();
    ctx.restore();
  }

  // 绘制折线与圆点
  SERIES_CFG.forEach(s => {
    if (!state.visibleSeries[s.key]) return;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    data.forEach((d, i) => {
      const x = xPos(i), y = yPos(d[s.key]);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    data.forEach((d, i) => {
      const x = xPos(i), y = yPos(d[s.key]);
      ctx.beginPath();
      ctx.arc(x, y, i === hoverIdx ? 5 : 3.5, 0, Math.PI * 2);
      ctx.fillStyle = "#fff";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = s.color;
      ctx.stroke();
    });
  });

  // 绑定鼠标交互
  canvas.onmousemove = (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    let closest = 0, minDist = 9999;
    data.forEach((_, i) => {
      const dist = Math.abs(mx - xPos(i));
      if (dist < minDist) { minDist = dist; closest = i; }
    });
    if (minDist < 60) {
      drawTrendChart(closest);
      const d = data[closest];
      const tt = document.getElementById("chartTooltip");
      tt.innerHTML = `<div class="tt-title">${d.month}</div>` + SERIES_CFG.map(s => `
        <div class="tt-row">
          <span><span class="tt-dot" style="background:${s.color}"></span>${s.label}</span>
          <b>${s.key === "new_members" ? d[s.key] : d[s.key].toFixed(2)}</b>
        </div>
      `).join("");
      tt.style.display = "block";
      const left = Math.min(W - 180, Math.max(10, xPos(closest) + 12));
      tt.style.left = left + "px";
      tt.style.top = "30px";
    }
  };
  canvas.onmouseleave = () => {
    document.getElementById("chartTooltip").style.display = "none";
    drawTrendChart(-1);
  };
}

// ==================== 基础数据加载 ====================
async function loadBaseData() {
  const [members, services, techs, rooms, setRes] = await Promise.all([
    api("/api/members"),
    api("/api/services"),
    api("/api/technicians"),
    api("/api/rooms"),
    api("/api/settings")
  ]);
  state.members = members;
  state.services = services;
  state.technicians = techs;
  state.rooms = rooms;
  state.levels = setRes.levels;

  const roomSel = document.getElementById("posRoomSelect");
  if (roomSel) {
    roomSel.innerHTML = `<option value="">-- 不指定包间 --</option>` +
      rooms.map(r => `<option value="${r.id}">${r.name} (${r.status})</option>`).join("");
  }
  const techSel = document.getElementById("posTechSelect");
  if (techSel) {
    techSel.innerHTML = `<option value="">-- 不指定技师 --</option>` +
      techs.map(t => `<option value="${t.id}">${t.code}号 ${t.name} (${t.status})</option>`).join("");
  }
}

// ==================== 消费收银 POS ====================
function renderPosServices() {
  const cat = document.getElementById("posCategoryFilter").value;
  const list = cat ? state.services.filter(s => s.category === cat) : state.services;
  document.getElementById("posServiceGrid").innerHTML = list.map(s => `
    <div class="service-item-card" onclick="addToCart(${s.id})">
      <div class="svc-name">${s.name}</div>
      <div class="svc-meta">${s.category}${s.duration ? ` · ${s.duration}分钟` : ` · 库存 ${s.stock}`}</div>
      <div class="svc-price">
        <span class="price-now">¥${s.price}</span>
        <span class="price-vip">会员 ¥${s.member_price}</span>
      </div>
    </div>
  `).join("");
}

function addToCart(sid) {
  const existing = state.posCart.find(c => c.service_id === sid);
  if (existing) existing.qty += 1;
  else state.posCart.push({ service_id: sid, qty: 1 });
  renderPosCart();
}

function changeCartQty(sid, delta) {
  const item = state.posCart.find(c => c.service_id === sid);
  if (!item) return;
  item.qty += delta;
  if (item.qty <= 0) state.posCart = state.posCart.filter(c => c.service_id !== sid);
  renderPosCart();
}

function clearPosCart() {
  state.posCart = [];
  renderPosCart();
}

function renderPosCart() {
  const body = document.getElementById("posCartBody");
  if (!state.posCart.length) {
    body.innerHTML = `<tr><td colspan="4" style="text-align:center;color:#99a3b3;">请从左侧点击添加项目</td></tr>`;
    document.getElementById("posTotalDisplay").textContent = "¥0.00";
    return;
  }
  let total = 0;
  body.innerHTML = state.posCart.map(c => {
    const svc = state.services.find(s => s.id === c.service_id);
    if (!svc) return "";
    const unit = state.posMember ? svc.member_price : svc.price;
    const sub = unit * c.qty;
    total += sub;
    return `
      <tr>
        <td>${svc.name}</td>
        <td>
          <button class="btn btn-default btn-sm" onclick="changeCartQty(${svc.id}, -1)">-</button>
          <span style="margin:0 6px;">${c.qty}</span>
          <button class="btn btn-default btn-sm" onclick="changeCartQty(${svc.id}, 1)">+</button>
        </td>
        <td>¥${sub.toFixed(2)}</td>
        <td><a href="javascript:;" style="color:#e55343;" onclick="changeCartQty(${svc.id}, -999)">删</a></td>
      </tr>
    `;
  }).join("");
  document.getElementById("posTotalDisplay").textContent = "¥" + total.toFixed(2);
}

async function searchPosMember() {
  const q = document.getElementById("posMemberSearch").value.trim();
  if (!q) return toast("请输入手机号、姓名或卡号");
  const list = await api("/api/members?q=" + encodeURIComponent(q));
  if (!list.length) return toast("未找到匹配会员");
  state.posMember = list[0];
  document.getElementById("posMemberInfo").innerHTML = `
    已刷卡：<b>${state.posMember.name}</b> (${state.posMember.card_no}) ·
    <span class="badge badge-green">${state.posMember.level_name}</span> ·
    余额 <b style="color:#e55343;">¥${state.posMember.balance.toFixed(2)}</b>
  `;
  document.getElementById("posPayMethod").value = "会员余额";
  renderPosCart();
  toast("会员读卡成功：" + state.posMember.name);
}

function clearPosMember() {
  state.posMember = null;
  document.getElementById("posMemberSearch").value = "";
  document.getElementById("posMemberInfo").innerHTML = `当前客户：<b>散客（门市价）</b>`;
  document.getElementById("posPayMethod").value = "微信支付";
  renderPosCart();
}

function openPosAsGuest() {
  clearPosMember();
  openTab("pos", "会员刷卡");
}

function submitPosCheckout() {
  if (!state.posCart.length) return toast("请先选择服务项目或商品");
  let origTotal = 0;
  let memberTotal = 0;
  const itemDetails = [];
  state.posCart.forEach(c => {
    const svc = state.services.find(s => s.id === c.service_id);
    if (!svc) return;
    const unit = state.posMember ? svc.member_price : svc.price;
    origTotal += svc.price * c.qty;
    memberTotal += unit * c.qty;
    itemDetails.push({ name: svc.name, qty: c.qty, subtotal: Number((unit * c.qty).toFixed(2)) });
  });

  const roomId = document.getElementById("posRoomSelect").value || null;
  const techId = document.getElementById("posTechSelect").value || null;
  const payload = {
    order_type: "商品消费",
    member: state.posMember,
    room_id: roomId,
    tech_id: techId,
    payment_method: document.getElementById("posPayMethod").value || (state.posMember ? "会员余额" : "微信支付"),
    items: state.posCart.map(c => ({ ...c })),
    item_details: itemDetails,
    orig_total: origTotal,
    base_payable: memberTotal
  };

  if (state.posMember) {
    openMemberConfirmModal(payload);
  } else {
    openCashierModal(payload);
  }
}

async function loadOrders() {
  const rows = await api("/api/orders?limit=40");
  document.getElementById("ordersTableBody").innerHTML = rows.map(o => `
    <tr>
      <td style="font-family:monospace;font-size:12px;">${o.order_no}</td>
      <td><span class="badge ${o.order_type==='会员充值'?'badge-purple':o.order_type==='计次消费'?'badge-blue':'badge-green'}">${o.order_type}</span></td>
      <td>${o.member_name}</td>
      <td>${o.room_name || "-"} / ${o.tech_name || "-"}</td>
      <td>${o.items_summary}</td>
      <td><b>¥${o.paid_amount.toFixed(2)}</b></td>
      <td>${o.payment_method}</td>
      <td><span class="badge ${o.status==='已完成'?'badge-green':'badge-red'}">${o.status}</span></td>
      <td style="font-size:12px;color:#7a8599;">${o.created_at}</td>
      <td>${o.status === "已完成" ? `<button class="btn btn-default btn-sm" onclick="refundOrder(${o.id})">撤单</button>` : "-"}</td>
    </tr>
  `).join("");
}

async function refundOrder(id) {
  if (!confirm("确认撤销该笔订单并退回对应余额吗？")) return;
  await api(`/api/orders/${id}/refund`, { method: "POST" });
  toast("订单已撤销");
  loadOrders();
  loadDashboard();
}

// ==================== 会员管理 ====================
async function loadMembers() {
  const q = document.getElementById("memberSearchInput").value.trim();
  const list = await api("/api/members?q=" + encodeURIComponent(q));
  state.members = list;
  document.getElementById("membersTableBody").innerHTML = list.map(m => {
    const tcHtml = m.times_cards.length
      ? m.times_cards.map(c => `<span class="badge badge-blue">${c.card_name} 余${c.remaining_times}次</span>`).join("<br>")
      : `<span style="color:#aaa;">无</span>`;
    return `
      <tr>
        <td style="font-family:monospace;">${m.card_no}</td>
        <td><b>${m.name}</b> (${m.gender})</td>
        <td>${m.phone}</td>
        <td><span class="badge badge-purple">${m.level_name} (${(m.discount*10).toFixed(1)}折)</span></td>
        <td style="color:#e55343;font-weight:700;">¥${m.balance.toFixed(2)}</td>
        <td>${tcHtml}</td>
        <td>${m.points}</td>
        <td>¥${m.total_spent.toFixed(2)}</td>
        <td style="max-width:160px;font-size:12px;color:#687385;">${m.remark || "-"}</td>
        <td>
          <button class="btn btn-purple btn-sm" onclick="openRechargeModal(${m.id})">充值</button>
          <button class="btn btn-default btn-sm" onclick="showMemberHistory(${m.id}, '${m.name}')">记录</button>
        </td>
      </tr>
    `;
  }).join("");
}

async function showMemberHistory(id, name) {
  const rows = await api(`/api/members/${id}/history`);
  const html = rows.length ? `
    <table class="data-table">
      <thead><tr><th>时间</th><th>类型</th><th>明细</th><th>金额</th></tr></thead>
      <tbody>${rows.map(r => `<tr><td style="font-size:12px;">${r.created_at}</td><td>${r.order_type}</td><td>${r.items_summary}</td><td>¥${r.paid_amount.toFixed(2)}</td></tr>`).join("")}</tbody>
    </table>
  ` : `<p style="color:#888;text-align:center;padding:20px;">暂无消费记录</p>`;
  showModal(`${name} · 消费与充值记录`, html, `<button class="btn btn-default" onclick="closeModal()">关闭</button>`);
}

// ==================== 商品项目管理 ====================
async function loadServices() {
  const list = await api("/api/services");
  state.services = list;
  document.getElementById("servicesTableBody").innerHTML = list.map(s => `
    <tr>
      <td><b>${s.name}</b></td>
      <td><span class="badge badge-blue">${s.category}</span></td>
      <td>${s.item_type}</td>
      <td>${s.duration || "-"}</td>
      <td>¥${s.price.toFixed(2)}</td>
      <td style="color:#13b363;font-weight:600;">¥${s.member_price.toFixed(2)}</td>
      <td>¥${s.commission.toFixed(2)}</td>
      <td>${s.item_type === "零售商品" ? s.stock : "不限"}</td>
      <td><button class="btn btn-danger btn-sm" onclick="deleteService(${s.id})">下架</button></td>
    </tr>
  `).join("");
}

async function deleteService(id) {
  if (!confirm("确认下架该项目/商品？")) return;
  await api(`/api/services/${id}`, { method: "DELETE" });
  toast("已下架");
  loadServices();
}

// ==================== 房态与技师 ====================
async function loadRoomsAndTechs() {
  const [rooms, techs] = await Promise.all([api("/api/rooms"), api("/api/technicians")]);
  state.rooms = rooms;
  state.technicians = techs;

  document.getElementById("roomsGrid").innerHTML = rooms.map(r => {
    const cls = r.status === "使用中" ? "busy" : (r.status === "待清理" ? "clean" : "");
    const bCls = r.status === "使用中" ? "badge-red" : (r.status === "待清理" ? "badge-orange" : "badge-green");
    return `
      <div class="room-card ${cls}">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
          <b>${r.name}</b>
          <span class="badge ${bCls}">${r.status}</span>
        </div>
        <div style="font-size:12px;color:#7a8599;margin-bottom:8px;">${r.room_type}</div>
        <div style="font-size:12px;min-height:18px;margin-bottom:10px;color:#444;">${r.current_order_info || "当前空闲可安排上钟"}</div>
        <div style="display:flex;gap:6px;">
          <button class="btn btn-primary btn-sm" onclick="setRoomStatus(${r.id},'空闲','')">置空</button>
          <button class="btn btn-danger btn-sm" onclick="setRoomStatus(${r.id},'使用中','正在服务中')">开房</button>
          <button class="btn btn-orange btn-sm" onclick="setRoomStatus(${r.id},'待清理','请保洁整理')">清理</button>
        </div>
      </div>
    `;
  }).join("");

  document.getElementById("techsTableBody").innerHTML = techs.map(t => `
    <tr>
      <td><b>${t.code}号</b></td>
      <td>${t.name}</td>
      <td>${t.gender}</td>
      <td>${t.specialty}</td>
      <td>${t.phone}</td>
      <td><span class="badge ${t.status==='空闲'?'badge-green':t.status==='上钟中'?'badge-red':'badge-gray'}">${t.status}</span></td>
      <td>
        <button class="btn btn-default btn-sm" onclick="setTechStatus(${t.id},'空闲')">空闲</button>
        <button class="btn btn-default btn-sm" onclick="setTechStatus(${t.id},'上钟中')">上钟</button>
        <button class="btn btn-default btn-sm" onclick="setTechStatus(${t.id},'休息')">休息</button>
      </td>
    </tr>
  `).join("");
}

async function setRoomStatus(id, status, info) {
  await api(`/api/rooms/${id}/status`, { method: "POST", body: JSON.stringify({ status, current_order_info: info }) });
  loadRoomsAndTechs();
}

async function setTechStatus(id, status) {
  await api(`/api/technicians/${id}/status`, { method: "POST", body: JSON.stringify({ status }) });
  loadRoomsAndTechs();
}

// ==================== 支出管理 ====================
const expenseAnalyticsState = {
  allItems: [],
  monthItems: [],
  analytics: null,
  selectedCategory: "全部",
  selectedYear: String(new Date().getFullYear())
};

function initExpenseSelectors() {
  const monthInp = document.getElementById("expenseMonthInput");
  if (monthInp && !monthInp.value) {
    const now = new Date();
    monthInp.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  }
  const yearSel = document.getElementById("expenseCurveYearSelect");
  if (yearSel && !yearSel.options.length) {
    const curY = new Date().getFullYear();
    let opts = "";
    for (let y = curY - 4; y <= curY + 1; y++) {
      opts += `<option value="${y}" ${y === curY ? "selected" : ""}>${y}年</option>`;
    }
    yearSel.innerHTML = opts;
    expenseAnalyticsState.selectedYear = String(curY);
  }
}

async function loadExpenses() {
  initExpenseSelectors();
  const month = document.getElementById("expenseMonthInput").value;
  const yearSel = document.getElementById("expenseCurveYearSelect");
  const catSel = document.getElementById("expenseCurveCatSelect");
  const year = (yearSel && yearSel.value) || month.slice(0, 4);
  const cat = (catSel && catSel.value) || expenseAnalyticsState.selectedCategory || "全部";

  const [allRes, anaRes] = await Promise.all([
    api("/api/expenses"),
    api(`/api/expenses/analytics?month=${encodeURIComponent(month)}&year=${encodeURIComponent(year)}&category=${encodeURIComponent(cat)}`)
  ]);

  expenseAnalyticsState.allItems = allRes.items || [];
  expenseAnalyticsState.monthItems = anaRes.month_items || [];
  expenseAnalyticsState.analytics = anaRes;
  expenseAnalyticsState.selectedCategory = anaRes.category;
  expenseAnalyticsState.selectedYear = anaRes.year;

  document.getElementById("expenseTotalLabel").textContent = `历史累计支出：¥${allRes.total.toFixed(2)}`;

  // 填充曲线图类目下拉框
  if (catSel) {
    const cats = ["全部", ...(anaRes.categories || [])];
    catSel.innerHTML = cats.map(c =>
      `<option value="${c}" ${c === anaRes.category ? "selected" : ""}>${c === "全部" ? "全部费用类支出" : c}</option>`
    ).join("");
  }

  renderCostAccountingKpis();
  renderExpenseSummaryTable();
  renderExpenseCurveHeader();
  drawExpenseCurveChart();
  renderExpenseListTable();
}

async function loadExpenseCurveOnly() {
  const month = document.getElementById("expenseMonthInput").value;
  const year = document.getElementById("expenseCurveYearSelect").value;
  const cat = document.getElementById("expenseCurveCatSelect").value;
  expenseAnalyticsState.selectedCategory = cat;
  expenseAnalyticsState.selectedYear = year;

  const anaRes = await api(`/api/expenses/analytics?month=${encodeURIComponent(month)}&year=${encodeURIComponent(year)}&category=${encodeURIComponent(cat)}`);
  expenseAnalyticsState.analytics = anaRes;

  renderExpenseSummaryTable();
  renderExpenseCurveHeader();
  drawExpenseCurveChart();
}

function selectExpenseCategoryForCurve(cat) {
  const catSel = document.getElementById("expenseCurveCatSelect");
  if (catSel) {
    catSel.value = cat;
  }
  loadExpenseCurveOnly();
}

function renderCostAccountingKpis() {
  const ana = expenseAnalyticsState.analytics;
  if (!ana) return;
  const ca = ana.cost_accounting;
  const includeComm = document.getElementById("includeTechCommCheck")?.checked ?? true;
  const totalCost = Number((ca.expense_total + (includeComm ? ca.tech_commission : 0)).toFixed(2));
  const netProfit = Number((ca.sales_revenue - totalCost).toFixed(2));
  const profitMargin = ca.sales_revenue > 0 ? ((netProfit / ca.sales_revenue) * 100).toFixed(1) : "0.0";
  const costRatio = ca.sales_revenue > 0 ? ((totalCost / ca.sales_revenue) * 100).toFixed(1) : "0.0";

  document.getElementById("expenseCostKpiRow").innerHTML = `
    <div class="kpi-box">
      <div class="kpi-label">${ana.month} 销售收入（消费营业额）</div>
      <div class="kpi-val" style="color:#13b363;">¥${ca.sales_revenue.toFixed(2)}</div>
      <div class="kpi-sub">另含会员储值 ¥${ca.recharge_inflow.toFixed(2)} · 实收现金流 ¥${ca.total_cash_inflow.toFixed(2)}</div>
    </div>
    <div class="kpi-box">
      <div class="kpi-label">${ana.month} 费用类支出合计</div>
      <div class="kpi-val" style="color:#f5a623;">¥${ca.expense_total.toFixed(2)}</div>
      <div class="kpi-sub">占销售收入 ${ca.sales_revenue > 0 ? ((ca.expense_total / ca.sales_revenue) * 100).toFixed(1) : "0.0"}%</div>
    </div>
    <div class="kpi-box">
      <div class="kpi-label">${ana.month} 总成本核算</div>
      <div class="kpi-val" style="color:#3aa9e8;">¥${totalCost.toFixed(2)}</div>
      <div class="kpi-sub">${includeComm ? `费用支出 + 系统提成 ¥${ca.tech_commission.toFixed(2)}` : `仅计费用支出（系统提成 ¥${ca.tech_commission.toFixed(2)} 未计入）`} · 成本率 ${costRatio}%</div>
    </div>
    <div class="kpi-box">
      <div class="kpi-label">${ana.month} 核算净利润</div>
      <div class="kpi-val" style="color:${netProfit >= 0 ? "#13b363" : "#e55343"};">${netProfit >= 0 ? "" : "-"}¥${Math.abs(netProfit).toFixed(2)}</div>
      <div class="kpi-sub">利润率 ${profitMargin}%（销售收入 − 总成本）</div>
    </div>
  `;
}

function renderExpenseSummaryTable() {
  const ana = expenseAnalyticsState.analytics;
  if (!ana) return;
  const rows = ana.monthly_summary || [];
  const activeCat = ana.category;

  const html = rows.map(r => `
    <tr class="exp-cat-row ${activeCat === r.category ? "active-cat" : ""}" onclick="selectExpenseCategoryForCurve('${r.category}')">
      <td>${r.category}</td>
      <td>${r.count} 笔</td>
      <td style="color:${r.amount > 0 ? "#e55343" : "#99a3b3"};font-weight:${r.amount > 0 ? "600" : "400"};">¥${r.amount.toFixed(2)}</td>
      <td>
        <div class="ratio-bar-wrap">
          <div class="ratio-bar-bg"><div class="ratio-bar-fill" style="width:${Math.min(100, r.ratio)}%;"></div></div>
          <span style="font-size:11px;color:#687385;width:36px;text-align:right;">${r.ratio}%</span>
        </div>
      </td>
    </tr>
  `).join("");

  const totalCount = rows.reduce((s, r) => s + r.count, 0);
  const footerRow = `
    <tr class="exp-cat-row ${activeCat === "全部" ? "active-cat" : ""}" style="background:#f7f9fc;" onclick="selectExpenseCategoryForCurve('全部')">
      <td><b>当月费用类合计</b></td>
      <td><b>${totalCount} 笔</b></td>
      <td style="color:#e55343;font-weight:700;">¥${ana.month_expense_total.toFixed(2)}</td>
      <td><b>100%</b></td>
    </tr>
  `;
  document.getElementById("expenseSummaryBody").innerHTML = html + footerRow;
}

function renderExpenseCurveHeader() {
  const ana = expenseAnalyticsState.analytics;
  if (!ana) return;
  const label = ana.category === "全部" ? "全部费用类支出" : ana.category;
  document.getElementById("expenseCurveSubtitle").textContent = `当前统计：${ana.year}年 · ${label}（按月趋势）`;
  document.getElementById("expenseCurveYearTotal").textContent = `¥${Number(ana.year_category_total || 0).toFixed(2)}`;
}

function drawExpenseCurveChart(hoverIdx = -1) {
  const ana = expenseAnalyticsState.analytics;
  if (!ana || !ana.monthly_curve) return;
  const data = ana.monthly_curve;
  const container = document.getElementById("expenseCurveContainer");
  const canvas = document.getElementById("expenseCurveCanvas");
  if (!container || !canvas) return;

  const dpr = window.devicePixelRatio || 1;
  const W = container.clientWidth || 560;
  const H = 290;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  canvas.style.width = W + "px";
  canvas.style.height = H + "px";
  const ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, W, H);

  const pad = { top: 24, right: 24, bottom: 32, left: 58 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;

  let maxVal = 100;
  data.forEach(d => { if (d.amount > maxVal) maxVal = d.amount; });
  const stepUnit = maxVal > 5000 ? 1000 : (maxVal > 1000 ? 500 : 100);
  maxVal = Math.ceil(maxVal / stepUnit) * stepUnit || 500;

  // 水平网格线与Y轴刻度
  ctx.strokeStyle = "#eef1f5";
  ctx.lineWidth = 1;
  ctx.fillStyle = "#8c96a8";
  ctx.font = "11px sans-serif";
  ctx.textAlign = "right";
  for (let i = 0; i <= 4; i++) {
    const y = pad.top + (plotH * i) / 4;
    const val = Math.round(maxVal * (1 - i / 4));
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(W - pad.right, y);
    ctx.stroke();
    ctx.fillText("¥" + val, pad.left - 8, y + 4);
  }

  const xPos = (i) => pad.left + (plotW * i) / (data.length - 1);
  const yPos = (v) => pad.top + plotH - (v / maxVal) * plotH;

  // X轴月份标签
  ctx.textAlign = "center";
  ctx.fillStyle = "#7a8599";
  data.forEach((d, i) => {
    ctx.fillText(d.label, xPos(i), H - 10);
  });

  // 悬停辅助竖线
  if (hoverIdx >= 0 && hoverIdx < data.length) {
    const hx = xPos(hoverIdx);
    ctx.save();
    ctx.strokeStyle = "#cfd6e3";
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(hx, pad.top);
    ctx.lineTo(hx, pad.top + plotH);
    ctx.stroke();
    ctx.restore();
  }

  // 平滑曲线路径（Monotone / Catmull-Rom 风格贝塞尔）
  const pts = data.map((d, i) => ({ x: xPos(i), y: yPos(d.amount) }));
  function traceSmoothPath() {
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const cpx = (p0.x + p1.x) / 2;
      ctx.bezierCurveTo(cpx, p0.y, cpx, p1.y, p1.x, p1.y);
    }
  }

  // 面积渐变填充
  traceSmoothPath();
  ctx.lineTo(pts[pts.length - 1].x, pad.top + plotH);
  ctx.lineTo(pts[0].x, pad.top + plotH);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, pad.top, 0, pad.top + plotH);
  grad.addColorStop(0, "rgba(242, 109, 95, 0.25)");
  grad.addColorStop(1, "rgba(242, 109, 95, 0.01)");
  ctx.fillStyle = grad;
  ctx.fill();

  // 曲线描边
  traceSmoothPath();
  ctx.strokeStyle = "#f26d5f";
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // 数据圆点
  pts.forEach((pt, i) => {
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, i === hoverIdx ? 5.5 : 3.5, 0, Math.PI * 2);
    ctx.fillStyle = "#fff";
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = "#f26d5f";
    ctx.stroke();
  });

  // 鼠标悬停提示
  canvas.onmousemove = (e) => {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    let closest = 0, minDist = 9999;
    pts.forEach((pt, i) => {
      const dist = Math.abs(mx - pt.x);
      if (dist < minDist) { minDist = dist; closest = i; }
    });
    if (minDist < 50) {
      drawExpenseCurveChart(closest);
      const d = data[closest];
      const tt = document.getElementById("expenseCurveTooltip");
      const catName = ana.category === "全部" ? "全部费用" : ana.category;
      tt.innerHTML = `
        <div class="tt-title">${d.month} · ${catName}</div>
        <div class="tt-row"><span><span class="tt-dot" style="background:#f26d5f"></span>支出金额</span><b>¥${d.amount.toFixed(2)}</b></div>
        <div class="tt-row"><span><span class="tt-dot" style="background:#3aa9e8"></span>登记笔数</span><b>${d.count} 笔</b></div>
      `;
      tt.style.display = "block";
      const left = Math.min(W - 185, Math.max(10, pts[closest].x + 12));
      tt.style.left = left + "px";
      tt.style.top = "26px";
    }
  };
  canvas.onmouseleave = () => {
    document.getElementById("expenseCurveTooltip").style.display = "none";
    drawExpenseCurveChart(-1);
  };
}

function renderExpenseListTable() {
  const scope = document.getElementById("expenseListScope")?.value || "month";
  const items = scope === "month" ? expenseAnalyticsState.monthItems : expenseAnalyticsState.allItems;
  document.getElementById("expensesTableBody").innerHTML = items.length
    ? items.map(e => `
      <tr>
        <td>${e.expense_date}</td>
        <td><span class="badge badge-orange">${e.category}</span></td>
        <td style="color:#e55343;font-weight:700;">-¥${Number(e.amount).toFixed(2)}</td>
        <td>${e.operator}</td>
        <td>${e.remark}</td>
        <td><button class="btn btn-default btn-sm" onclick="deleteExpense(${e.id})">删除</button></td>
      </tr>
    `).join("")
    : `<tr><td colspan="6" style="text-align:center;color:#99a3b3;">该时间范围内暂无支出记录</td></tr>`;
}

async function deleteExpense(id) {
  if (!confirm("确认删除该支出记录？")) return;
  await api(`/api/expenses/${id}`, { method: "DELETE" });
  loadExpenses();
}

// ==================== 会员营销 ====================
async function loadMarketing() {
  const res = await api("/api/marketing");
  document.getElementById("campaignsTableBody").innerHTML = res.campaigns.map(c => `
    <tr>
      <td><b>${c.title}</b></td>
      <td><span class="badge badge-purple">${c.campaign_type}</span></td>
      <td>${c.rule_desc}</td>
      <td><span class="badge badge-green">进行中</span></td>
    </tr>
  `).join("");

  document.getElementById("sleepingTableBody").innerHTML = res.sleeping_members.length
    ? res.sleeping_members.map(m => `
      <tr>
        <td><b>${m.name}</b> (${m.card_no})</td>
        <td>${m.phone}</td>
        <td>¥${m.balance.toFixed(2)}</td>
        <td>${m.last_visit}</td>
        <td><button class="btn btn-primary btn-sm" onclick="copyInviteScript('${m.name}', ${m.balance})">复制微信关怀话术</button></td>
      </tr>
    `).join("")
    : `<tr><td colspan="5" style="text-align:center;color:#888;">目前所有会员近期都很活跃</td></tr>`;
}

function copyInviteScript(name, bal) {
  const txt = `${name}您好，最近天气转凉，好久没见您过来放松啦~ 您卡内还有 ¥${bal.toFixed(2)} 余额，近期店里上新了热石舒缓和草本足浴，这周有空随时发消息帮您提前留房留技师哦！`;
  if (navigator.clipboard) navigator.clipboard.writeText(txt);
  showModal("沉睡会员关怀邀约话术（已复制）", `<textarea class="textarea" style="width:100%;" rows="4">${txt}</textarea>`,
    `<button class="btn btn-primary" onclick="closeModal()">知道了</button>`);
}

// ==================== 报表管理 ====================
async function loadReports() {
  const inp = document.getElementById("reportMonthInput");
  if (!inp.value) {
    const now = new Date();
    inp.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  }
  const res = await api("/api/reports?month=" + inp.value);

  const totalRev = res.type_stats.reduce((s, r) => s + (r.total || 0), 0);
  const totalComm = res.tech_stats.reduce((s, r) => s + (r.total_commission || 0), 0);
  const netProfit = totalRev - res.expense_total - totalComm;

  document.getElementById("reportKpiRow").innerHTML = `
    <div class="kpi-box"><div class="kpi-label">${res.month} 营业流水总额</div><div class="kpi-val" style="color:#13b363;">¥${totalRev.toFixed(2)}</div></div>
    <div class="kpi-box"><div class="kpi-label">技师应发提成合计</div><div class="kpi-val" style="color:#3aa9e8;">¥${totalComm.toFixed(2)}</div></div>
    <div class="kpi-box"><div class="kpi-label">门店日常支出合计</div><div class="kpi-val" style="color:#f5a623;">¥${res.expense_total.toFixed(2)}</div></div>
    <div class="kpi-box"><div class="kpi-label">估算毛利（营收-提成-支出）</div><div class="kpi-val" style="color:#e55343;">¥${netProfit.toFixed(2)}</div></div>
  `;

  document.getElementById("techReportBody").innerHTML = res.tech_stats.length
    ? res.tech_stats.map(t => `<tr><td><b>${t.tech_name}</b></td><td>${t.clock_count} 钟</td><td>¥${t.revenue.toFixed(2)}</td><td style="color:#13b363;font-weight:700;">¥${t.total_commission.toFixed(2)}</td></tr>`).join("")
    : `<tr><td colspan="4" style="text-align:center;color:#999;">本月暂无技师上钟记录</td></tr>`;

  document.getElementById("payReportBody").innerHTML = res.payment_stats.length
    ? res.payment_stats.map(p => `<tr><td>${p.payment_method}</td><td>${p.cnt} 笔</td><td><b>¥${p.total.toFixed(2)}</b></td></tr>`).join("")
    : `<tr><td colspan="3" style="text-align:center;color:#999;">本月暂无收款记录</td></tr>`;
}

// ==================== 微信 & 系统设置 ====================
async function loadSettings() {
  const res = await api("/api/settings");
  const s = res.settings;
  document.getElementById("setStoreName").value = s.store_name || "";
  document.getElementById("setStorePhone").value = s.store_phone || "";
  document.getElementById("setStoreAddress").value = s.store_address || "";
  document.getElementById("setOperator").value = s.operator_name || "";
  document.getElementById("wxAppId").value = s.wechat_appid || "";
  document.getElementById("wxWelcomeMsg").value = s.wechat_welcome_msg || "";
  document.getElementById("wxNoticeEnabled").value = s.wechat_notice_enabled || "1";
  document.getElementById("wxCardStoreName").textContent = s.store_name || "悦享SPA";

  document.getElementById("levelsTableBody").innerHTML = res.levels.map(l => `
    <tr><td><b>${l.name}</b></td><td>${(l.discount * 10).toFixed(1)} 折</td><td>¥${l.min_recharge}</td></tr>
  `).join("");
}

async function saveStoreSettings() {
  await api("/api/settings", {
    method: "POST",
    body: JSON.stringify({
      store_name: document.getElementById("setStoreName").value,
      store_phone: document.getElementById("setStorePhone").value,
      store_address: document.getElementById("setStoreAddress").value,
      operator_name: document.getElementById("setOperator").value
    })
  });
  toast("门店设置已保存");
  loadDashboard();
}

async function saveWechatSettings() {
  await api("/api/settings", {
    method: "POST",
    body: JSON.stringify({
      wechat_appid: document.getElementById("wxAppId").value,
      wechat_welcome_msg: document.getElementById("wxWelcomeMsg").value,
      wechat_notice_enabled: document.getElementById("wxNoticeEnabled").value
    })
  });
  toast("微信配置已保存");
}

// ==================== 弹窗封装与快捷功能 ====================
function showModal(title, bodyHtml, footerHtml) {
  document.getElementById("modalTitle").textContent = title;
  document.getElementById("modalBody").innerHTML = bodyHtml;
  document.getElementById("modalFooter").innerHTML = footerHtml;
  document.getElementById("modalMask").classList.add("show");
}

function closeModal() {
  document.getElementById("modalMask").classList.remove("show");
}

async function openNewMemberModal() {
  await loadBaseData();
  showModal("新增会员开卡", `
    <div class="form-grid-2">
      <div class="form-row"><label>会员姓名 *</label><input id="nmName" class="input" placeholder="如：林小姐" /></div>
      <div class="form-row"><label>手机号 *</label><input id="nmPhone" class="input" placeholder="11位手机号" /></div>
    </div>
    <div class="form-grid-2">
      <div class="form-row"><label>性别</label><select id="nmGender" class="select"><option>女</option><option>男</option></select></div>
      <div class="form-row"><label>会员等级</label><select id="nmLevel" class="select">${state.levels.map(l => `<option value="${l.id}">${l.name} (${(l.discount*10).toFixed(1)}折)</option>`).join("")}</select></div>
    </div>
    <div class="form-grid-2">
      <div class="form-row"><label>开卡首充金额（元）</label><input id="nmBalance" type="number" class="input" value="0" /></div>
      <div class="form-row"><label>收款方式</label><select id="nmPay" class="select"><option>微信支付</option><option>支付宝</option><option>现金</option></select></div>
    </div>
    <div class="form-row"><label>偏好备注（如力度、精油、茶水）</label><input id="nmRemark" class="input" placeholder="例：肩颈受力轻，偏爱艾草足浴" /></div>
  `, `
    <button class="btn btn-default" onclick="closeModal()">取消</button>
    <button class="btn btn-primary" onclick="submitNewMember()">确认开卡</button>
  `);
}

async function submitNewMember() {
  await api("/api/members", {
    method: "POST",
    body: JSON.stringify({
      name: document.getElementById("nmName").value,
      phone: document.getElementById("nmPhone").value,
      gender: document.getElementById("nmGender").value,
      level_id: document.getElementById("nmLevel").value,
      balance: document.getElementById("nmBalance").value,
      payment_method: document.getElementById("nmPay").value,
      remark: document.getElementById("nmRemark").value
    })
  });
  closeModal();
  toast("新增会员成功！");
  loadDashboard();
  if (state.activeTab === "members") loadMembers();
}

async function openRechargeModal(preMemberId = null) {
  await loadBaseData();
  showModal("会员储值充值", `
    <div class="form-row">
      <label>选择会员</label>
      <select id="rcMember" class="select">
        ${state.members.map(m => `<option value="${m.id}" ${preMemberId===m.id?'selected':''}>${m.name} (${m.phone}) · 余额 ¥${m.balance.toFixed(2)}</option>`).join("")}
      </select>
    </div>
    <div class="form-grid-2">
      <div class="form-row"><label>实收充值金额（元）</label><input id="rcAmount" type="number" class="input" value="1000" /></div>
      <div class="form-row"><label>赠送金额（元）</label><input id="rcBonus" type="number" class="input" value="150" /></div>
    </div>
    <div class="form-row">
      <label>支付方式</label>
      <select id="rcPay" class="select"><option>微信支付</option><option>支付宝</option><option>现金</option></select>
    </div>
    <div class="form-row"><label>备注</label><input id="rcRemark" class="input" placeholder="如：充1000送150活动" /></div>
  `, `
    <button class="btn btn-default" onclick="closeModal()">取消</button>
    <button class="btn btn-purple" onclick="submitRecharge()">确认充值</button>
  `);
}

async function submitRecharge() {
  const mid = document.getElementById("rcMember").value;
  await api(`/api/members/${mid}/recharge`, {
    method: "POST",
    body: JSON.stringify({
      amount: document.getElementById("rcAmount").value,
      bonus: document.getElementById("rcBonus").value,
      payment_method: document.getElementById("rcPay").value,
      remark: document.getElementById("rcRemark").value
    })
  });
  closeModal();
  toast("会员充值成功！");
  loadDashboard();
  if (state.activeTab === "members") loadMembers();
}

async function openQuickPayModal() {
  await loadBaseData();
  showModal("快速消费收银", `
    <div class="form-row">
      <label>会员（可选，留空为散客）</label>
      <select id="qpMember" class="select">
        <option value="">-- 散客消费 --</option>
        ${state.members.map(m => `<option value="${m.id}">${m.name} (${m.phone}) · 余额 ¥${m.balance.toFixed(2)}</option>`).join("")}
      </select>
    </div>
    <div class="form-grid-2">
      <div class="form-row"><label>消费金额（元）*</label><input id="qpAmount" type="number" class="input" placeholder="如：168" /></div>
      <div class="form-row"><label>支付方式</label><select id="qpPay" class="select"><option>微信支付</option><option>支付宝</option><option>会员余额</option><option>现金</option></select></div>
    </div>
    <div class="form-row">
      <label>服务技师（自动核算提成）</label>
      <select id="qpTech" class="select">
        <option value="">-- 不指定技师 --</option>
        ${state.technicians.map(t => `<option value="${t.id}">${t.code}号 ${t.name}</option>`).join("")}
      </select>
    </div>
    <div class="form-row"><label>消费说明</label><input id="qpRemark" class="input" value="快速足浴/按摩收银" /></div>
  `, `
    <button class="btn btn-default" onclick="closeModal()">取消</button>
    <button class="btn btn-primary" onclick="submitQuickPay()">确认收款</button>
  `);
}

function submitQuickPay() {
  const amt = parseFloat(document.getElementById("qpAmount").value || "0");
  if (!amt || amt <= 0) return toast("请输入大于0的消费金额");
  const mid = document.getElementById("qpMember").value;
  const member = mid ? state.members.find(m => String(m.id) === String(mid)) : null;
  const discount = member ? (member.discount || 1.0) : 1.0;
  const payable = Number((amt * discount).toFixed(2));
  const payload = {
    order_type: "快速消费",
    member: member,
    room_id: null,
    tech_id: document.getElementById("qpTech").value || null,
    payment_method: document.getElementById("qpPay").value || "微信支付",
    quick_amount: amt,
    remark: document.getElementById("qpRemark").value,
    item_details: [{ name: document.getElementById("qpRemark").value || "快速消费", qty: 1, subtotal: payable }],
    orig_total: amt,
    base_payable: payable
  };
  closeModal();
  if (member) {
    openMemberConfirmModal(payload);
  } else {
    openCashierModal(payload);
  }
}

async function openTimesConsumeModal() {
  await loadBaseData();
  const cards = [];
  state.members.forEach(m => {
    m.times_cards.forEach(tc => {
      cards.push({ ...tc, member_name: m.name, phone: m.phone });
    });
  });
  if (!cards.length) return toast("当前暂无有效计次卡，请先在会员管理中办理");

  showModal("会员计次划卡消费", `
    <div class="form-row">
      <label>选择会员计次卡</label>
      <select id="tcCard" class="select">
        ${cards.map(c => `<option value="${c.id}">${c.member_name} (${c.phone}) - ${c.card_name} [余 ${c.remaining_times} 次]</option>`).join("")}
      </select>
    </div>
    <div class="form-grid-2">
      <div class="form-row"><label>本次划扣次数</label><input id="tcCount" type="number" class="input" value="1" min="1" /></div>
      <div class="form-row">
        <label>服务技师</label>
        <select id="tcTech" class="select">
          <option value="">-- 不指定 --</option>
          ${state.technicians.map(t => `<option value="${t.id}">${t.code}号 ${t.name}</option>`).join("")}
        </select>
      </div>
    </div>
  `, `
    <button class="btn btn-default" onclick="closeModal()">取消</button>
    <button class="btn btn-blue" onclick="submitTimesConsume()">确认划卡</button>
  `);
}

async function submitTimesConsume() {
  const res = await api("/api/times_consume", {
    method: "POST",
    body: JSON.stringify({
      card_id: document.getElementById("tcCard").value,
      count: document.getElementById("tcCount").value,
      tech_id: document.getElementById("tcTech").value || null
    })
  });
  closeModal();
  toast(res.message);
  loadDashboard();
}

async function openBuyTimesCardModal() {
  await loadBaseData();
  showModal("为会员办理计次套餐卡", `
    <div class="form-row">
      <label>选择会员</label>
      <select id="btcMember" class="select">
        ${state.members.map(m => `<option value="${m.id}">${m.name} (${m.phone}) · 余额 ¥${m.balance.toFixed(2)}</option>`).join("")}
      </select>
    </div>
    <div class="form-row"><label>计次卡名称</label><input id="btcName" class="input" value="古法足浴10次尊享卡" /></div>
    <div class="form-grid-2">
      <div class="form-row"><label>包含次数</label><input id="btcTimes" type="number" class="input" value="10" /></div>
      <div class="form-row"><label>套餐售价（元）</label><input id="btcPrice" type="number" class="input" value="880" /></div>
    </div>
    <div class="form-row"><label>支付方式</label><select id="btcPay" class="select"><option>微信支付</option><option>支付宝</option><option>会员余额</option><option>现金</option></select></div>
  `, `
    <button class="btn btn-default" onclick="closeModal()">取消</button>
    <button class="btn btn-orange" onclick="submitBuyTimesCard()">确认办卡</button>
  `);
}

async function submitBuyTimesCard() {
  const mid = document.getElementById("btcMember").value;
  await api(`/api/members/${mid}/buy_times_card`, {
    method: "POST",
    body: JSON.stringify({
      card_name: document.getElementById("btcName").value,
      total_times: document.getElementById("btcTimes").value,
      price: document.getElementById("btcPrice").value,
      payment_method: document.getElementById("btcPay").value
    })
  });
  closeModal();
  toast("计次卡办理成功！");
  loadMembers();
  loadDashboard();
}

function openNewServiceModal() {
  showModal("新增 SPA / 足疗服务项目或商品", `
    <div class="form-row"><label>名称 *</label><input id="nsName" class="input" placeholder="如：艾草暖宫SPA(60分钟)" /></div>
    <div class="form-grid-2">
      <div class="form-row"><label>分类</label><select id="nsCat" class="select"><option>足疗养生</option><option>中式按摩</option><option>精油SPA</option><option>特色理疗</option><option>店内商品</option><option>茶水饮品</option></select></div>
      <div class="form-row"><label>类型</label><select id="nsType" class="select"><option>服务项目</option><option>零售商品</option></select></div>
    </div>
    <div class="form-grid-2">
      <div class="form-row"><label>门市价（元）</label><input id="nsPrice" type="number" class="input" value="168" /></div>
      <div class="form-row"><label>会员价（元）</label><input id="nsVipPrice" type="number" class="input" value="138" /></div>
    </div>
    <div class="form-grid-2">
      <div class="form-row"><label>技师提成（元）</label><input id="nsComm" type="number" class="input" value="45" /></div>
      <div class="form-row"><label>服务时长（分钟）</label><input id="nsDur" type="number" class="input" value="60" /></div>
    </div>
  `, `
    <button class="btn btn-default" onclick="closeModal()">取消</button>
    <button class="btn btn-primary" onclick="submitNewService()">确认保存</button>
  `);
}

async function submitNewService() {
  await api("/api/services", {
    method: "POST",
    body: JSON.stringify({
      name: document.getElementById("nsName").value,
      category: document.getElementById("nsCat").value,
      item_type: document.getElementById("nsType").value,
      price: document.getElementById("nsPrice").value,
      member_price: document.getElementById("nsVipPrice").value,
      commission: document.getElementById("nsComm").value,
      duration: document.getElementById("nsDur").value
    })
  });
  closeModal();
  toast("新增项目成功！");
  if (state.activeTab === "services") loadServices();
}

function openAddRoomModal() {
  showModal("新增包间", `
    <div class="form-row"><label>包间名称</label><input id="arName" class="input" placeholder="如：清风阁(108)" /></div>
    <div class="form-row"><label>房型</label><input id="arType" class="input" value="双人足浴雅间" /></div>
  `, `<button class="btn btn-default" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="submitAddRoom()">保存</button>`);
}

async function submitAddRoom() {
  await api("/api/rooms", { method: "POST", body: JSON.stringify({ name: document.getElementById("arName").value, room_type: document.getElementById("arType").value }) });
  closeModal(); loadRoomsAndTechs(); toast("新增包间成功");
}

function openAddTechModal() {
  showModal("新增技师", `
    <div class="form-grid-2">
      <div class="form-row"><label>工号</label><input id="atCode" class="input" placeholder="如：12" /></div>
      <div class="form-row"><label>姓名</label><input id="atName" class="input" /></div>
    </div>
    <div class="form-grid-2">
      <div class="form-row"><label>性别</label><select id="atGender" class="select"><option>女</option><option>男</option></select></div>
      <div class="form-row"><label>电话</label><input id="atPhone" class="input" /></div>
    </div>
    <div class="form-row"><label>擅长项目</label><input id="atSpec" class="input" value="足疗 / 精油SPA" /></div>
  `, `<button class="btn btn-default" onclick="closeModal()">取消</button><button class="btn btn-primary" onclick="submitAddTech()">保存</button>`);
}

async function submitAddTech() {
  await api("/api/technicians", {
    method: "POST",
    body: JSON.stringify({
      code: document.getElementById("atCode").value,
      name: document.getElementById("atName").value,
      gender: document.getElementById("atGender").value,
      phone: document.getElementById("atPhone").value,
      specialty: document.getElementById("atSpec").value
    })
  });
  closeModal(); loadRoomsAndTechs(); toast("新增技师成功");
}

function updateExpenseDayOptions(selectedDay = null) {
  const yearEl = document.getElementById("exYear");
  const monthEl = document.getElementById("exMonth");
  const dayEl = document.getElementById("exDay");
  if (!yearEl || !monthEl || !dayEl) return;
  const y = parseInt(yearEl.value, 10);
  const m = parseInt(monthEl.value, 10);
  const maxDay = new Date(y, m, 0).getDate();
  const prevDay = selectedDay !== null ? selectedDay : parseInt(dayEl.value || "1", 10);
  const targetDay = Math.min(prevDay, maxDay);
  let opts = "";
  for (let d = 1; d <= maxDay; d++) {
    opts += `<option value="${d}" ${d === targetDay ? "selected" : ""}>${d}日</option>`;
  }
  dayEl.innerHTML = opts;
}

function openAddExpenseModal() {
  const now = new Date();
  const curY = now.getFullYear();
  const curM = now.getMonth() + 1;
  const curD = now.getDate();

  let yearOpts = "";
  for (let y = curY - 5; y <= curY + 2; y++) {
    yearOpts += `<option value="${y}" ${y === curY ? "selected" : ""}>${y}年</option>`;
  }
  let monthOpts = "";
  for (let m = 1; m <= 12; m++) {
    monthOpts += `<option value="${m}" ${m === curM ? "selected" : ""}>${m}月</option>`;
  }

  const categories = [
    "精油相关采购",
    "布草",
    "布草洗涤费用",
    "房租",
    "水费",
    "电费",
    "茶水饮料水果小吃",
    "员工工资",
    "员工餐",
    "按摩师保底/提成发放",
    "其他杂费"
  ];
  const catOpts = categories.map(c => `<option value="${c}">${c}</option>`).join("");

  showModal("登记门店日常支出", `
    <div class="form-grid-2">
      <div class="form-row"><label>支出类目</label><select id="exCat" class="select">${catOpts}</select></div>
      <div class="form-row"><label>支出金额（元）</label><input id="exAmt" type="number" class="input" placeholder="请输入金额" /></div>
    </div>
    <div class="form-row">
      <label>费用发生时间</label>
      <div style="display:grid;grid-template-columns:1.2fr 1fr 1fr;gap:8px;">
        <select id="exYear" class="select" onchange="updateExpenseDayOptions()">${yearOpts}</select>
        <select id="exMonth" class="select" onchange="updateExpenseDayOptions()">${monthOpts}</select>
        <select id="exDay" class="select"></select>
      </div>
    </div>
    <div class="form-row"><label>备注说明</label><input id="exRemark" class="input" placeholder="支出明细说明" /></div>
  `, `<button class="btn btn-default" onclick="closeModal()">取消</button><button class="btn btn-danger" onclick="submitAddExpense()">确认登记</button>`);

  updateExpenseDayOptions(curD);
}

async function submitAddExpense() {
  const y = document.getElementById("exYear").value;
  const m = String(document.getElementById("exMonth").value).padStart(2, "0");
  const d = String(document.getElementById("exDay").value).padStart(2, "0");
  const expenseDate = `${y}-${m}-${d}`;

  await api("/api/expenses", {
    method: "POST",
    body: JSON.stringify({
      category: document.getElementById("exCat").value,
      amount: document.getElementById("exAmt").value,
      expense_date: expenseDate,
      remark: document.getElementById("exRemark").value
    })
  });
  closeModal(); loadExpenses(); toast("支出登记成功");
}

function openAddCampaignModal() {
  showModal("新建会员营销活动", `
    <div class="form-row"><label>活动标题</label><input id="mcTitle" class="input" placeholder="如：冬日暖身充2000送350" /></div>
    <div class="form-row"><label>活动类型</label><select id="mcType" class="select"><option>充值满赠</option><option>计次套餐</option><option>优惠券</option></select></div>
    <div class="form-row"><label>规则说明</label><input id="mcDesc" class="input" placeholder="详细说明赠送条件或适用项目" /></div>
  `, `<button class="btn btn-default" onclick="closeModal()">取消</button><button class="btn btn-purple" onclick="submitAddCampaign()">保存发布</button>`);
}

async function submitAddCampaign() {
  await api("/api/marketing", {
    method: "POST",
    body: JSON.stringify({
      title: document.getElementById("mcTitle").value,
      campaign_type: document.getElementById("mcType").value,
      rule_desc: document.getElementById("mcDesc").value
    })
  });
  closeModal(); loadMarketing(); toast("营销活动已创建");
}

async function openShiftModal() {
  const res = await api("/api/shift");
  const p = res.preview;
  showModal("收银员交班对账单（今日汇总）", `
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px;">
      <div class="kpi-box"><div class="kpi-label">微信收款</div><div style="font-size:18px;font-weight:700;color:#13b363;">¥${p.wechat_total.toFixed(2)}</div></div>
      <div class="kpi-box"><div class="kpi-label">支付宝收款</div><div style="font-size:18px;font-weight:700;color:#3aa9e8;">¥${p.alipay_total.toFixed(2)}</div></div>
      <div class="kpi-box"><div class="kpi-label">现金收款</div><div style="font-size:18px;font-weight:700;color:#f5a623;">¥${p.cash_total.toFixed(2)}</div></div>
      <div class="kpi-box"><div class="kpi-label">会员余额扣款</div><div style="font-size:18px;font-weight:700;color:#8465e8;">¥${p.balance_deduct.toFixed(2)}</div></div>
    </div>
    <div style="font-size:13px;margin-bottom:12px;color:#555;">
      今日总单数：<b>${p.order_count}</b> 笔 &nbsp;|&nbsp; 今日会员充值：<b>¥${p.recharge_total.toFixed(2)}</b> &nbsp;|&nbsp; 撤单退款：<b>¥${p.refund_total.toFixed(2)}</b>
    </div>
    <div class="form-row"><label>交班备注</label><input id="shiftRemark" class="input" placeholder="如：备用金500元已核对无误" /></div>
  `, `
    <button class="btn btn-default" onclick="closeModal()">关闭</button>
    <button class="btn btn-primary" onclick="submitShift()">确认交班存档</button>
  `);
}

async function submitShift() {
  await api("/api/shift", { method: "POST", body: JSON.stringify({ remark: document.getElementById("shiftRemark").value }) });
  closeModal();
  toast("交班对账单已存档！");
}

function openNoticeModal() {
  showModal("门店消息提醒", `
    <ul style="padding-left:18px;line-height:2;font-size:13px;color:#444;">
      <li>兰亭轩(102) 当前正在服务中，预计剩余 25 分钟下钟。</li>
      <li>云水间(106) 状态为「待清理」，请通知保洁更换一次性床单。</li>
      <li>草本艾灸足浴包库存充足（85盒），建议推销给足疗会员。</li>
    </ul>
  `, `<button class="btn btn-primary" onclick="closeModal()">知道了</button>`);
}

// ==================== 初始化 ====================
document.addEventListener("DOMContentLoaded", () => {
  renderTabs();
  loadDashboard();

  document.querySelectorAll(".menu-item").forEach(item => {
    item.onclick = () => openTab(item.dataset.tab, item.dataset.title);
  });

  document.getElementById("posMemberSearch").addEventListener("keyup", e => {
    if (e.key === "Enter") searchPosMember();
  });

  setInterval(() => {
    const d = new Date();
    document.getElementById("clockText").textContent =
      String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }, 1000);

  window.addEventListener("resize", () => {
    if (state.activeTab === "dashboard") drawTrendChart();
    if (state.activeTab === "expenses") drawExpenseCurveChart();
  });
});


// ==================== 收银台确认弹窗逻辑 ====================
const cashierState = {
  open: false,
  payload: null,
  payment_method: "微信支付",
  receivable: 0,
  extra_discount: 0,
  rounding: 0,
  received: 0,
  change: 0,
  firstKeyPress: true
};

const PAY_SHORT_MAP = {
  "会员余额": "余额",
  "现金": "现金",
  "积分抵扣": "积分",
  "银联": "银联",
  "扫码支付": "扫码",
  "微信支付": "微信",
  "支付宝": "支付宝",
  "其他": "其他"
};

function openCashierModal(payload) {
  cashierState.open = true;
  cashierState.payload = payload;
  cashierState.firstKeyPress = true;

  const m = payload.member;
  document.getElementById("csAvatar").textContent = m ? m.name.slice(0, 1) : "散";
  document.getElementById("csMemberName").textContent = m ? `${m.name} (${m.level_name || "会员"})` : "散客";
  document.getElementById("csMemberBalance").textContent = m ? Number(m.balance || 0).toFixed(2) : "0.00";
  document.getElementById("csMemberPoints").textContent = m ? Number(m.points || 0).toFixed(2) : "0.00";

  // 重置优惠与抹零
  document.getElementById("csCouponSelect").value = "0";
  document.getElementById("csActivitySelect").value = "none";
  document.getElementById("csRoundingInput").value = "0.00";

  // 散客禁用余额和积分
  document.querySelectorAll("#csPayGrid .pay-tile").forEach(tile => {
    const p = tile.dataset.pay;
    const disabled = !m && (p === "会员余额" || p === "积分抵扣");
    tile.classList.toggle("disabled", disabled);
  });

  let defaultPay = payload.payment_method || "微信支付";
  if (!m && (defaultPay === "会员余额" || defaultPay === "积分抵扣")) {
    defaultPay = "微信支付";
  }
  selectCashierPay(defaultPay, true);
  recalcCashier(true);

  document.getElementById("cashierModalMask").classList.add("show");
}

function closeCashierModal() {
  cashierState.open = false;
  document.getElementById("cashierModalMask").classList.remove("show");
}

function selectCashierPay(method, silent = false) {
  const m = cashierState.payload ? cashierState.payload.member : null;
  if (!m && (method === "会员余额" || method === "积分抵扣")) {
    if (!silent) toast("散客无法使用余额或积分支付");
    return;
  }
  cashierState.payment_method = method;
  document.querySelectorAll("#csPayGrid .pay-tile").forEach(t => {
    t.classList.toggle("active", t.dataset.pay === method);
  });
  document.getElementById("csSelectedPayLabel").textContent = PAY_SHORT_MAP[method] || method;
}

function recalcCashier(resetReceived = true) {
  const p = cashierState.payload;
  if (!p) return;

  const orig = Number(p.orig_total || 0);
  const basePayable = Number(p.base_payable || 0);
  const itemPromo = Math.max(0, orig - basePayable);

  const couponVal = parseFloat(document.getElementById("csCouponSelect").value || "0") || 0;
  const actVal = document.getElementById("csActivitySelect").value;
  let actDiscount = 0;
  if (actVal === "pct95") actDiscount = basePayable * 0.05;
  else if (actVal === "pct90") actDiscount = basePayable * 0.10;
  else if (actVal === "sub30" && basePayable >= 200) actDiscount = 30;
  else if (actVal === "sub80" && basePayable >= 500) actDiscount = 80;

  const extraDiscount = Number((couponVal + actDiscount).toFixed(2));
  const totalDiscount = Number((itemPromo + extraDiscount).toFixed(2));
  const rounding = Math.max(0, parseFloat(document.getElementById("csRoundingInput").value || "0") || 0);
  const receivable = Math.max(0, Number((orig - totalDiscount - rounding).toFixed(2)));

  cashierState.extra_discount = extraDiscount;
  cashierState.rounding = rounding;
  cashierState.receivable = receivable;

  document.getElementById("csOrderAmount").textContent = orig.toFixed(2);
  document.getElementById("csDiscountAmount").textContent = totalDiscount.toFixed(2);
  document.getElementById("csItemPromoText").textContent = `商品优惠: ${itemPromo.toFixed(2)}`;
  document.getElementById("csReceivable").textContent = receivable.toFixed(2);

  if (resetReceived) {
    cashierState.received = receivable;
    cashierState.firstKeyPress = true;
    document.getElementById("csReceivedInput").value = receivable % 1 === 0 ? String(receivable) : receivable.toFixed(2);
  }
  updateCashierChange();
}

function autoRoundCashier() {
  const p = cashierState.payload;
  if (!p) return;
  document.getElementById("csRoundingInput").value = "0.00";
  recalcCashier(false);
  const rec = cashierState.receivable;
  const floored = Math.floor(rec / 10) * 10;
  const diff = rec > 10 ? Number((rec - floored).toFixed(2)) : Number((rec - Math.floor(rec)).toFixed(2));
  document.getElementById("csRoundingInput").value = diff.toFixed(2);
  recalcCashier(true);
}

function updateCashierChange() {
  const val = parseFloat(document.getElementById("csReceivedInput").value || "0") || 0;
  cashierState.received = val;
  const change = Math.max(0, Number((val - cashierState.receivable).toFixed(2)));
  cashierState.change = change;
  document.getElementById("csChange").textContent = change.toFixed(2);
}

function onCashierInputManual() {
  cashierState.firstKeyPress = false;
  updateCashierChange();
}

function cashierKey(key) {
  const inp = document.getElementById("csReceivedInput");
  if (key === "clear") {
    inp.value = "0";
    cashierState.firstKeyPress = true;
    updateCashierChange();
    return;
  }
  let cur = inp.value || "";
  if (cashierState.firstKeyPress) {
    cur = key === "." ? "0." : key;
    cashierState.firstKeyPress = false;
  } else {
    if (key === "." && cur.includes(".")) return;
    if (cur === "0" && key !== ".") cur = key;
    else cur += key;
  }
  inp.value = cur;
  updateCashierChange();
}

function cashierDenom(amount) {
  const inp = document.getElementById("csReceivedInput");
  if (cashierState.firstKeyPress) {
    inp.value = String(amount);
    cashierState.firstKeyPress = false;
  } else {
    const cur = parseFloat(inp.value || "0") || 0;
    inp.value = String(Number((cur + amount).toFixed(2)));
  }
  updateCashierChange();
}

async function confirmCashierCheckout() {
  const p = cashierState.payload;
  if (!p) return;
  if (cashierState.received + 0.001 < cashierState.receivable) {
    return toast(`实收金额不能小于应收金额（¥${cashierState.receivable.toFixed(2)}）`);
  }

  const couponSel = document.getElementById("csCouponSelect");
  const couponName = couponSel.options[couponSel.selectedIndex].dataset.name || "";
  const actSel = document.getElementById("csActivitySelect");
  const activityName = actSel.options[actSel.selectedIndex].dataset.name || "";

  const body = {
    order_type: p.order_type,
    member_id: p.member ? p.member.id : null,
    room_id: p.room_id,
    tech_id: p.tech_id,
    payment_method: cashierState.payment_method,
    items: p.items || [],
    quick_amount: p.quick_amount || 0,
    remark: p.remark || "",
    extra_discount: cashierState.extra_discount,
    rounding_amount: cashierState.rounding,
    coupon_name: couponName,
    activity_name: activityName,
    received_amount: cashierState.received,
    change_amount: cashierState.change
  };

  const res = await api("/api/checkout", {
    method: "POST",
    body: JSON.stringify(body)
  });

  closeCashierModal();
  toast(`记账成功！实收 ¥${res.paid_amount.toFixed(2)}` + (cashierState.change > 0 ? `，找零 ¥${cashierState.change.toFixed(2)}` : ""));

  if (p.order_type === "商品消费") {
    clearPosCart();
    if (state.posMember) {
      const refreshed = await api("/api/members?q=" + encodeURIComponent(state.posMember.card_no));
      if (refreshed.length) {
        state.posMember = refreshed[0];
        document.getElementById("posMemberInfo").innerHTML = `
          已刷卡：<b>${state.posMember.name}</b> (${state.posMember.card_no}) ·
          <span class="badge badge-green">${state.posMember.level_name}</span> ·
          余额 <b style="color:#e55343;">¥${state.posMember.balance.toFixed(2)}</b>
        `;
      }
    }
    loadOrders();
  }
  loadDashboard();
}

// 收银台键盘快捷键支持 (Esc / Enter / C X J Y S W Z Q)
document.addEventListener("keydown", (e) => {
  if (!cashierState.open) return;
  if (e.key === "Escape") {
    e.preventDefault();
    closeCashierModal();
    return;
  }
  if (e.key === "Enter") {
    e.preventDefault();
    confirmCashierCheckout();
    return;
  }
  if (document.activeElement && ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) {
    return;
  }
  const map = {
    c: "会员余额", x: "现金", j: "积分抵扣", y: "银联",
    s: "扫码支付", w: "微信支付", z: "支付宝", q: "其他"
  };
  const k = e.key.toLowerCase();
  if (map[k]) {
    e.preventDefault();
    selectCashierPay(map[k]);
  }
});


// ==================== 会员消费确认弹窗逻辑 ====================
let _pendingMemberPayload = null;

function openMemberConfirmModal(payload) {
  _pendingMemberPayload = payload;
  const m = payload.member;
  const tech = payload.tech_id
    ? state.technicians.find(t => String(t.id) === String(payload.tech_id))
    : null;
  const techText = tech ? `${tech.code}号 ${tech.name}` : "未指定技师";
  const room = payload.room_id
    ? state.rooms.find(r => String(r.id) === String(payload.room_id))
    : null;
  const roomText = room ? room.name : "未指定包间";

  const spendAmount = Number(payload.base_payable || 0);
  const balanceBefore = Number(m.balance || 0);
  const itemsHtml = (payload.item_details || []).map(it => `
    <div class="mc-item-line">
      <span>${it.name} × ${it.qty}</span>
      <b>¥${Number(it.subtotal).toFixed(2)}</b>
    </div>
  `).join("");

  const bodyHtml = `
    <div class="mc-card">
      <div class="mc-row">
        <span class="mc-label">会员姓名</span>
        <span class="mc-val">${m.name} <span class="badge badge-green" style="margin-left:4px;">${m.level_name || "会员"}</span></span>
      </div>
      <div class="mc-row">
        <span class="mc-label">消费前余额</span>
        <span class="mc-val" style="color:#1c88d6;">¥${balanceBefore.toFixed(2)}</span>
      </div>
      <div class="mc-row">
        <span class="mc-label">服务技师</span>
        <span class="mc-val">${techText}</span>
      </div>
      <div class="mc-row">
        <span class="mc-label">服务包间</span>
        <span class="mc-val">${roomText}</span>
      </div>
      <div class="mc-row">
        <span class="mc-label">支付方式</span>
        <span class="mc-val">${payload.payment_method}</span>
      </div>
    </div>

    <div style="font-size:12px;color:#6b7687;margin-bottom:4px;font-weight:500;">本次消费项目：</div>
    <div class="mc-items-box">${itemsHtml}</div>

    <div class="mc-highlight">
      <span style="font-size:14px;font-weight:600;color:#2f6b47;">本次消费金额</span>
      <span class="mc-spend">¥${spendAmount.toFixed(2)}</span>
    </div>
  `;

  showModal("会员消费确认", bodyHtml, `
    <button class="btn btn-default" onclick="closeModal()">取消</button>
    <button class="btn btn-primary" onclick="confirmMemberCheckout()">确认结账</button>
  `);
}

async function confirmMemberCheckout() {
  const p = _pendingMemberPayload;
  if (!p) return;

  const res = await api("/api/checkout", {
    method: "POST",
    body: JSON.stringify({
      order_type: p.order_type,
      member_id: p.member.id,
      room_id: p.room_id,
      tech_id: p.tech_id,
      payment_method: p.payment_method,
      items: p.items || [],
      quick_amount: p.quick_amount || 0,
      remark: p.remark || ""
    })
  });

  closeModal();
  _pendingMemberPayload = null;
  toast(`记账成功！本次消费 ¥${res.paid_amount.toFixed(2)}`);

  if (p.order_type === "商品消费") {
    clearPosCart();
    if (state.posMember) {
      const refreshed = await api("/api/members?q=" + encodeURIComponent(state.posMember.card_no));
      if (refreshed.length) {
        state.posMember = refreshed[0];
        document.getElementById("posMemberInfo").innerHTML = `
          已刷卡：<b>${state.posMember.name}</b> (${state.posMember.card_no}) ·
          <span class="badge badge-green">${state.posMember.level_name}</span> ·
          余额 <b style="color:#e55343;">¥${state.posMember.balance.toFixed(2)}</b>
        `;
      }
    }
    loadOrders();
  }
  loadDashboard();
}
