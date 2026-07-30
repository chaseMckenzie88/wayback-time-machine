const MONTH_NAMES = ["January","February","March","April","May","June","July","August","September","October","November","December"];

const statusEl = document.getElementById("status");
const siteLabel = document.getElementById("siteLabel");
const calendarWrap = document.getElementById("calendarWrap");
const yearSelect = document.getElementById("yearSelect");
const monthLabel = document.getElementById("monthLabel");
const dayGrid = document.getElementById("dayGrid");
const prevMonthBtn = document.getElementById("prevMonth");
const nextMonthBtn = document.getElementById("nextMonth");
const snapshotCount = document.getElementById("snapshotCount");

let pageUrl = null;
let snapshotDays = new Set();   // "YYYYMMDD" strings, one entry per day that has a capture
let years = [];                  // sorted ascending list of years with at least one snapshot
let viewYear = null;
let viewMonth = null;            // 0-11

function setStatus(msg, isError, onRetry) {
  statusEl.hidden = false;
  statusEl.innerHTML = "";
  statusEl.className = isError ? "error" : "";
  statusEl.appendChild(document.createTextNode(msg));
  if (onRetry) {
    const btn = document.createElement("button");
    btn.textContent = "Retry";
    btn.style.cssText = "display:block;margin:10px auto 0;padding:5px 14px;font-size:12px;border-radius:6px;border:1px solid var(--border);background:var(--panel);color:var(--text);cursor:pointer;";
    btn.addEventListener("click", onRetry);
    statusEl.appendChild(btn);
  }
  calendarWrap.hidden = true;
}

function isArchivableUrl(url) {
  return /^https?:\/\//i.test(url);
}

async function init() {
  let tabs;
  try {
    tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  } catch (e) {
    console.error("Wayback Time Machine: tabs.query failed", e);
    setStatus("Couldn't read the current tab.", true, init);
    return;
  }
  const tab = tabs && tabs[0];
  if (!tab || !tab.url || !isArchivableUrl(tab.url)) {
    siteLabel.textContent = "No page to archive";
    setStatus("Open a regular website (http/https) first.", true);
    return;
  }

  pageUrl = tab.url;
  siteLabel.textContent = pageUrl;
  setStatus("Looking up snapshots… (can take a few seconds on busy sites)", false);

  try {
    await loadSnapshots(pageUrl);
  } catch (e) {
    console.error("Wayback Time Machine: CDX lookup failed", e);
    const msg = e && e.name === "AbortError"
      ? "archive.org is responding slowly and timed out."
      : "Couldn't reach the Wayback Machine. Check your connection.";
    setStatus(msg, true, init);
    return;
  }

  if (snapshotDays.size === 0) {
    setStatus("No archived snapshots found for this exact page.", false, init);
    return;
  }

  statusEl.hidden = true;
  calendarWrap.hidden = false;
  buildYearOptions();
  const latestDay = [...snapshotDays].sort().pop();
  viewYear = parseInt(latestDay.slice(0, 4), 10);
  viewMonth = parseInt(latestDay.slice(4, 6), 10) - 1;
  yearSelect.value = String(viewYear);
  renderMonth();
}

async function loadSnapshots(url) {
  const api = "https://web.archive.org/cdx/search/cdx?url=" +
    encodeURIComponent(url) +
    "&output=json&fl=timestamp&filter=statuscode:200&collapse=timestamp:8&limit=10000";

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);
  let res;
  try {
    res = await fetch(api, { signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
  if (!res.ok) throw new Error("cdx request failed: " + res.status);
  const rows = await res.json();
  snapshotDays = new Set();
  years = [];
  if (Array.isArray(rows) && rows.length > 1) {
    for (let i = 1; i < rows.length; i++) {
      const ts = rows[i][0];
      if (ts && ts.length >= 8) {
        const day = ts.slice(0, 8);
        snapshotDays.add(day);
      }
    }
  }
  const yearSet = new Set([...snapshotDays].map(d => d.slice(0, 4)));
  years = [...yearSet].map(Number).sort((a, b) => a - b);
}

function buildYearOptions() {
  yearSelect.innerHTML = "";
  for (const y of years) {
    const opt = document.createElement("option");
    opt.value = String(y);
    opt.textContent = String(y);
    yearSelect.appendChild(opt);
  }
}

function daysWithSnapshotInMonth(year, month) {
  const prefix = String(year) + String(month + 1).padStart(2, "0");
  const set = new Set();
  for (const d of snapshotDays) {
    if (d.slice(0, 6) === prefix) set.add(parseInt(d.slice(6, 8), 10));
  }
  return set;
}

function renderMonth() {
  monthLabel.textContent = MONTH_NAMES[viewMonth];
  yearSelect.value = String(viewYear);

  const minYear = years[0], maxYear = years[years.length - 1];
  prevMonthBtn.disabled = (viewYear === minYear && viewMonth === 0);
  nextMonthBtn.disabled = (viewYear === maxYear && viewMonth === 11);

  const hitDays = daysWithSnapshotInMonth(viewYear, viewMonth);
  snapshotCount.textContent = hitDays.size + (hitDays.size === 1 ? " snapshot this month" : " snapshots this month");

  dayGrid.innerHTML = "";
  const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
  const totalDays = new Date(viewYear, viewMonth + 1, 0).getDate();

  const today = new Date();
  const isCurrentMonth = today.getFullYear() === viewYear && today.getMonth() === viewMonth;

  for (let i = 0; i < firstWeekday; i++) {
    const blank = document.createElement("div");
    blank.className = "day empty";
    dayGrid.appendChild(blank);
  }

  for (let d = 1; d <= totalDays; d++) {
    const cell = document.createElement("div");
    cell.className = "day";
    cell.textContent = String(d);
    if (hitDays.has(d)) {
      cell.classList.add("has");
      cell.title = "Open snapshot from " + MONTH_NAMES[viewMonth] + " " + d + ", " + viewYear;
      cell.addEventListener("click", () => openSnapshot(viewYear, viewMonth, d));
    }
    if (isCurrentMonth && today.getDate() === d) {
      cell.classList.add("today");
    }
    dayGrid.appendChild(cell);
  }
}

function openSnapshot(year, month, day) {
  const ts = String(year) +
    String(month + 1).padStart(2, "0") +
    String(day).padStart(2, "0") +
    "120000";
  const waybackUrl = "https://web.archive.org/web/" + ts + "/" + pageUrl;
  chrome.tabs.create({ url: waybackUrl });
}

prevMonthBtn.addEventListener("click", () => {
  viewMonth--;
  if (viewMonth < 0) { viewMonth = 11; viewYear--; }
  renderMonth();
});

nextMonthBtn.addEventListener("click", () => {
  viewMonth++;
  if (viewMonth > 11) { viewMonth = 0; viewYear++; }
  renderMonth();
});

yearSelect.addEventListener("change", () => {
  viewYear = parseInt(yearSelect.value, 10);
  renderMonth();
});

init();
