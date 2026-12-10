// 弹窗逻辑：列出所有标签页，支持搜索、切换、去重、排序、批量关闭。

const listEl = document.getElementById('list');
const searchEl = document.getElementById('search');
const statsEl = document.getElementById('stats');

let allTabs = [];
let currentTabId = null;
let currentWindowId = null;
let query = '';

/* ---------- 渲染 ---------- */

function domainOf(tab) {
  try {
    return new URL(tab.url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function fallbackColor(text) {
  let hash = 0;
  for (const ch of text) hash = (hash * 31 + ch.codePointAt(0)) >>> 0;
  return `hsl(${hash % 360} 45% 45%)`;
}

function rowFor(tab) {
  const row = document.createElement('div');
  row.className = 'tab-row' + (tab.id === currentTabId ? ' active' : '');
  row.dataset.id = tab.id;

  const dom = domainOf(tab);
  const fav = document.createElement('div');
  fav.className = 'favicon';
  const letter = document.createElement('span');
  letter.textContent = (dom || '?').charAt(0).toUpperCase();
  letter.style.background = fallbackColor(dom || '?');
  fav.appendChild(letter);
  if (tab.favIconUrl) {
    const img = document.createElement('img');
    img.src = tab.favIconUrl;
    img.onerror = () => img.remove(); // 加载失败就露出字母底
    fav.appendChild(img);
  }

  const meta = document.createElement('div');
  meta.className = 'meta';
  const title = document.createElement('div');
  title.className = 'title';
  title.textContent = tab.title || tab.url || '无标题';
  const url = document.createElement('div');
  url.className = 'url';
  url.textContent = dom || tab.url || '';
  meta.append(title, url);

  const close = document.createElement('button');
  close.className = 'close';
  close.title = '关闭这个标签页';
  close.textContent = '✕';

  row.append(fav, meta, close);
  return row;
}

function render() {
  listEl.textContent = '';
  const q = query.trim().toLowerCase();
  const shown = allTabs.filter(
    (t) =>
      !q ||
      (t.title || '').toLowerCase().includes(q) ||
      (t.url || '').toLowerCase().includes(q)
  );

  if (!shown.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = allTabs.length ? '没有匹配的标签页' : '没有打开的标签页';
    listEl.appendChild(empty);
    return;
  }

  let winNo = 0;
  let lastWin = null;
  for (const tab of shown) {
    if (tab.windowId !== lastWin) {
      lastWin = tab.windowId;
      winNo += 1;
      const head = document.createElement('div');
      head.className = 'window-head';
      head.textContent = `窗口 ${winNo}${tab.windowId === currentWindowId ? ' · 当前' : ''}`;
      listEl.appendChild(head);
    }
    listEl.appendChild(rowFor(tab));
  }
}

function updateStats() {
  const wins = new Set(allTabs.map((t) => t.windowId)).size;
  statsEl.textContent = `${wins} 个窗口 · ${allTabs.length} 个标签页`;
}

/* ---------- 数据 ---------- */

async function refresh() {
  const [tabs, active] = await Promise.all([
    chrome.tabs.query({}),
    chrome.tabs.query({ active: true, currentWindow: true }),
  ]);
  allTabs = tabs;
  currentTabId = active[0]?.id ?? null;
  currentWindowId = active[0]?.windowId ?? null;
  render();
  updateStats();
}

// 标签页有任何变化就自动刷新（防抖）
let timer = null;
function scheduleRefresh() {
  clearTimeout(timer);
  timer = setTimeout(refresh, 100);
}
for (const ev of ['onCreated', 'onRemoved', 'onUpdated', 'onMoved', 'onAttached', 'onDetached']) {
  chrome.tabs[ev].addListener(scheduleRefresh);
}

/* ---------- 交互 ---------- */

listEl.addEventListener('click', async (e) => {
  const row = e.target.closest('.tab-row');
  if (!row) return;
  const id = Number(row.dataset.id);

  if (e.target.closest('.close')) {
    await chrome.tabs.remove(id); // onRemoved 事件会触发刷新
    return;
  }

  const tab = allTabs.find((t) => t.id === id);
  if (!tab) return;
  await chrome.tabs.update(id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
  window.close(); // 切换过去之后收起弹窗
});

searchEl.addEventListener('input', () => {
  query = searchEl.value;
  render();
});

/* ---------- 批量操作 ---------- */

// 去重：同一个网址（忽略 #hash 和结尾斜杠）只保留最早打开的那个
function normalizeUrl(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return ''; // 只对普通网页去重
    u.hash = '';
    const s = u.href;
    return s.length > 1 && s.endsWith('/') ? s.slice(0, -1) : s;
  } catch {
    return '';
  }
}

document.getElementById('dedupe').addEventListener('click', async () => {
  const keep = new Map(); // 网址 -> 最早打开的那个标签
  for (const tab of allTabs) {
    const key = normalizeUrl(tab.url);
    if (!key) continue;
    if (!keep.has(key) || tab.id < keep.get(key).id) keep.set(key, tab);
  }
  const dupes = allTabs
    .filter((t) => normalizeUrl(t.url) && t.id !== keep.get(normalizeUrl(t.url)).id)
    .map((t) => t.id);
  if (dupes.length) await chrome.tabs.remove(dupes);
});

// 排序：每个窗口内按网址排序（固定标签排最前，Chrome 要求固定标签必须在前面）
document.getElementById('sort').addEventListener('click', async () => {
  const windows = new Map();
  for (const tab of allTabs) {
    if (!windows.has(tab.windowId)) windows.set(tab.windowId, []);
    windows.get(tab.windowId).push(tab);
  }
  const key = (t) => (t.url || '').toLowerCase();
  for (const [windowId, tabs] of windows) {
    const ordered = [
      ...tabs.filter((t) => t.pinned).sort((a, b) => key(a).localeCompare(key(b))),
      ...tabs.filter((t) => !t.pinned).sort((a, b) => key(a).localeCompare(key(b))),
    ];
    for (let i = 0; i < ordered.length; i++) {
      try {
        await chrome.tabs.move(ordered[i].id, { windowId, index: i });
      } catch {
        // 标签可能在排序过程中被关掉了，忽略
      }
    }
  }
});

// 关闭其他：保留当前页和固定的标签页
document.getElementById('close-others').addEventListener('click', async () => {
  const others = allTabs
    .filter((t) => t.id !== currentTabId && !t.pinned)
    .map((t) => t.id);
  if (others.length && confirm(`确定关闭其他 ${others.length} 个标签页吗？`)) {
    await chrome.tabs.remove(others);
  }
});

refresh();
searchEl.focus();
