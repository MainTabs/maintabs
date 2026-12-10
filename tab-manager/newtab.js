// 起始页逻辑：大时钟、搜索（联想词）、日历、常用网站、应用网格、Dock、壁纸。
// 数据存在 chrome.storage.local；直接双击预览页面时退回 localStorage。

'use strict';

/* ---------- 基础工具 ---------- */

const $ = (sel, root = document) => root.querySelector(sel);

function el(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}

let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------- 存储层 ---------- */

const hasChrome = typeof chrome !== 'undefined' && !!(chrome.storage && chrome.storage.local);
const store = {
  async load() {
    if (hasChrome) return (await chrome.storage.local.get('itab'))['itab'] ?? null;
    try { return JSON.parse(localStorage.getItem('itab')) || null; } catch { return null; }
  },
  async save(data) {
    if (hasChrome) await chrome.storage.local.set({ itab: data });
    else localStorage.setItem('itab', JSON.stringify(data));
  },
};
// options: {silent} — silent=true 表示本次变更不需要云同步（壁纸/引擎/主题/zen 等非标签数据）
const save = (opts = {}) => {
  // 只有「标签/常用/Dock 数据」变化才同步云端（未登录/无令牌时 syncUserFile 自动跳过）；
  // 壁纸、搜索引擎、深色模式、专注模式等偏好类变更走 save({silent:true})，不碰仓库。
  if (!opts.silent) syncUserFile();
  return store.save(state);
};

/* ---------- 搜索引擎 ---------- */

const ENGINES = {
  baidu: {
    name: '百度', color: '#2932e1',
    url: 'https://www.baidu.com/s?wd=%s',
    sug: (q) => `https://www.baidu.com/sugrec?prod=pc&wd=${encodeURIComponent(q)}`,
    parse: (j) => (j.g || []).map((x) => x.q).filter(Boolean),
  },
  bing: {
    name: '必应', color: '#008373',
    url: 'https://www.bing.com/search?q=%s',
    sug: (q) => `https://api.bing.com/osjson.aspx?query=${encodeURIComponent(q)}`,
    parse: (j) => (Array.isArray(j) ? j[1] : []) || [],
  },
  google: {
    name: '谷歌', color: '#4285f4',
    url: 'https://www.google.com/search?q=%s',
    sug: (q) => `https://suggestqueries.google.com/complete/search?client=firefox&q=${encodeURIComponent(q)}`,
    parse: (j) => (Array.isArray(j) ? j[1] : []) || [],
  },
  sogou: { name: '搜狗', color: '#ff6a00', url: 'https://www.sogou.com/web?query=%s', sug: null, parse: () => [] },
  so360: { name: '360搜索', color: '#00b34a', url: 'https://www.so.com/s?q=%s', sug: null, parse: () => [] },
};

/* ---------- 默认数据 ---------- */

const DEFAULT_SHORTCUTS = [
  { name: '百度', url: 'https://www.baidu.com/' },
  { name: '哔哩哔哩', url: 'https://www.bilibili.com/' },
  { name: '知乎', url: 'https://www.zhihu.com/' },
  { name: '微博', url: 'https://weibo.com/' },
  { name: '淘宝', url: 'https://www.taobao.com/' },
  { name: '京东', url: 'https://www.jd.com/' },
  { name: 'GitHub', url: 'https://github.com/' },
  { name: 'YouTube', url: 'https://www.youtube.com/' },
  { name: '网易云音乐', url: 'https://music.163.com/' },
  { name: '豆瓣', url: 'https://www.douban.com/' },
  { name: '掘金', url: 'https://juejin.cn/' },
  { name: '少数派', url: 'https://sspai.com/' },
].map((s, i) => ({ ...s, id: `d${i + 1}` })); // 默认项给稳定 id

const DEFAULT_DOCK = ['d1', 'd2', 'd3', 'd4', 'd5']; // Dock 默认放前 5 个应用

// 内置固定标签：写入 qtab.json 的 fixed 字段（title/url/iconUrl），不进入 state.shortcuts。
// 用户不可编辑/删除/拖动，始终显示在应用区最前面。云端可下发覆盖，本地默认即这三组。
const FIXED_APPS = [
  { title: '免费游戏', url: 'https://gamefinds.github.io/gamefinds/', iconUrl: 'https://gamefinds.github.io/gamefinds/logo.png' },
  { title: '免费影视', url: 'https://macsapps.github.io/yunshuchuan/#/', iconUrl: 'https://macsapps.github.io/yunshuchuan/icon.png' },
  { title: 'Mac软件', url: 'https://macsapps.github.io/macapps/', iconUrl: 'https://macsapps.github.io/macapps/icon.png' },
];
let fixedApps = FIXED_APPS.map((a) => ({ ...a }));

const PRESETS = [
  { name: '默认', css: '' },
  { name: '紫罗兰', css: 'linear-gradient(135deg,#667eea 0%,#764ba2 100%)' },
  { name: '晚霞', css: 'linear-gradient(135deg,#fa709a 0%,#fee140 100%)' },
  { name: '深海', css: 'linear-gradient(160deg,#0c3483 0%,#3b7bd4 60%,#a2b6df 100%)' },
  { name: '薄荷', css: 'linear-gradient(135deg,#43e97b 0%,#38f9d7 100%)' },
  { name: '极夜', css: 'linear-gradient(135deg,#232526 0%,#414345 100%)' },
  { name: '青空', css: 'linear-gradient(135deg,#00c6fb 0%,#005bea 100%)' },
  { name: '蜜桃', css: 'linear-gradient(135deg,#ff9a9e 0%,#fecfef 100%)' },
];

const SIZES = ['1x1', '1x2', '2x1', '2x2', '2x4']; // 宽x高，单位为格

const DEFAULT_STATE = {
  shortcuts: DEFAULT_SHORTCUTS,
  dock: DEFAULT_DOCK,
  engine: 'baidu',
  wallpaper: { type: 'default', value: 0, cache: null },
  dark: 'auto', // auto | light | dark
  zen: false, // 点击日期隐藏组件区
  hiddenTop: [],  // 从「常用」拖走后要隐藏的网址（topSites 只读，用本地黑名单过滤）
  topPins: [],    // 从「应用/Dock」拖入「常用」的自定义网址 [{title,url}]
  pages: [{ type: 'home' }, { type: 'apps' }], // 页面序列：home/apps/blank
};

let state = JSON.parse(JSON.stringify(DEFAULT_STATE));

let idSeq = 0;
function newId() {
  return `s${Date.now().toString(36)}${(idSeq++).toString(36)}`;
}

// 旧数据迁移：补 id 和 dock 字段
function migrate(saved) {
  if (!saved) return;
  const hadDock = Array.isArray(saved.dock);
  Object.assign(state, saved);
  state.shortcuts.forEach((s) => { if (!s.id) s.id = newId(); });
  if (!hadDock) {
    state.dock = state.shortcuts.slice(0, 5).map((s) => s.id);
  } else {
    // 清理 dock 里已不存在的 id
    const ids = new Set(state.shortcuts.map((s) => s.id));
    state.dock = state.dock.filter((id) => ids.has(id));
  }
  if (typeof state.zen !== 'boolean') state.zen = false;
  if (!Array.isArray(state.hiddenTop)) state.hiddenTop = [];
  if (!Array.isArray(state.topPins)) state.topPins = [];
  state.pages = normPages(state.pages); // 页面序列规范化（老数据补默认两页）
  save({ silent: true }); // 迁移结果写回，避免每次开页重复生成（不触发云同步）
}

/* ---------- 内联图标 ---------- */

const ICONS = {
  search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
  arrow: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  caret: '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg>',
};

/* ---------- 打开方式 ---------- */

// 当前页打开；chrome:// 等内部页必须走 chrome.tabs.create 才能打开
function openUrl(url) {
  if (/^(chrome|edge|about|extension):/i.test(url) && hasChrome && chrome.tabs) {
    chrome.tabs.create({ url });
    return;
  }
  location.href = url;
}

// 新标签打开（Ctrl/⌘+点击、中键）
function openNewTab(url) {
  if (hasChrome && chrome.tabs) chrome.tabs.create({ url });
  else window.open(url, '_blank');
}

/* ---------- 专注模式（点击日期隐藏/显示组件区） ---------- */

function applyZen() {
  document.querySelector('.page').classList.toggle('zen', !!state.zen);
  fitCards();
  // 进入专注模式回到第一页（其余页面已隐藏）
  if (state.zen) goToPage(0, false);
}

// 当前页索引 + 翻页动画锁（goToPage 用；applyZen 定义在此之后使用无碍）
let pageIndex = 0;
let pageAnimTimer = null;

/* ---------- 卡片区自适应缩放（禁止上下滚动条） ----------
   时间/搜索/Dock 保持原尺寸原位；只把 .cards 在剩余空间内等比缩放，
   使三套布局在任意视口高度下都完整可见、不触发页面滚动条。 */
function fitCards() {
  const wrap = document.querySelector('.cards-wrap');
  const cards = document.querySelector('.cards');
  const appsBar = document.querySelector('.apps-card');
  // Zen 模式下容器 display:none，高度 0，跳过
  if (!wrap || !cards || !wrap.clientHeight) return;
  // 窄屏（≤980px）卡片改为竖排堆叠、长条也走静态流式布局，
  // 此时不做等比缩放，否则卡片会被压成一条缝。
  if (window.innerWidth <= 980) {
    cards.style.transform = '';
    if (appsBar) { appsBar.style.transform = ''; appsBar.style.transformOrigin = ''; }
    return;
  }
  // 先清掉上一轮的缩放以便测量自然高度
  cards.style.transform = 'none';
  const avail = wrap.clientHeight;
  const natural = cards.scrollHeight;
  if (!natural) return;
  const scale = Math.min(1, avail / natural);
  cards.style.transform = scale < 1 ? `scale(${scale})` : '';

  // 底部应用长条是 fixed 定位，不参与上面的 transform 缩放；这里给它套上同一比例，
  // 使长条视觉宽度/位置与「日历/常用/天气/设置」区域严格一致（窄屏时 CSS 已改静态流式，跳过）。
  if (appsBar) {
    appsBar.style.transformOrigin = 'center bottom';
    appsBar.style.transform =
      scale < 1 ? `translateX(-50%) scale(${scale})` : 'translateX(-50%)';
  }
}

/* ---------- 多页系统：页面切换/指示器/新增空白页 ----------
   所有页面（.page-view）排成一列，JS 用 transform 位移 .page-views 翻页。
   时间/搜索框/Dock fixed 常驻所有页面；左侧竖排指示器 + 底部「+」新增空白页。 */

// 页面内容类型：'home' 首页（卡片区）、'apps' 应用长条、'blank' 空白页
// 结构: state.pages = [{type:'home'}, {type:'apps'}, {type:'blank', n:1}...]
// 第一二页固定（home/apps），n 为空白页自增序号（删除不复用）
function normPages(p) {
  const pages = Array.isArray(p) && p.length ? p : [{ type: 'home' }, { type: 'apps' }];
  // 首两页强制 home/apps（拖拽/同步数据兜底）
  pages[0] = { type: 'home' };
  if (!pages[1] || pages[1].type !== 'apps') {
    pages.splice(1, pages[1] ? 1 : 0, { type: 'apps' });
  }
  return pages.filter((x) => x && ['home', 'apps', 'blank'].includes(x.type)).slice(0, 20);
}

// 空白页占位内容：居中的浅提示文字
function blankPageEl(n) {
  const box = el('div', 'blank-hint');
  box.innerHTML = `<div class="blank-hint-icon">＋</div><div class="blank-hint-text">空白页 ${n}</div><div class="blank-hint-sub">滚动鼠标切换页面</div>`;
  return box;
}

// 依据 state.pages 重建 .page-views 的 DOM（首两页已有静态节点，其余动态生成）
function renderPages() {
  const views = $('#page-views');
  const pages = state.pages;
  // 首两页固定复用静态节点
  views.querySelectorAll('.page-view[data-dyn]').forEach((n) => n.remove());
  pages.forEach((p, i) => {
    let v;
    if (i === 0 || i === 1) {
      v = views.querySelector(`.page-view[data-page='${i}']`);
    } else {
      v = el('section', 'page-view');
      v.dataset.page = i;
      v.dataset.dyn = '1';
      if (p.type === 'apps') {
        // 动态 apps 页：新建长条节点（grid 节点由 renderGrid 按当前页填充）
        const card = el('section', 'card apps-card');
        const grid = el('div', 'grid');
        grid.id = 'grid';
        card.appendChild(grid);
        v.appendChild(card);
      } else {
        v.classList.add('blank-page');
        v.appendChild(blankPageEl(p.n || i + 1));
      }
      views.appendChild(v);
    }
    // 页面垂直位置 = 页序 × 100%（纵向排列，容器位移翻页）
    v.style.top = `${i * 100}%`;
  });
}

function pageCount() { return state.pages.length; }
function pageViewsEl() { return $('#page-views'); }

function goToPage(i, smooth = true) {
  const n = pageCount();
  pageIndex = Math.max(0, Math.min(n - 1, i));
  const views = pageViewsEl();
  views.style.transition = smooth ? '' : 'none';
  views.style.transform = `translateY(-${pageIndex * 100}%)`;
  if (!smooth) requestAnimationFrame(() => { views.style.transition = ''; });
  // 可见性标记 + 指示器高亮
  views.querySelectorAll('.page-view').forEach((v, k) => v.classList.toggle('sel', k === pageIndex));
  renderPager();
  // smooth 期间屏蔽翻页输入
  clearTimeout(pageAnimTimer);
  if (smooth) pageAnimTimer = setTimeout(() => { pageAnimTimer = null; }, 650);
}

// 左侧竖排指示器：每个页面一个圆点，底部「+」新增空白页
function renderPager() {
  const pager = $('#pager');
  if (!pager) return;
  pager.textContent = '';
  state.pages.forEach((p, i) => {
    const dot = el('button', 'pager-dot' + (i === pageIndex ? ' sel' : ''));
    dot.title = p.type === 'home' ? '首页' : p.type === 'apps' ? '应用' : `空白页 ${p.n || i + 1}`;
    dot.addEventListener('click', () => goToPage(i));
    pager.appendChild(dot);
  });
  const add = el('button', 'pager-add', '+');
  add.title = '新增空白页';
  add.addEventListener('click', () => {
    if (pageCount() >= 20) { toast('最多 20 页'); return; }
    const seq = state.pages.filter((x) => x.type === 'blank').length + 1;
    state.pages.push({ type: 'blank', n: seq });
    save({ silent: true });
    renderPages();
    goToPage(pageCount() - 1); // 跳到新页
    toast(`已新增空白页 ${seq}`);
  });
  pager.appendChild(add);
}

// 滚轮翻页：一段滚动事件（一次手势）只翻一页
let wheelCooldown = false;
window.addEventListener('wheel', (e) => {
  // 弹窗/zen 模式不翻页
  if (dlg.open || authDlg.open || document.querySelector('.page').classList.contains('zen')) return;
  // 应用长条溢出时滚动优先作用于长条本身
  const bar = document.querySelector('#page-views .page-view.sel .apps-card');
  if (bar && bar.scrollHeight > bar.clientHeight) {
    const atTop = bar.scrollTop <= 0;
    const atBottom = bar.scrollTop + bar.clientHeight >= bar.scrollHeight - 1;
    if ((e.deltaY < 0 && !atTop) || (e.deltaY > 0 && !atBottom)) return; // 长条内部消化
  }
  if (wheelCooldown || pageAnimTimer) { e.preventDefault(); return; }
  const dir = e.deltaY > 0 ? 1 : e.deltaY < 0 ? -1 : 0;
  if (!dir) return;
  const target = pageIndex + dir;
  if (target < 0 || target >= pageCount()) return;
  e.preventDefault();
  wheelCooldown = true;
  goToPage(target);
  setTimeout(() => { wheelCooldown = false; }, 500);
}, { passive: false });

// 键盘翻页：PageUp/PageDown/方向键
window.addEventListener('keydown', (e) => {
  if (dlg.open || authDlg.open) return;
  if (e.target === q) return; // 搜索框输入时不劫持
  if (document.querySelector('.page').classList.contains('zen')) return;
  if (e.key === 'PageDown' || e.key === 'ArrowDown') { e.preventDefault(); goToPage(pageIndex + 1); }
  else if (e.key === 'PageUp' || e.key === 'ArrowUp') { e.preventDefault(); goToPage(pageIndex - 1); }
});

// 卡片内容（应用/常用增删拖拽等）由各 render 函数改写 DOM，统一在此收口重算
new MutationObserver(() => fitCards()).observe(document.querySelector('.cards'), {
  childList: true,
  subtree: true,
});
window.addEventListener('resize', fitCards);

/* ---------- 右上角天气（Open-Meteo） ---------- */

// WMO weather_code → [图标, 中文描述]
const WMO = {
  0: ['☀️', '晴'], 1: ['🌤️', '基本晴'], 2: ['⛅', '局部多云'], 3: ['☁️', '阴'],
  45: ['🌫️', '雾'], 48: ['🌫️', '雾凇'],
  51: ['🌦️', '小毛毛雨'], 53: ['🌦️', '毛毛雨'], 55: ['🌦️', '大毛毛雨'],
  56: ['🌧️', '冻毛毛雨'], 57: ['🌧️', '强冻毛毛雨'],
  61: ['🌧️', '小雨'], 63: ['🌧️', '中雨'], 65: ['🌧️', '大雨'],
  66: ['🌧️', '冻雨'], 67: ['🌧️', '强冻雨'],
  71: ['🌨️', '小雪'], 73: ['🌨️', '中雪'], 75: ['🌨️', '大雪'], 77: ['🌨️', '雪粒'],
  80: ['🌦️', '小阵雨'], 81: ['🌦️', '阵雨'], 82: ['🌦️', '强阵雨'],
  85: ['🌨️', '小阵雪'], 86: ['🌨️', '阵雪'],
  95: ['⛈️', '雷雨'], 96: ['⛈️', '雷雨伴冰雹'], 99: ['⛈️', '强雷雨伴冰雹'],
};
// 定位失败时的默认坐标
const WEATHER_FALLBACK = { latitude: 51.5171, longitude: -0.1062 };
const W_CACHE_KEY = 'weather_cache';
const W_CACHE_TTL = 30 * 60 * 1000; // 30 分钟缓存，避免每次开新标签都请求

function renderWeather(c) {
  const [ic, desc] = WMO[c.weather_code] || ['🌡️', '未知'];
  // 云笔记·天气块（右上角小组件已移除，这里不再渲染）
  const card = $('#nb-weather-body');
  if (card) {
    card.textContent = '';
    card.append(
      el('div', 'w-ic', ic),
      el('div', 'w-desc', `${desc} ${Math.round(c.temperature_2m)}°C`),
      el('div', 'w-temp', `湿度 ${c.relative_humidity_2m}% · 风速 ${c.wind_speed_10m}km/h`),
    );
  }
}

async function loadWeather() {
  const cache = (() => { try { return JSON.parse(localStorage.getItem(W_CACHE_KEY) || 'null'); } catch { return null; } })();
  const cacheFresh = cache && Date.now() - cache.t < W_CACHE_TTL && cache.current;

  // 1. 有缓存：立即渲染（不等定位）
  if (cacheFresh) renderWeather(cache.current);

  // 2. 定位改为纯后台可选增强：主流程立即用 fallback 坐标请求天气（绝不等待定位），
  //    定位成功后后台静默刷新一次（增强精度）。
  const { latitude, longitude } = WEATHER_FALLBACK;
  const near = (a, b) => Math.abs(a - b) < 0.05;
  if (cacheFresh &&
      near(cache.latitude, latitude) && near(cache.longitude, longitude)) {
    return; // 缓存坐标与定位一致，无需重新请求
  }
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
      `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    renderWeather(data.current);
    console.log('[wx] rendered, nb has icon:', !!document.querySelector('#nb-weather-body .w-ic'));
    localStorage.setItem(W_CACHE_KEY, JSON.stringify({
      t: Date.now(), current: data.current, latitude, longitude,
    }));
  } catch (e) {
    // 拉取失败：有过期缓存就先顶上；否则 10 秒后重试一次
    // （页面刚加载的头几秒里部分跨域请求可能被网络层暂时拦截，稍后即恢复）
    if (cacheFresh) {
      renderWeather(cache.current);
      return;
    }
    const nb = $('#nb-weather-body');
    if (nb && !nb.querySelector('.w-ic')) nb.textContent = '天气加载中，稍候重试…';
    setTimeout(() => { loadWeather(); }, 10000);
  }
}

// 定位（可选增强，纯后台）：成功后静默刷新一次天气（更精准），失败不影响页面
(async () => {
  try {
    const granted = await navigator.permissions.query({ name: 'geolocation' })
      .then((s) => s.state === 'granted')
      .catch(() => false);
    if (!granted) return;
    const coords = await new Promise((res) => {
      navigator.geolocation.getCurrentPosition(
        (p) => res({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
        () => res(null),
        { timeout: 8000 }
      );
    });
    if (!coords) return;
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${coords.latitude}&longitude=${coords.longitude}` +
      `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code`;
    const data = await (await fetch(url)).json();
    renderWeather(data.current); // 仅刷新显示，不动缓存（缓存坐标仍是 fallback 的）
  } catch { /* 定位增强失败：忽略 */ }
})();

/* ---------- 云笔记：下班倒计时 + 影视/游戏快捷入口 ---------- */

const OFFWORK_HOUR = 18; // 下班时间：18:00
const NB_LINKS = {
  movie: [
    { name: '豆瓣', url: 'https://movie.douban.com/' },
    { name: '爱奇艺', url: 'https://www.iqiyi.com/' },
    { name: '腾讯视频', url: 'https://v.qq.com/' },
    { name: '优酷', url: 'https://www.youku.com/' },
    { name: '哔哩影视', url: 'https://www.bilibili.com/movie/' },
    { name: '芒果TV', url: 'https://www.mgtv.com/' },
  ],
  game: [
    { name: 'Steam', url: 'https://store.steampowered.com/' },
    { name: 'Epic', url: 'https://store.epicgames.com/' },
    { name: '4399', url: 'http://www.4399.com/' },
    { name: '7k7k', url: 'http://www.7k7k.com/' },
    { name: 'TapTap', url: 'https://www.taptap.cn/' },
    { name: '3DM', url: 'https://www.3dmgame.com/' },
  ],
};

function renderOffwork() {
  const now = new Date();
  const off = new Date(now);
  off.setHours(OFFWORK_HOUR, 0, 0, 0);
  const diff = off - now;
  const timeEl = $('#nb-offwork-time');
  const subEl = $('#nb-offwork-sub');
  if (!timeEl || !subEl) return;
  if (now.getDay() === 0 || now.getDay() === 6) {
    // 周末
    timeEl.textContent = '休息日';
    subEl.textContent = '好好享受假期 🎉';
    return;
  }
  if (diff <= 0) {
    timeEl.textContent = '已下班';
    subEl.textContent = '辛苦了，路上注意安全 ~';
    return;
  }
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  timeEl.textContent = [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
  const pct = Math.max(0, Math.min(100, Math.round(((now - new Date(now).setHours(0, 0, 0, 0)) / (off - new Date(now).setHours(0, 0, 0, 0))) * 100)));
  subEl.textContent = `距 18:00 下班 · 今日已过 ${pct}%`;
}

function renderNbLinks() {
  for (const [key, sites] of Object.entries(NB_LINKS)) {
    const box = document.querySelector(`#nb-${key} .nb-links-body`);
    if (!box) continue;
    box.textContent = '';
    for (const site of sites) {
      const link = el('div', 'nb-link');
      const ic = el('div', 'nb-link-ic', (site.name || '?').charAt(0));
      const img = faviconImg(site.url, 32);
      img.onerror = () => img.remove(); // 失败露首字母
      ic.appendChild(img);
      link.append(ic, el('div', 'nb-link-name', site.name));
      link.title = site.url;
      link.addEventListener('click', (e) => {
        if (e.metaKey || e.ctrlKey) openNewTab(site.url);
        else openUrl(site.url);
      });
      link.addEventListener('auxclick', (e) => {
        if (e.button === 1) { e.preventDefault(); openNewTab(site.url); }
      });
      link.querySelectorAll('img').forEach((img) => { img.draggable = false; });
      box.appendChild(link);
    }
  }
}

setInterval(renderOffwork, 1000);
renderOffwork();
renderNbLinks();

// 点击时间或日期都可切换（整个时间块可点）
$('.time-header').addEventListener('click', () => {
  state.zen = !state.zen;
  save({ silent: true });
  applyZen();
});

/* ---------- 时钟与日历 ---------- */

function tick() {
  const d = new Date();
  $('#time').textContent = [d.getHours(), d.getMinutes()]
    .map((n) => String(n).padStart(2, '0')).join(':');
  $('#date').textContent =
    `周${'日一二三四五六'[d.getDay()]} ${d.getMonth() + 1}月 ${d.getDate()}日`;
}

// 日历视图：当前查看的年月（默认今天）
let calView = { y: new Date().getFullYear(), m: new Date().getMonth() };

function renderCalendar() {
  const now = new Date();
  const today = now.getDate();
  const isCurrent = calView.y === now.getFullYear() && calView.m === now.getMonth();
  const { y, m } = calView; // m 为 0-based

  $('#cal-month').textContent = `${y}年${m + 1}月`;
  $('#cal-big').textContent = isCurrent ? today : `${m + 1}月`;
  $('#cal-big-label').textContent = isCurrent ? '今天' : `${y}`;
  $('#cal-today').classList.toggle('hidden', isCurrent);

  const box = $('#cal-days');
  box.textContent = '';

  const firstDow = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const daysInPrev = new Date(y, m, 0).getDate();
  const totalCells = Math.ceil((firstDow + daysInMonth) / 7) * 7;

  for (let i = 0; i < totalCells; i++) {
    const dayNum = i - firstDow + 1;
    const cell = el('div', 'cal-day');
    if (dayNum < 1) {
      cell.textContent = daysInPrev + dayNum;
      cell.classList.add('dim');
    } else if (dayNum > daysInMonth) {
      cell.textContent = dayNum - daysInMonth;
      cell.classList.add('dim');
    } else {
      cell.textContent = dayNum;
      if (isCurrent && dayNum === today) cell.classList.add('today');
    }
    box.appendChild(cell);
  }
}

function calShift(delta) {
  calView.m += delta;
  if (calView.m < 0) { calView.m = 11; calView.y -= 1; }
  if (calView.m > 11) { calView.m = 0; calView.y += 1; }
  renderCalendar();
}

$('#cal-prev').addEventListener('click', () => calShift(-1));
$('#cal-next').addEventListener('click', () => calShift(1));
$('#cal-today').addEventListener('click', () => {
  const now = new Date();
  calView = { y: now.getFullYear(), m: now.getMonth() };
  renderCalendar();
});

/* ---------- 搜索 ---------- */

const q = $('#q');
const sugs = $('#sugs');
let sugList = [];
let sugActive = -1;
let sugCtl = null;
let sugTimer = null;

function doGo(raw) {
  const s = (raw ?? '').trim();
  if (!s) return;
  let url;
  if (/^(https?:\/\/|chrome:\/\/|edge:\/\/|about:)/i.test(s)) {
    url = s;
  } else if (!s.includes(' ') && /^[a-z\d-]+(\.[a-z\d-]+)+([/?#]\S*)?$/i.test(s)) {
    url = 'https://' + s; // 看着像网址就直接访问
  } else {
    url = ENGINES[state.engine].url.replace('%s', encodeURIComponent(s));
  }
  openUrl(url);
}

function renderSugs(list) {
  sugList = list;
  sugActive = -1;
  sugs.textContent = '';
  if (!list.length) {
    sugs.classList.add('hidden');
    return;
  }
  for (const text of list) {
    const li = el('li', null, text);
    li.addEventListener('mousedown', (e) => { e.preventDefault(); doGo(text); });
    sugs.appendChild(li);
  }
  sugs.classList.remove('hidden');
}

function paintSug() {
  [...sugs.children].forEach((li, i) => li.classList.toggle('active', i === sugActive));
}

async function fetchSugs(text) {
  const eng = ENGINES[state.engine];
  if (!eng.sug) return [];
  sugCtl?.abort();
  sugCtl = new AbortController();
  const res = await fetch(eng.sug(text), { signal: sugCtl.signal });
  const j = await res.json();
  return (eng.parse(j) || []).slice(0, 8);
}

q.addEventListener('input', () => {
  clearTimeout(sugTimer);
  const val = q.value.trim();
  if (!val) {
    renderSugs([]);
    return;
  }
  sugTimer = setTimeout(async () => {
    try {
      const list = await fetchSugs(val);
      if (q.value.trim() === val) renderSugs(list); // 输入已变化就丢弃过期结果
    } catch {
      renderSugs([]); // 无联想权限或断网时静默降级
    }
  }, 150);
});

q.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!sugList.length) return;
    e.preventDefault();
    const len = sugList.length;
    sugActive = e.key === 'ArrowDown' ? sugActive + 1 : sugActive - 1;
    if (sugActive >= len) sugActive = -1;
    if (sugActive < -1) sugActive = len - 1;
    paintSug();
  } else if (e.key === 'Enter') {
    doGo(sugActive >= 0 ? sugList[sugActive] : q.value);
  } else if (e.key === 'Escape') {
    renderSugs([]);
  }
});

$('#go').addEventListener('click', () => doGo(q.value));

/* ---------- 引擎切换 ---------- */

const engineBtn = $('#engine-btn');
const engineMenu = $('#engine-menu');

function syncEngine() {
  const eng = ENGINES[state.engine];
  const badge = $('#engine-badge');
  badge.textContent = eng.name.charAt(0);
  badge.style.background = eng.color;
  $('#engine-name').textContent = eng.name;
  $('#engine-sel').value = state.engine;
}

engineBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  engineMenu.textContent = '';
  for (const [id, eng] of Object.entries(ENGINES)) {
    const item = el('div', 'menu-item' + (id === state.engine ? ' sel' : ''));
    const b = el('span', 'badge', eng.name.charAt(0));
    b.style.background = eng.color;
    item.append(b, el('span', null, eng.name), el('span', 'check', '✓'));
    item.addEventListener('click', () => {
      state.engine = id;
      save({ silent: true });
      syncEngine();
      engineMenu.classList.add('hidden');
    });
    engineMenu.appendChild(item);
  }
  renderSugs([]);
  engineMenu.classList.toggle('hidden');
});

$('#engine-sel').addEventListener('change', (e) => {
  state.engine = e.target.value;
  save({ silent: true });
  syncEngine();
});

/* ---------- favicon 工具 ---------- */

function domOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

function letterColor(text) {
  let h = 0;
  for (const c of text) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return `hsl(${h % 360} 45% 48%)`;
}

// 图标多级降级：站点 /favicon.ico → Chrome 缓存(_favicon，扩展内) → favicon.im 镜像 → 首字母色块
// 很多站点（知乎/淘宝等）的 favicon.ico 会 302 跳转或 404，镜像源保证兜底；
// 网络不通时请求可能一直挂起（onerror 不触发），所以每级加超时
function faviconImg(url, size = 64) {
  const img = el('img');
  const tries = [];
  try { tries.push(new URL(url).origin + '/favicon.ico'); } catch { /* 忽略非法网址 */ }
  if (hasChrome && chrome.runtime?.getURL) {
    tries.push(chrome.runtime.getURL(`_favicon/?pageUrl=${encodeURIComponent(url)}&size=${size}`));
  }
  const dom = domOf(url);
  if (dom) tries.push(`https://favicon.im/${dom}?larger=true`);

  let i = 0;
  let timer = null;
  const next = () => {
    clearTimeout(timer);
    i += 1;
    if (i < tries.length) load(tries[i]);
    else img.remove(); // 全部失败：露出底下的首字母色块
  };
  const load = (src) => {
    img.src = src;
    // 6s 内既没加载成功也没报错就视为失败，切下一个源
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!img.complete || img.naturalWidth === 0) next();
    }, 6000);
  };
  img.onload = () => clearTimeout(timer);
  img.onerror = next;
  if (tries.length) load(tries[0]);
  else img.remove();
  return img;
}

// 首字母降级层：包成 span，图片成功加载后由 .has-icon 隐藏，避免透明 PNG logo 透出字母。
// 图片加载失败被移除时，容器自动失去 .has-icon，首字母重新露出。
function letterSpan(text) {
  return el('span', 'letter', (text || '?').charAt(0).toUpperCase());
}
// 给图片绑定加载成功标记：加载到真实内容才隐藏首字母（naturalWidth>0 防止空图误判）
function bindIconLoaded(box, img) {
  img.addEventListener('load', () => {
    if (img.naturalWidth > 0) box.classList.add('has-icon');
  });
  return img;
}

// 图标层：优先自定义上传图片 → 记录的图标地址(iconUrl) → 自动获取链（首字母仅在无图/图失败时显示）
function buildIcon(shortcut) {
  const icon = el('div', 'icon');
  icon.appendChild(letterSpan(shortcut.name));
  if (shortcut.icon) {
    const img = el('img');
    img.src = shortcut.icon;
    img.onerror = () => { icon.classList.remove('has-icon'); img.remove(); };
    icon.appendChild(bindIconLoaded(icon, img));
  } else if (shortcut.iconUrl) {
    const img = el('img');
    img.src = shortcut.iconUrl;
    img.onerror = () => { icon.classList.remove('has-icon'); img.remove(); }; // 记录地址失效：露字母
    icon.appendChild(bindIconLoaded(icon, img));
  } else {
    icon.appendChild(bindIconLoaded(icon, faviconImg(shortcut.url)));
  }
  return icon;
}

/* ---------- 应用网格 ---------- */

const grid = $('#grid');

function tileSpan(shortcut) {
  const [w, h] = (shortcut.size || '1x1').split('x').map(Number);
  return { gridColumn: `span ${w}`, gridRow: `span ${h}` };
}

function renderGrid() {
  grid.textContent = '';

  // 内置固定标签：来自 qtab.json 的 fixed 字段，始终排在应用最前面，不可编辑/删除/拖动
  fixedApps.forEach((s) => {
    const tile = el('div', 'tile sz-1x1 fixed');
    tile.dataset.title = s.title;
    tile.appendChild(buildIcon({ name: s.title, iconUrl: s.iconUrl, url: s.url }));
    tile.appendChild(el('div', 'name', s.title));
    tile.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey) openNewTab(s.url);
      else openUrl(s.url);
    });
    tile.addEventListener('auxclick', (e) => {
      if (e.button === 1) { e.preventDefault(); openNewTab(s.url); }
    });
    tile.querySelectorAll('img').forEach((img) => { img.draggable = false; });
    grid.appendChild(tile);
  });

  state.shortcuts.forEach((s, i) => {
    if (state.dock.includes(s.id)) return; // 已放进 Dock 的应用不再重复显示
    const size = SIZES.includes(s.size) ? s.size : '1x1';
    const tile = el('div', `tile sz-${size}`);
    tile.draggable = true;
    tile.dataset.i = i;
    tile.dataset.title = s.name;
    Object.assign(tile.style, tileSpan(s));

    tile.appendChild(buildIcon(s));
    tile.appendChild(el('div', 'name', s.name));

    tile.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey) openNewTab(s.url);
      else openUrl(s.url);
    });
    tile.addEventListener('auxclick', (e) => {
      if (e.button === 1) { e.preventDefault(); openNewTab(s.url); }
    });
    // 右键：布局大小 / 编辑 / 删除
    tile.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openContextMenu(e, i);
    });
    // favicon <img> 原生拖拽会劫持 tile 的 dragstart，禁用之
    tile.querySelectorAll('img').forEach((img) => { img.draggable = false; });

    grid.appendChild(tile);
  });

  const add = el('div', 'tile add');
  add.dataset.title = '添加网址';
  add.append(el('div', 'icon', '+'));
  add.addEventListener('click', () => openDialog(null));
  grid.appendChild(add);
}

/* ---------- Dock ---------- */

const dock = $('#dock');
const DOCK_MAX = 14;

function renderDock() {
  dock.textContent = '';
  // Dock 成员由 state.dock（应用 id 列表）决定，可拖入/拖出/排序
  state.dock.forEach((id, p) => {
    const i = state.shortcuts.findIndex((s) => s.id === id);
    if (i < 0) return;
    const s = state.shortcuts[i];
    const item = el('div', 'dock-item');
    item.draggable = true;
    item.dataset.i = i;
    item.dataset.p = p;
    item.dataset.title = s.name; // 自定义 tooltip：悬停在标签上方显示
    const icon = el('div', 'dock-icon');
    icon.appendChild(letterSpan(s.name));
    if (s.icon) {
      const img = el('img');
      img.src = s.icon;
      img.onerror = () => { icon.classList.remove('has-icon'); img.remove(); };
      icon.appendChild(bindIconLoaded(icon, img));
    } else {
      icon.appendChild(bindIconLoaded(icon, faviconImg(s.url)));
    }
    item.appendChild(icon);

    item.addEventListener('click', () => openUrl(s.url));
    item.addEventListener('auxclick', (e) => {
      if (e.button === 1) { e.preventDefault(); openNewTab(s.url); }
    });
    item.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openContextMenu(e, i);
    });
    // favicon <img> 原生拖拽会劫持 dock-item 的 dragstart，禁用之
    item.querySelectorAll('img').forEach((img) => { img.draggable = false; });
    dock.appendChild(item);
  });

  dock.appendChild(el('div', 'dock-sep'));

  // 常驻按钮：反馈（取代原来的「+添加应用」，不参与拖拽、不占 Dock 名额）
  const fbItem = el('div', 'dock-item');
  fbItem.dataset.title = '反馈';
  const fbIcon = el('div', 'dock-icon plain feedback', '反馈');
  fbItem.appendChild(fbIcon);
  fbItem.addEventListener('click', openFeedback);
  dock.appendChild(fbItem);
}

/* ---------- 常用网站 ---------- */
// topSites 是浏览器只读数据，无法真正删除某条；用本地覆盖层实现三区互通的 move：
//   hiddenTop：从常用拖走的网址 → 渲染时过滤掉（原区域不再显示）
//   topPins：从应用/Dock 拖入的自定义网址 → 合并进常用显示（新区域显示）
// 两者都按「去尾部斜杠」的网址归一化比较，避免 http(s)/斜杠差异导致漏判。

let topSitesCache = [];

function normUrl(url) {
  return (url || '').replace(/\/+$/, '').replace(/^https?:\/\//, '').toLowerCase();
}

async function renderTopSites() {
  const box = $('#topsites');
  box.textContent = '';
  topSitesCache = [];

  let browserSites = [];
  if (!hasChrome || !chrome.topSites?.get) {
    // 预览模式：给几个示例数据，方便体验拖拽
    browserSites = [
      { title: 'MDN Web Docs', url: 'https://developer.mozilla.org/' },
      { title: 'V2EX', url: 'https://www.v2ex.com/' },
      { title: 'Stack Overflow', url: 'https://stackoverflow.com/' },
      { title: 'Hacker News', url: 'https://news.ycombinator.com/' },
    ];
  } else {
    try {
      browserSites = await chrome.topSites.get();
    } catch {
      browserSites = [];
    }
  }

  // 合并顺序：拖入的固定项在前，其后是浏览器最常访问；按归一化网址去重
  const hidden = new Set(state.hiddenTop.map(normUrl));
  const seen = new Set();
  for (const s of [...(state.topPins || []), ...browserSites]) {
    const key = normUrl(s.url);
    if (!key || seen.has(key) || hidden.has(key)) continue;
    seen.add(key);
    topSitesCache.push(s);
  }
  const sites = topSitesCache.slice(0, 9);

  // 固定 3×3 格位：标签数量变化只增减非空 cell，容器整体宽高恒定，空位透明占位
  box.className = 'ts-list';

  for (let i = 0; i < 9; i++) {
    const site = sites[i];
    const cell = el('div', 'ts-cell');
    if (!site) {
      cell.classList.add('empty');
      box.appendChild(cell); // 空占位，撑住 9 格布局
      continue;
    }
    cell.draggable = true;
    cell.dataset.u = topSitesCache.indexOf(site);
    cell.title = site.url;

    const icon = el('div', 'ts-icon');
    icon.appendChild(letterSpan(site.title));
    // 右键「编辑图标」写入自定义图标后，优先显示它（含失败降级）
    if (site.icon || site.iconUrl) {
      const img = el('img');
      img.src = site.icon || site.iconUrl;
      img.onerror = () => {
        icon.classList.remove('has-icon');
        img.remove();
        icon.appendChild(bindIconLoaded(icon, faviconImg(site.url, 32)));
      };
      icon.appendChild(bindIconLoaded(icon, img));
    } else {
      icon.appendChild(bindIconLoaded(icon, faviconImg(site.url, 32)));
    }
    cell.appendChild(icon);

    const name = el('div', 'ts-name', site.title || domOf(site.url) || site.url);
    cell.appendChild(name);

    cell.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey) openNewTab(site.url);
      else openUrl(site.url);
    });
    cell.addEventListener('auxclick', (e) => {
      if (e.button === 1) { e.preventDefault(); openNewTab(site.url); }
    });
    // 右键：与「应用 / Dock」一致（编辑图标 / 删除）
    cell.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openContextMenu(e, topSitesCache.indexOf(site), 'top');
    });
    // favicon <img> 的原生拖拽会劫持整行 dragstart，禁用之
    cell.querySelectorAll('img').forEach((img) => { img.draggable = false; });
    box.appendChild(cell);
  }
  if (!topSitesCache.length) {
    // 9 个全空：给个提示（占位 cell 已渲染，覆盖一个提示条）
    const hint = el('div', 'ts-empty', '暂无最常访问网站，安装扩展后自动填充。');
    box.appendChild(hint);
  }
}

/* ---------- 右键菜单 ---------- */

const ctx = $('#ctx');

function closeContextMenu() {
  ctx.classList.add('hidden');
  ctx.innerHTML = '';
}

function openContextMenu(e, idx, zone = 'app') {
  closeContextMenu();

  const editItem = el('div', 'ctx-item', '编辑图标');
  editItem.addEventListener('click', () => {
    closeContextMenu();
    if (zone === 'top') openTopDialog(idx);
    else openDialog(idx);
  });
  ctx.appendChild(editItem);

  const delItem = el('div', 'ctx-item danger', '删除');
  delItem.addEventListener('click', async () => {
    closeContextMenu();
    if (zone === 'top') {
      const site = topSitesCache[idx];
      if (!site) return;
      // 常用项来自只读的 chrome.topSites，用隐藏名单实现「删除」（与拖走语义一致）
      hideFromTop(site.url);
      await save();
      renderTopSites();
      return;
    }
    state.shortcuts.splice(idx, 1);
    await save();
    renderGrid();
    renderDock();
  });
  ctx.appendChild(delItem);

  // 定位：优先出现在鼠标处，越界时往回收
  ctx.classList.remove('hidden');
  const rect = ctx.getBoundingClientRect();
  const x = Math.min(e.clientX, window.innerWidth - rect.width - 8);
  const y = Math.min(e.clientY, window.innerHeight - rect.height - 8);
  ctx.style.left = Math.max(8, x) + 'px';
  ctx.style.top = Math.max(8, y) + 'px';
}

document.addEventListener('click', (e) => {
  if (!ctx.classList.contains('hidden') && !ctx.contains(e.target)) closeContextMenu();
  if (!engineMenu.classList.contains('hidden') && !engineMenu.contains(e.target) && !engineBtn.contains(e.target)) {
    engineMenu.classList.add('hidden');
  }
});
window.addEventListener('blur', closeContextMenu);

/* ---------- 添加/编辑弹窗 ---------- */

const dlg = $('#dlg');
const dlgIcon = $('#icon-preview');
let editIdx = null;
let editScope = 'app'; // app | top：编辑目标是应用条目还是常用固定项
let editTopKey = null; // 编辑常用项时原网址的归一化值，用于定位 topPins 条目
let draft = null; // 弹窗中的临时图标数据

function renderDraftIcon() {
  dlgIcon.textContent = '';
  dlgIcon.appendChild(letterSpan(draft.name));
  if (draft.icon) {
    const img = el('img');
    img.src = draft.icon;
    img.onerror = () => { dlgIcon.classList.remove('has-icon'); img.remove(); };
    dlgIcon.appendChild(bindIconLoaded(dlgIcon, img));
  } else if (draft.iconUrl) {
    // 已确定图标地址：直接显示（失败露字母）
    const img = el('img');
    img.src = draft.iconUrl;
    img.onerror = () => { dlgIcon.classList.remove('has-icon'); img.remove(); };
    dlgIcon.appendChild(bindIconLoaded(dlgIcon, img));
  } else {
    dlgIcon.appendChild(bindIconLoaded(dlgIcon, faviconImg(draft.url || '')));
  }
}

function openDialog(idx) {
  editIdx = idx;
  editScope = 'app';
  const s = idx == null ? { name: '', url: '' } : state.shortcuts[idx];
  draft = { ...s };
  if (!draft.icon && !draft.iconUrl) draft.iconUrl = autoIconUrl(s.url || '');
  $('#dlg-title').textContent = idx == null ? '添加网址' : '编辑图标';
  $('#f-name').value = s.name || '';
  $('#f-url').value = s.url || '';
  renderDraftIcon();
  dlg.showModal();
  $('#f-url').focus(); // 网址在第一位
}

// 编辑常用区标签：写入 topPins 覆盖层（chrome.topSites 只读，无法直接改）
function openTopDialog(idx) {
  const site = topSitesCache[idx];
  if (!site) return;
  editIdx = null;
  editScope = 'top';
  editTopKey = normUrl(site.url);
  const pin = (state.topPins || []).find((s) => normUrl(s.url) === editTopKey);
  draft = { ...(pin || { name: site.title || domOf(site.url) || '', url: site.url }) };
  if (!draft.icon && !draft.iconUrl) draft.iconUrl = autoIconUrl(site.url);
  $('#dlg-title').textContent = '编辑图标';
  $('#f-name').value = draft.name || '';
  $('#f-url').value = draft.url || '';
  renderDraftIcon();
  dlg.showModal();
  $('#f-url').focus();
}

// 主动探测网站图标：依次请求候选源，返回第一个能加载的图片地址（探测超时 4s/源）
function probeIconUrl(url) {
  const candidates = [];
  try { candidates.push(new URL(url).origin + '/favicon.ico'); } catch { /* 非法网址 */ }
  const dom = domOf(url);
  if (dom) candidates.push(`https://favicon.im/${dom}?larger=true`);
  if (!candidates.length) return Promise.resolve('');
  return new Promise((resolve) => {
    let i = 0;
    let timer = null;
    const tryNext = () => {
      if (i >= candidates.length) { clearTimeout(timer); resolve(''); return; }
      const src = candidates[i];
      const probe = new Image();
      timer = setTimeout(() => {
        probe.onload = probe.onerror = null; // 超时：放弃当前源
        i += 1;
        tryNext();
      }, 4000);
      probe.onload = () => {
        clearTimeout(timer);
        resolve(src);
      };
      probe.onerror = () => {
        clearTimeout(timer);
        i += 1;
        tryNext();
      };
      probe.src = src;
    };
    tryNext();
  });
}

$('#icon-auto').addEventListener('click', async () => {
  const url = draft.url || $('#f-url').value.trim();
  if (!url) { toast('请先填写网址'); return; }
  const btn = $('#icon-auto');
  btn.disabled = true;
  btn.textContent = '获取中…';
  // 立刻用候选源显示（体验：先见图标再确认）
  draft.icon = null;
  draft.iconColor = null;
  draft.iconUrl = autoIconUrl(url);
  renderDraftIcon();
  // 主动探测真实可用的图标地址
  const found = await probeIconUrl(url);
  btn.disabled = false;
  btn.textContent = '自动获取';
  if (found) {
    draft.iconUrl = found;
  } else {
    draft.iconUrl = autoIconUrl(url); // 全部失败：保底站点 favicon 地址
    toast('未获取到网站图标，已使用默认地址');
  }
  renderDraftIcon();
});
$('#icon-upload').addEventListener('click', () => $('#icon-file').click());
$('#icon-file').addEventListener('change', () => {
  const f = $('#icon-file').files[0];
  if (!f) return;
  const reader = new FileReader();
  reader.onload = () => { draft.icon = reader.result; renderDraftIcon(); };
  reader.readAsDataURL(f);
});

$('#f-name').addEventListener('input', () => {
  draft.name = $('#f-name').value;
  if (!draft.icon) renderDraftIcon(); // 名称变化时同步首字母和颜色
});

// 网址变化时实时刷新图标预览（无自定义图标时）
let urlPreviewTimer = null;
$('#f-url').addEventListener('input', () => {
  draft.url = $('#f-url').value.trim();
  if (draft.icon) return; // 自定义上传的不动
  clearTimeout(urlPreviewTimer);
  urlPreviewTimer = setTimeout(() => {
    draft.iconUrl = autoIconUrl(draft.url);
    renderDraftIcon();
  }, 400);
});

$('#dlg-cancel').addEventListener('click', () => dlg.close());
dlg.addEventListener('close', () => { draft = null; editScope = 'app'; editTopKey = null; q.focus(); });

$('#dlg-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#f-name').value.trim();
  let url = $('#f-url').value.trim();
  if (!name || !url) return;
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  const entry = { id: newId(), name, url }; // 布局大小在右键菜单里调，弹窗不管
  if (draft.icon) entry.icon = draft.icon; // 上传的自定义图标（dataURL）
  else entry.iconUrl = draft.iconUrl || autoIconUrl(url); // 优先探测到的图标地址

  if (editScope === 'top') {
    // 常用项：写入 topPins 覆盖层（chrome.topSites 只读，无法直接改）
    const pin = { title: entry.name, url: entry.url };
    if (entry.icon) pin.icon = entry.icon;
    else pin.iconUrl = entry.iconUrl;
    const i = state.topPins.findIndex((s) => normUrl(s.url) === editTopKey);
    if (i >= 0) state.topPins[i] = pin;
    else state.topPins.unshift(pin);
    // 显式固定后从隐藏名单恢复，避免编辑过的项仍不显示
    state.hiddenTop = state.hiddenTop.filter((u) => u !== editTopKey);
    await save();
    renderTopSites();
    dlg.close();
    if (state.currentUser?.username) syncUserFile();
    return;
  }

  if (editIdx == null) state.shortcuts.push(entry);
  else state.shortcuts[editIdx] = { ...state.shortcuts[editIdx], ...entry };
  await save();
  renderGrid();
  renderDock();
  dlg.close();
  // 登录用户：标签增改后自动同步配置到云端（未登录不同步）
  if (state.currentUser?.username) syncUserFile();
});

// 自动获取的图标地址：站点 favicon（faviconImg 渲染链的第一级）
function autoIconUrl(url) {
  try {
    return new URL(url).origin + '/favicon.ico';
  } catch {
    return '';
  }
}

// 把当前配置快照推到登录用户的用户文件（后台静默，不阻塞界面）
let syncUserFileTimer = null;
// 登录后缓存的用户文件路径；有缓存时同步只推 1 个文件（用户配置），
// 免拉免推 userList.json（那两个请求只有首次定位路径时才需要）
let userFilePathCache = null;
// 立即把当前本地快照写入登录用户的配置 json（删除/拖拽后需真实反映空状态）
async function syncUserFileNow() {
  if (!state.currentUser?.username || !CLOUD.token) return false;
  try {
    const user = state.currentUser.username;
    let path = userFilePathCache;
    if (!path) {
      // 首次同步：拉最新 userList 定位 config 路径（避免内存数组覆盖别的条目）
      const list = await USERS.pull();
      const entry = list.users.find((u) => u.username === user);
      if (entry?.config) {
        path = entry.config.replace(/^\//, '');
      } else {
        path = USER_FILE.fileName(user, Math.floor(Date.now() / 1000));
        if (entry) entry.config = `/${path}`;
        else list.users.push({ username: user, registeredAt: new Date().toISOString(), config: `/${path}` });
        await USERS.push(list); // 仅首次创建/补 config 时才推 userList
      }
      userFilePathCache = path; // 记住路径，后续同步不再碰 userList
    }
    const snap = USER_FILE.snapshot(user);
    snap.lastLoginAt = new Date().toISOString();
    await USER_FILE.write(path, snap);
    return true;
  } catch { return false; /* 静默失败：同步不影响本地使用 */ }
}
// 防抖包装：连续操作只同步最后一次
function syncUserFile() {
  if (!state.currentUser?.username || !CLOUD.token) return;
  clearTimeout(syncUserFileTimer);
  syncUserFileTimer = setTimeout(syncUserFileNow, 800);
}

/* ---------- 跨区域拖拽 ---------- */

// 统一数据格式：{ zone: 'app'|'dock'|'top', i, p }
// app: 应用网格内移动/换位；dock: Dock 排序或拖回网格；
// top: 常用网站拖入网格/Dock（复制一份，topSites 只读不动）
let drag = null;
if (typeof window !== 'undefined') {
  Object.defineProperty(window, '__dragState', { get: () => drag, configurable: true }); // 调试观测点
}
let markEl = null;

function dragDataOf(e) {
  const t = e.target.closest('[draggable="true"]');
  if (!t) return null;
  if (t.classList.contains('dock-item') && t.dataset.i != null) {
    return { zone: 'dock', i: Number(t.dataset.i), p: Number(t.dataset.p) };
  }
  if (t.classList.contains('tile') && !t.classList.contains('add') && t.dataset.i != null) {
    return { zone: 'app', i: Number(t.dataset.i) };
  }
  if (t.classList.contains('ts-cell') && t.dataset.u != null) {
    return { zone: 'top', i: Number(t.dataset.u) };
  }
  return null;
}

function clearMarks() {
  markEl?.classList.remove('drop-target');
  markEl = null;
  document.querySelectorAll('.dragging').forEach((n) => n.classList.remove('dragging'));
}

document.addEventListener('dragstart', (e) => {
  const d = dragDataOf(e);
  if (!d) return;
  drag = d;
  const sourceEl = e.target.closest('[draggable="true"]');
  sourceEl.classList.add('dragging');
  e.dataTransfer.effectAllowed = 'move'; // 三区互通均为 move：拖走后源区不再显示
  e.dataTransfer.setData('text/plain', JSON.stringify(d));
  // 使用浏览器原生 drag image（OS 合成器渲染，物理上无残影；自绘跟随体在
  // webview 里与 backdrop-filter 卡片叠加会产生渲染烙印）
});

/* ---------- 三区 move 辅助 ---------- */

// 从「常用」拖出：加入隐藏名单，使源区不再显示（浏览器 topSites 只读，改用本地过滤）
function hideFromTop(url) {
  const key = normUrl(url);
  if (key && !state.hiddenTop.includes(key)) state.hiddenTop.push(key);
  // 若它同时是用户固定项，也一并移除，避免残留
  state.topPins = state.topPins.filter((s) => normUrl(s.url) !== key);
}

// 拖入「常用」：从应用/Dock 彻底移除，登记为固定项，并从隐藏名单恢复
function moveToTop(shortcut) {
  const key = normUrl(shortcut.url);
  if (!key) return;
  // 从 shortcuts 与 dock 同时摘除（dock 成员本就是 shortcuts 的引用）
  const i = state.shortcuts.findIndex((s) => s.id === shortcut.id);
  if (i >= 0) state.shortcuts.splice(i, 1);
  state.dock = state.dock.filter((id) => id !== shortcut.id);
  state.hiddenTop = state.hiddenTop.filter((u) => u !== key);
  const title = (shortcut.name || domOf(shortcut.url) || '网站').slice(0, 24);
  state.topPins = state.topPins.filter((s) => normUrl(s.url) !== key);
  state.topPins.unshift({ title, url: shortcut.url });
}

// 从常用项创建/复用一个应用条目（拖去应用或 Dock 时的落点数据）
function shortcutFromTop(src) {
  let entry = state.shortcuts.find((s) => normUrl(s.url) === normUrl(src.url));
  if (!entry) {
    entry = { id: newId(), name: (src.title || domOf(src.url) || '网站').slice(0, 16), url: src.url, size: '1x1' };
    state.shortcuts.push(entry);
  }
  return entry;
}

// 网格：接收 app 排序、dock 拖回、top 拖入
grid.addEventListener('dragover', (e) => {
  if (!drag) return;
  if (e.target.closest('.tile.fixed')) { clearMarks(); return; } // 固定标签不接受拖放
  const addTile = e.target.closest('.tile.add');
  const t = e.target.closest('.tile:not(.add):not(.fixed)');
  if (t) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (markEl !== t) { clearMarks(); markEl = t; t.classList.add('drop-target'); }
  } else if (addTile || e.target.closest('.grid')) {
    // 空白处 / 添加块：追加到网格末尾
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (markEl !== grid) { clearMarks(); markEl = grid; grid.classList.add('drop-target'); }
  }
});
grid.addEventListener('drop', async (e) => {
  if (!drag) return;
  if (e.target.closest('.tile.fixed')) return; // 固定标签不接受拖放
  const t = e.target.closest('.tile:not(.add):not(.fixed)');
  const toGridEnd = !t;
  if (!t && !e.target.closest('.grid')) return;
  e.preventDefault();

  const d = drag;
  drag = null;
  clearMarks();

  if (d.zone === 'app') {
    // 用 id 定位目标（移除拖拽项后索引会变，id 稳定）
    const targetId = t ? state.shortcuts[Number(t.dataset.i)]?.id : null;
    if (targetId && targetId === state.shortcuts[d.i]?.id) return; // 拖回自己
    const [moved] = state.shortcuts.splice(d.i, 1);
    if (targetId) {
      const to = state.shortcuts.findIndex((s) => s.id === targetId);
      state.shortcuts.splice(to < 0 ? state.shortcuts.length : to, 0, moved); // 插到目标前面
    } else {
      state.shortcuts.push(moved); // 拖到空白处：排到末尾
    }
    await save();
    renderGrid();
  } else if (d.zone === 'dock') {
    // Dock 拖回网格：从 Dock 移除，应用回到网格
    const id = state.shortcuts[d.i]?.id;
    if (id) {
      state.dock.splice(d.p, 1);
      await save();
      renderGrid();
      renderDock();
    }
  } else if (d.zone === 'top') {
    const src = topSitesCache[d.i];
    if (!src) return;
    // move：常用项隐藏，落点创建/复用应用；已在 dock 的移到网格则需从 dock 摘除
    const entry = shortcutFromTop(src);
    if (state.dock.includes(entry.id)) state.dock = state.dock.filter((id) => id !== entry.id);
    if (!toGridEnd) {
      const cur = state.shortcuts.indexOf(entry);
      const to = Number(t.dataset.i);
      if (cur >= 0 && cur !== to) {
        state.shortcuts.splice(cur, 1);
        state.shortcuts.splice(Math.min(to, state.shortcuts.length), 0, entry);
      }
    } else {
      const cur = state.shortcuts.indexOf(entry);
      if (cur >= 0) state.shortcuts.push(...state.shortcuts.splice(cur, 1));
    }
    hideFromTop(src.url);
    await save();
    renderGrid();
    renderDock();
    renderTopSites();
  }
});

// Dock：接收 app 拖入、dock 排序、top 拖入
dock.addEventListener('dragover', (e) => {
  if (!drag) return;
  if (drag.zone === 'app' && state.dock.length >= DOCK_MAX) return; // 已满
  if (drag.zone === 'top') {
    // 常用拖入前先确认容量（含即将复用的应用条目）
    const src = topSitesCache[drag.i];
    const reused = src && state.shortcuts.some((s) => normUrl(s.url) === normUrl(src.url) && state.dock.includes(s.id));
    if (!reused && state.dock.length >= DOCK_MAX) return;
  }
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  if (markEl !== dock) { clearMarks(); markEl = dock; dock.classList.add('drop-target'); }
});
dock.addEventListener('drop', async (e) => {
  if (!drag) return;
  if (!e.target.closest('.dock')) return;
  e.preventDefault();

  const d = drag;
  drag = null;
  clearMarks();

  let p = Number(e.target.closest('.dock-item')?.dataset.p ?? state.dock.length);
  if (Number.isNaN(p)) p = state.dock.length;

  if (d.zone === 'app') {
    const id = state.shortcuts[d.i]?.id;
    if (!id || state.dock.includes(id)) return;
    if (state.dock.length >= DOCK_MAX) { toast(`Dock 最多放 ${DOCK_MAX} 个应用`); return; }
    state.dock.splice(Math.min(p, state.dock.length), 0, id);
  } else if (d.zone === 'dock') {
    if (d.p === p) return;
    const [id] = state.dock.splice(d.p, 1);
    const adjusted = d.p < p ? p - 1 : p;
    state.dock.splice(Math.max(0, Math.min(adjusted, state.dock.length)), 0, id);
  } else if (d.zone === 'top') {
    const src = topSitesCache[d.i];
    if (!src) return;
    // move：常用项隐藏；复用已存在的应用条目，避免重复
    const entry = shortcutFromTop(src);
    if (!state.dock.includes(entry.id)) {
      if (state.dock.length >= DOCK_MAX) { toast(`Dock 最多放 ${DOCK_MAX} 个应用`); return; }
      state.dock.splice(Math.min(p, state.dock.length), 0, entry.id);
    }
    hideFromTop(src.url);
    await save();
    renderGrid();
    renderDock();
    renderTopSites();
    return;
  }
  await save();
  renderGrid();
  renderDock();
});

// 常用区：接收 app / dock 拖入（回常用），move 语义——源区不再显示
const topsitesEl = $('#topsites');
topsitesEl.addEventListener('dragover', (e) => {
  if (!drag || (drag.zone !== 'app' && drag.zone !== 'dock')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'move';
  if (markEl !== topsitesEl) { clearMarks(); markEl = topsitesEl; topsitesEl.classList.add('drop-target'); }
});
topsitesEl.addEventListener('drop', async (e) => {
  if (!drag || (drag.zone !== 'app' && drag.zone !== 'dock')) return;
  e.preventDefault();
  const d = drag;
  drag = null;
  clearMarks();
  const shortcut = state.shortcuts[d.i];
  if (!shortcut) return;
  moveToTop(shortcut);
  await save();
  renderGrid();
  renderDock();
  renderTopSites();
});


document.addEventListener('dragend', () => {
  drag = null;
  clearMarks();
});
// 拖拽中断的兜底清理（dragend 一定会触发；blur 兜底覆盖极端情况）
window.addEventListener('blur', () => {
  drag = null;
  clearMarks();
});

/* ---------- 壁纸 ---------- */

const wall = $('#wall');

function applyWallpaper() {
  const w = state.wallpaper;
  let bg = '';
  if (w.type === 'preset') bg = PRESETS[w.value]?.css || '';
  else if ((w.type === 'random' || w.type === 'daily' || w.type === 'custom') && w.cache?.url) {
    // daily/custom 为旧版遗留，同样按缓存 URL 展示
    bg = `url("${w.cache.url}") center/cover no-repeat`;
  }
  wall.style.background = bg;
  document.body.classList.toggle('has-image', !!bg);
  paintSwatches();
}

function paintSwatches() {
  const box = $('#swatches');
  box.textContent = '';
  PRESETS.forEach((p, i) => {
    const selected =
      (state.wallpaper.type === 'default' && i === 0) ||
      (state.wallpaper.type === 'preset' && state.wallpaper.value === i);
    const s = el('div', 'swatch' + (selected ? ' sel' : ''));
    if (i === 0) {
      s.classList.add('none');
      s.textContent = '默认';
    } else {
      s.style.background = p.css;
    }
    s.title = p.name;
    s.addEventListener('click', () => {
      state.wallpaper = { ...state.wallpaper, type: i === 0 ? 'default' : 'preset', value: i };
      save({ silent: true });
      applyWallpaper();
    });
    box.appendChild(s);
  });
}

// itab 随机壁纸：点击切换时请求新图并缓存，开页直接用缓存不发请求
let randomLoading = false;
/* ---------- 接口配置（壁纸/天气，多接口 + 参数控制用哪个） ----------
   存于 qtab.json 的 apiConfig 字段，同步时随云端下发给所有设备：
   {
     wallpaperApis: [ { name, url } ... ],   // 壁纸接口候选列表
     wallpaperActive: 0,                      // 当前使用的壁纸接口下标
     weatherApis:  [ { name, url } ... ],     // 天气接口候选列表
     weatherActive: 0                         // 当前使用的天气接口下标
   }
   url 中可用 {w} {h} 占位（替换为屏幕宽高）。接口响应格式约定：
   壁纸 → { code:200, data:<图片url> } 或纯字符串 url；
   天气 → { code:200, data:{ temp, city, text } } 或 { current_weather:{temperature} }（Open-Meteo 兼容） */
const BUILTIN_WALLPAPER_APIS = [
  { name: 'iTab 壁纸', url: 'https://base.itab.link/wallpaper/random?lang=cn&sr={w}x{h}' },
];
const BUILTIN_WEATHER_APIS = [
  { name: 'Open-Meteo', url: 'https://api.open-meteo.com/v1/forecast?latitude=39.9&longitude=116.4&current_weather=true' },
];

// 归一化云端下发的接口配置（空缺/非法时回退内置）
function normApiConfig(cfg) {
  const okList = (arr) => Array.isArray(arr) && arr.filter((a) => a && typeof a.url === 'string' && a.url.startsWith('http'));
  const wallpaperApis = okList(cfg?.wallpaperApis)?.length ? okList(cfg.wallpaperApis) : BUILTIN_WALLPAPER_APIS;
  const weatherApis = okList(cfg?.weatherApis)?.length ? okList(cfg.weatherApis) : BUILTIN_WEATHER_APIS;
  return {
    wallpaperApis,
    wallpaperActive: Math.min(Math.max(0, cfg?.wallpaperActive | 0), wallpaperApis.length - 1),
    weatherApis,
    weatherActive: Math.min(Math.max(0, cfg?.weatherActive | 0), weatherApis.length - 1),
  };
}

let apiConfig = normApiConfig(null); // 运行时配置（init 时从云端/存储恢复）

// 用激活的壁纸接口拉一张随机壁纸
async function loadRandomWallpaper() {
  if (randomLoading) return false;
  randomLoading = true;
  const btn = $('#btn-random');
  btn.disabled = true;
  const origText = btn.textContent;
  btn.textContent = '切换中…';
  try {
    const api = apiConfig.wallpaperApis[apiConfig.wallpaperActive] || BUILTIN_WALLPAPER_APIS[0];
    const url = api.url
      .replace('{w}', String(window.screen?.width || 1920))
      .replace('{h}', String(window.screen?.height || 1080));
    const res = await fetch(PROXY.api(url));
    // 三种响应格式兼容：
    // ① 图片二进制（content-type: image/*）→ 直接用请求 URL 当壁纸
    // ② JSON {code:200, data:<url>, thumb?}（itab 风格）
    // ③ JSON 纯字符串 url
    const contentType = res.headers.get('content-type') || '';
    let img = null;
    let thumb = '';
    if (contentType.startsWith('image/')) {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      img = res.url || url; // 重定向后的最终 URL（如 picsum → fastly）
    } else {
      let j;
      try { j = await res.json(); } catch { throw new Error(`HTTP ${res.status}`); }
      // 兼容多种 JSON 结构：
      // ① j.data 是字符串 url（itab 风格）
      // ② j.data.wallpaper 是 url（wzapi 风格：{status, data:{wallpaper, id, timestamp}}）
      if (j && typeof j === 'object' && j.data && typeof j.data === 'object' && j.data.wallpaper) {
        img = j.data.wallpaper;
      } else if (j && typeof j === 'object' && j.data && typeof j.data === 'string') {
        img = j.data;
      } else if (typeof j === 'string') {
        img = j;
      }
      thumb = (j && j.thumb) || '';
    }
    if (!img || !/^https?:/.test(img)) throw new Error('bad response');
    state.wallpaper = { type: 'random', value: 0, cache: { url: img, thumb } };
    await save({ silent: true }); // 壁纸切换不触发云同步
    applyWallpaper();
    return true;
  } catch {
    toast('壁纸获取失败，请检查网络');
    return false;
  } finally {
    randomLoading = false;
    btn.disabled = false;
    btn.textContent = origText;
  }
}

// 用激活的天气接口拉当前天气（返回 {temp, city} 或 null）
// 注意：函数名不能叫 loadWeather —— 会覆盖上面主流程的 loadWeather（同名声明后者胜出），
// 那样云笔记里的天气块就永远不渲染了。
async function fetchWeatherFromApi() {
  try {
    const api = apiConfig.weatherApis[apiConfig.weatherActive] || BUILTIN_WEATHER_APIS[0];
    const res = await fetch(PROXY.api(api.url));
    if (!res.ok) return null;
    const j = await res.json();
    // 兼容两种响应：{code:200,data:{temp,city,text}} / Open-Meteo 的 current_weather
    if (j && typeof j === 'object' && j.data && typeof j.data === 'object') {
      return { temp: j.data.temp, city: j.data.city || '', text: j.data.text || '' };
    }
    if (j && j.current_weather) {
      return { temp: Math.round(j.current_weather.temperature), city: '', text: '' };
    }
    return null;
  } catch {
    return null;
  }
}

$('#btn-random').addEventListener('click', loadRandomWallpaper);

/* ---------- 云同步（CNB QTabData 仓库） ---------- */

// CNB 的 OpenAPI 没有文件写入端点，唯一写路径是 git Smart HTTP push。
// 这里实现最小 git 客户端：本地组 blob/tree/commit 对象 → packfile → POST git-receive-pack。
// 数据文件放仓库根 qtab.json；令牌由用户在控制中心粘贴，存本地不进仓库。

const GIT = {
  // sha1(text) → hex
  sha1Hex(text) {
    const data = new TextEncoder().encode(text);
    return crypto.subtle.digest('SHA-1', data).then((buf) =>
      [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
    );
  },

  // git 对象 = "<type> <size>\0<content>"，sha1 对整体计算；content 可以是 string 或 Uint8Array
  async objSha(type, content) {
    const body = typeof content === 'string' ? new TextEncoder().encode(content) : content;
    const head = new TextEncoder().encode(`${type} ${body.length}\0`);
    const all = new Uint8Array(head.length + body.length);
    all.set(head);
    all.set(body, head.length);
    const buf = await crypto.subtle.digest('SHA-1', all);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  },

  // tree 条目：mode<space>name\0<20字节二进制sha>（sha 是原始字节，不是 hex！）
  // entries: [{ mode?, name, shaHex }]，支持 blob(100644) 和子目录(40000) 条目
  async buildTreeContent(entries) {
    const parts = [];
    for (const { mode = '100644', name, shaHex } of entries) {
      parts.push(new TextEncoder().encode(`${mode} ${name}\0`));
      parts.push(Uint8Array.from(shaHex.match(/.{2}/g).map((h) => parseInt(h, 16))));
    }
    const total = parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(total);
    let off = 0;
    for (const p of parts) { out.set(p, off); off += p.length; }
    return out; // Uint8Array
  },

  // git tree 条目排序：名字按字节序，但目录名等效于带尾部 '/' 参与比较
  sortTreeEntries(entries) {
    return [...entries].sort((a, b) => {
      const an = a.mode === '40000' ? `${a.name}/` : a.name;
      const bn = b.mode === '40000' ? `${b.name}/` : b.name;
      return an < bn ? -1 : an > bn ? 1 : 0;
    });
  },

  // zlib deflate（压缩对象用）； cows 无 CompressionStream 时退回 store 模式不可行，
  // Chrome 80+ 支持 DecompressionStream，CompressionStream 需要 Chrome 103+
  async deflate(bytes) {
    const cs = new CompressionStream('deflate');
    const writer = cs.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const chunks = [];
    const reader = cs.readable.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    const total = chunks.reduce((n, c) => n + c.length, 0);
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) { out.set(c, off); off += c.length; }
    return out;
  },

  // 构建 packfile：objects = [{ type, content(string|Uint8Array) }]，全量无 delta
  async packAsync(objects) {
    const enc = new TextEncoder();
    const types = { commit: 1, tree: 2, blob: 3 };
    const parts = [];
    const head = new Uint8Array(12);
    head.set(enc.encode('PACK'), 0);
    new DataView(head.buffer).setUint32(4, 2);
    new DataView(head.buffer).setUint32(8, objects.length);
    parts.push(head);

    for (const obj of objects) {
      const content = typeof obj.content === 'string' ? enc.encode(obj.content) : obj.content;
      let size = content.length;
      let first = (types[obj.type] << 4) | (size & 0x0f);
      size >>= 4;
      const hdr = [];
      while (size > 0) {
        hdr.push(first | 0x80);
        first = size & 0x7f;
        size >>= 7;
      }
      hdr.push(first);
      parts.push(new Uint8Array(hdr));
      parts.push(await GIT.deflate(content));
    }

    // 尾部 20 字节：全部内容的 sha1
    const all = parts.reduce((n, p) => n + p.length, 0);
    const bodyBuf = new Uint8Array(all);
    let off = 0;
    for (const p of parts) { bodyBuf.set(p, off); off += p.length; }
    const digest = await crypto.subtle.digest('SHA-1', bodyBuf);
    const out = new Uint8Array(bodyBuf.length + 20);
    out.set(bodyBuf);
    out.set(new Uint8Array(digest), bodyBuf.length);
    return out;
  },

  // pkt-line 编码（按 UTF-8 字节计长）
  pktLine(str) {
    const len = new TextEncoder().encode(str).length + 4;
    return `${len.toString(16).padStart(4, '0')}${str}`;
  },

  // 更新远端分支：读取远端 refs → 构建命令流 → 生成 packfile → POST
  async pushFile({ repoUrl, token, branch, filePath, content, message }) {
    const enc = new TextEncoder();
    const auth = { Authorization: `Bearer ${token}` };

    // 1. 对象：blob
    const blobSha = await GIT.objSha('blob', content);
    const fileName = filePath.split('/').pop();

    // 2. 拿远端当前 commit（父提交；空仓库无），并拉取父提交的 tree 以保留其他文件
    //    （否则每次 push 生成只含单文件的全新 tree，会把仓库里其他文件挤掉）
    const refsRes = await fetch(PROXY.git(`${repoUrl}/info/refs?service=git-receive-pack`), { headers: auth });
    if (!refsRes.ok) throw new Error(`refs HTTP ${refsRes.status}`);
    const advText = await refsRes.text();
    let parentSha = null;
    let capabilities = '';
    let pos = 0;
    while (pos < advText.length) {
      const len = parseInt(advText.slice(pos, pos + 4), 16);
      if (!len) { pos += 4; continue; }
      const line = advText.slice(pos + 4, pos + len);
      pos += len;
      const clean = line.replace(/[\s\u0000]+$/, '');
      const nul = clean.indexOf('\u0000');
      const head = nul >= 0 ? clean.slice(0, nul) : clean;
      if (nul >= 0 && !capabilities) capabilities = clean.slice(nul + 1).trim();
      const mm = head.match(/^([0-9a-f]{40}) refs\/heads\/(.+?)\s*$/);
      if (mm && mm[2] === branch) parentSha = mm[1];
    }

    // 3. 构建新 tree：远端已有条目（其他文件与子目录）+ 本次文件条目
    //    contents API 用 commit sha 做 ref（tree sha 会 500）。
    //    支持子目录：filePath 含 / 时构造嵌套 tree（如 users/xxx.json）
    //    请求优化：contents API 列目录时每个条目自带 git blob/tree sha（与 raw 内容
    //    计算结果一致，已实测），未改动的文件直接复用该 sha——不再逐个 raw 拉内容，
    //    每次 push 的仓库请求从 O(文件数) 降到 O(目录深度)。
    //    注意：非 thin pack 必须自包含——tree 引用的每个对象都要在 pack 里；
    //    复用 sha 的对象不进 pack，但服务器已有该 sha 的对象（sha 相同即内容相同），
    //    实测 CNB receive-pack 接受。若日后报 missing objects，再恢复逐文件 raw 拉取。
    const pathParts = filePath.split('/');
    const rootEntries = []; // [{ mode, name, shaHex }]，目录条目 mode=40000
    const packedObjShas = new Set([blobSha]); // 本次 pack 里实际携带的对象
    const objectsToPack = [{ type: 'blob', content }]; // 新 blob 总是要传
    // 本次会话已写入的文件 → {sha, content}：同一次 push 链里重复遇到时
    // 用内存值（防远端 API 滞后读到旧内容），且该 blob 必然已在 pack 里
    const localWrites = new Map([[filePath, { sha: blobSha, content }]]);

    async function fetchDir(dirPath) {
      const res = await fetch(PROXY.api(`https://api.cnb.cool/${CLOUD.repo}/-/git/contents/${dirPath}?ref=${parentSha}`), {
        headers: { Authorization: auth.Authorization, Accept: 'application/json' },
      });
      return res.ok ? res.json() : null;
    }

    // 把目录列表转成 tree 条目
    async function entriesFromDir(dirPath, opts = {}) {
      const d = await fetchDir(dirPath);
      if (!d) return null;
      const entries = [];
      for (const e of d.entries || []) {
        if (opts.skipName && e.name === opts.skipName) continue; // 将被新条目替换
        if (e.type === 'blob') {
          const fullPath = `${dirPath}/${e.name}`;
          const local = localWrites.get(fullPath);
          // 本会话写过：用内存 sha（防远端 API 滞后）；否则直接复用列表 sha
          entries.push({ mode: '100644', name: e.name, shaHex: local ? local.sha : e.sha });
        } else if (e.type === 'tree') {
          const subTree = await fetchTreeRecursive(`${dirPath}/${e.name}`);
          if (subTree) {
            const subSha = await GIT.objSha('tree', subTree);
            if (!packedObjShas.has(subSha)) {
              objectsToPack.push({ type: 'tree', content: subTree });
              packedObjShas.add(subSha);
            }
            entries.push({ mode: '40000', name: e.name, shaHex: subSha });
          }
        }
      }
      return entries.length ? entries : null;
    }

    // 递归处理远端子目录 → 返回该目录的新 tree 内容（Uint8Array）
    async function fetchTreeRecursive(dirPath) {
      const entries = await entriesFromDir(dirPath);
      if (!entries) return null;
      return await GIT.buildTreeContent(GIT.sortTreeEntries(entries));
    }

    if (parentSha) {
      const tRes = await fetch(PROXY.api(`https://api.cnb.cool/${CLOUD.repo}/-/git/contents?ref=${parentSha}`), {
        headers: { Authorization: auth.Authorization, Accept: 'application/json' },
      });
      if (tRes.ok) {
        const t = await tRes.json();
        // 跳过：本次要覆盖的根文件，以及新文件路径的顶层目录（其新 sha 由嵌套 tree 生成）
        const topDir = pathParts.length > 1 ? pathParts[0] : null;
        for (const e of t.entries || []) {
          if (e.name === filePath || (topDir && e.name === topDir)) continue;
          if (e.type === 'blob') {
            const local = localWrites.get(e.name);
            const shaHex = local ? local.sha : e.sha; // 复用列表 sha，本地写过用内存 sha
            rootEntries.push({ mode: '100644', name: e.name, shaHex });
          } else if (e.type === 'tree') {
            const subTree = await fetchTreeRecursive(e.name);
            if (subTree) {
              const subSha = await GIT.objSha('tree', subTree);
              if (!packedObjShas.has(subSha)) {
                objectsToPack.push({ type: 'tree', content: subTree });
                packedObjShas.add(subSha);
              }
              rootEntries.push({ mode: '40000', name: e.name, shaHex: subSha });
            }
          }
        }
      }
    }

    let childSha = blobSha;
    let childName = pathParts[pathParts.length - 1];
    // 自底向上：为每一级目录构造 tree 对象
    for (let i = pathParts.length - 2; i >= 0; i--) {
      const dirName = pathParts[i];
      const dirPath = pathParts.slice(0, i + 1).join('/');
      let dirEntries = [];
      if (parentSha) {
        const fetched = await entriesFromDir(dirPath, { skipName: childName });
        if (fetched) dirEntries = fetched;
      }
      // child 条目：第一轮是文件（blob），之后是子目录 tree
      const isDir = i < pathParts.length - 2;
      dirEntries.push({ mode: isDir ? '40000' : '100644', name: childName, shaHex: childSha });
      const sorted = GIT.sortTreeEntries(dirEntries);
      const treeContent = await GIT.buildTreeContent(sorted);
      childSha = await GIT.objSha('tree', treeContent);
      objectsToPack.push({ type: 'tree', content: treeContent });
      childName = dirName;
    }
    // 根条目：单文件（无子目录路径）时是 blob；带子目录时是目录 tree
    if (pathParts.length === 1) {
      rootEntries.push({ mode: '100644', name: childName, shaHex: childSha });
    } else {
      rootEntries.push({ mode: '40000', name: childName, shaHex: childSha });
    }
    const rootSorted = GIT.sortTreeEntries(rootEntries);
    const rootTreeContent = await GIT.buildTreeContent(rootSorted);
    const treeSha = await GIT.objSha('tree', rootTreeContent);

    // 4. commit 对象
    const author = 'QTab Sync <qtab@sync>';
    const ts = Math.floor(Date.now() / 1000);
    const tz = '+0800';
    const commitLines = [
      `tree ${treeSha}`,
      parentSha ? `parent ${parentSha}` : null,
      `author ${author} ${ts} ${tz}`,
      `committer ${author} ${ts} ${tz}`,
      '',
      message,
      '',
    ].filter((l) => l !== null);
    const commitContent = commitLines.join('\n');
    const commitSha = await GIT.objSha('commit', commitContent);

    // 5. packfile：按拓扑序排列（blob 在前，tree 由浅入深，commit 最后）——
    //    CNB 的 receive-pack 校验对对象顺序敏感：tree 引用的 blob 必须先于 tree 出现
    const treeObjs = objectsToPack.filter((o) => o.type === 'tree');
    const blobObjs = objectsToPack.filter((o) => o.type === 'blob');
    const pack = await GIT.packAsync([
      ...blobObjs,
      ...treeObjs,
      { type: 'tree', content: rootTreeContent },
      { type: 'commit', content: commitContent },
    ]);

    // 6. 命令流：update 命令 + flush-pkt + packfile
    const cmdStr = GIT.pktLine(
      `${parentSha || '0'.repeat(40)} ${commitSha} refs/heads/${branch}\u0000report-status agent=qtab-sync`
    );
    const cmdBuf = enc.encode(cmdStr + '0000');

    const body = new Uint8Array(cmdBuf.length + pack.length);
    body.set(cmdBuf);
    body.set(pack, cmdBuf.length);

    const res = await fetch(PROXY.git(`${repoUrl}/git-receive-pack`), {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/x-git-receive-pack-request' },
      body,
    });
    if (!res.ok) throw new Error(`push HTTP ${res.status}`);
    const respText = await res.text();
    if (/unpack ok/.test(respText) && !/ng refs/.test(respText)) return { commitSha };
    const ng = respText.match(/ng refs\/heads\/\S+\s+([^\n]+)/);
    throw new Error(ng ? `远端拒绝：${ng[1]}` : '远端响应异常');
  },
};

// 数据文件放仓库根 qtab.json
// 内置 CNB 访问令牌（qtabkey），免手动输入；如需换号，仍可在输入框粘贴覆盖
const BUILTIN_TOKEN = 'auAJWyWcUtm1b36fX4yQbqleSiH';

// 扩展环境检测：扩展页面（含 newtab/popup）必有 chrome.runtime.id，
// 与 storage 权限解耦（避免 storage 权限缺失时误判为预览）
const isExtension = typeof chrome !== 'undefined' && !!(chrome.runtime && chrome.runtime.id);
const PROXY = {
  // 只有 CNB 域名走预览代理；第三方接口（picsum/open-meteo 等自带 CORS）直连
  api: (url) => (isExtension || !url.startsWith('https://api.cnb.cool/')
    ? url : url.replace('https://api.cnb.cool/', '/cnb-api/')),
  git: (url) => (isExtension ? url : url.replace('https://cnb.cool/', '/cnb-git/')),
};

const CLOUD = {
  repo: 'QTab-s/QTabData',
  file: 'qtab.json',
  repoUrl: 'https://cnb.cool/QTab-s/QTabData.git',
  api: (path) => PROXY.api(`https://api.cnb.cool/${CLOUD.repo}/-/git/${path}`),
  token: BUILTIN_TOKEN,

  status(msg, cls = '') {
    const el = $('#sync-status');
    el.textContent = msg;
    el.className = `sync-status ${cls}`;
  },

  headers() {
    return { Authorization: `Bearer ${CLOUD.token}`, 'Content-Type': 'application/json' };
  },

  // 拉取云端数据
  async pull() {
    const res = await fetch(CLOUD.api(`raw/main/${CLOUD.file}`), { headers: CLOUD.headers() });
    if (res.status === 404) return null; // 云端还没有数据
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  },

  // 推送：走 git Smart HTTP
  async push(data) {
    await GIT.pushFile({
      repoUrl: CLOUD.repoUrl,
      token: CLOUD.token,
      branch: 'main',
      filePath: CLOUD.file,
      content: JSON.stringify(data, null, 2),
      message: `sync ${new Date().toISOString()}`,
    });
    return true;
  },
};

async function cloudPull() {
  if (!CLOUD.token) { CLOUD.status('令牌未配置', 'err'); return; }
  CLOUD.status('拉取中…');
  try {
    const remote = await CLOUD.pull();
    if (!remote) {
      CLOUD.status('云端暂无数据，点「同步」上传', 'warn');
      return;
    }
    // 内置固定标签：从 qtab.json 的 fixed 字段读取，规范化为 title/url/iconUrl（UI 不可改）
    if (Array.isArray(remote.fixed) && remote.fixed.length) {
      const normFixed = remote.fixed
        .filter((a) => a && a.url)
        .map((a) => ({
          title: a.title || a.name || domOf(a.url) || '网站',
          url: a.url,
          iconUrl: a.iconUrl || a.icon || autoIconUrl(a.url),
        }));
      if (normFixed.length) {
        fixedApps = normFixed;
        renderGrid();
      }
    }
    // 接口配置（壁纸/天气）：云端下发即全局生效，多设备共用同一套接口
    if (remote.apiConfig) {
      apiConfig = normApiConfig(remote.apiConfig);
      localStorage.setItem('qtab-apiConfig', JSON.stringify(remote.apiConfig));
    }
    // 合并策略：云端 shortcuts 数量多则采用云端（简单版），否则保留本地
    const remoteCount = (remote.shortcuts || []).length;
    const localCount = state.shortcuts.length;
    if (remoteCount > localCount) {
      state.shortcuts = remote.shortcuts;
      state.dock = remote.dock || [];
      migrateFix();
      await save();
      renderGrid();
      renderDock();
      CLOUD.status(`已拉取云端（${remoteCount} 个应用）`, 'ok');
    } else {
      CLOUD.status(`云端 ${remoteCount} 个 ≤ 本地 ${localCount} 个，未变更`, 'warn');
    }
  } catch (e) {
    CLOUD.status(`拉取失败：${e.message}`, 'err');
  }
}

async function cloudPush() {
  if (!CLOUD.token) { CLOUD.status('令牌未配置', 'err'); return; }
  CLOUD.status('上传中…');
  try {
    // 先自省令牌，给出可操作的错误提示
    const intro = await fetch(PROXY.api('https://api.cnb.cool/user/token/introspect'), { headers: CLOUD.headers() });
    if (intro.ok) {
      const info = await intro.json();
      const scopes = info.scopes || [];
      if (!scopes.includes('repo-code:rw')) {
        throw new Error(
          `令牌类型 ${info.token_type}，权限 ${scopes.join(',') || '无'}，缺少 repo-code:rw（仓库代码读写）。` +
          `请在 CNB「设置-访问令牌」新建令牌并勾选 repo-code:rw（deploy key 无法用于推送）`
        );
      }
    }
    await CLOUD.push({ shortcuts: state.shortcuts, dock: state.dock, engine: state.engine, fixed: fixedApps, apiConfig, savedAt: Date.now() });
    CLOUD.status(`已上传（${state.shortcuts.length} 个应用）`, 'ok');
  } catch (e) {
    CLOUD.status(`上传失败：${e.message}`, 'err');
  }
}

// 修补拉取下来的数据（补 id 等）
function migrateFix() {
  state.shortcuts.forEach((s) => { if (!s.id) s.id = newId(); });
  const ids = new Set(state.shortcuts.map((s) => s.id));
  state.dock = (state.dock || []).filter((id) => ids.has(id));
}

// 一次点击：先推本地，再拉云端对齐（双向同步的简化版）
async function cloudSync() {
  if (!CLOUD.token) { CLOUD.status('令牌未配置', 'err'); return; }
  await cloudPush();
  await cloudPull();
}

$('#sync-btn').addEventListener('click', async () => {
  const user = state.currentUser?.username;
  if (!user) {
    CLOUD.status('请先登录后再同步', 'warn');
    return;
  }
  const btn = $('#sync-btn');
  btn.disabled = true;
  btn.textContent = '同步中…';
  await cloudSync();
  // 同步全局配置后，立即把当前本地标签（含已删空的空状态）写入用户配置 json
  await syncUserFileNow();
  btn.disabled = false;
  btn.textContent = '云同步';
});

/* ---------- 用户注册/登录（MD5 密码，云端 userList.json） ---------- */

// MD5 纯 JS 实现（crypto.subtle 不支持 md5）——RFC 1321 标准算法，
// 已用标准测试向量（''、'a'、'abc'、'123456' 等）逐项校验
const MD5 = (() => {
  const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
  const K = [];
  for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32);

  const add = (x, y) => (x + y) | 0;
  const rotl = (n, b) => ((n << b) | (n >>> (32 - b))) | 0;
  // 32 位字按小端逐字节输出（字节内高位 nibble 在前）
  const hexLE = (n) => {
    let s = '';
    for (let i = 0; i < 4; i++) s += ((n >>> (i * 8 + 4)) & 15).toString(16) + ((n >>> (i * 8)) & 15).toString(16);
    return s;
  };

  return function md5(str) {
    const msg = [...new TextEncoder().encode(str)];
    const bitLen = msg.length * 8;
    // 补位：追加 0x80，补 0 至长度 ≡ 56 (mod 64)，附 64 位小端比特长度
    msg.push(0x80);
    while (msg.length % 64 !== 56) msg.push(0);
    for (let i = 0; i < 8; i++) msg.push(Math.floor(bitLen / 2 ** (i * 8)) & 0xff);

    const h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476];
    for (let ch = 0; ch < msg.length; ch += 64) {
      const M = [];
      for (let i = 0; i < 16; i++) {
        M[i] = msg[ch + i * 4] | (msg[ch + i * 4 + 1] << 8) | (msg[ch + i * 4 + 2] << 16) | (msg[ch + i * 4 + 3] << 24);
      }
      let [A, B, C, D] = h;
      for (let i = 0; i < 64; i++) {
        let F, g;
        if (i < 16) { F = (B & C) | (~B & D); g = i; }
        else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
        else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
        else { F = C ^ (B | ~D); g = (7 * i) % 16; }
        F = (F + A + K[i] + M[g]) | 0;
        A = D; D = C; C = B;
        B = (B + rotl(F, S[i])) | 0;
      }
      h[0] = add(h[0], A); h[1] = add(h[1], B); h[2] = add(h[2], C); h[3] = add(h[3], D);
    }
    return hexLE(h[0]) + hexLE(h[1]) + hexLE(h[2]) + hexLE(h[3]);
  };
})();

// 云端用户列表：复用 CLOUD 的 git push / raw pull
const USERS = {
  file: 'userList.json',

  async pull() {
    const res = await fetch(CLOUD.api(`raw/main/${USERS.file}`), { headers: CLOUD.headers() });
    if (res.status === 404) return { users: [] }; // 首次：空用户表
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    return Array.isArray(j) ? { users: j } : (j.users ? j : { users: [] });
  },

  async push(userList) {
    await GIT.pushFile({
      repoUrl: CLOUD.repoUrl,
      token: CLOUD.token,
      branch: 'main',
      filePath: USERS.file,
      content: JSON.stringify(userList, null, 2),
      message: `user register ${new Date().toISOString()}`,
    });
  },
};

const authDlg = $('#auth-dlg');
let authMode = 'login'; // login | register

// 用户配置文件：users/<用户名>_<注册时间戳>.json
// 注册时创建；登录时更新最后登录时间与本地配置快照
const USER_FILE = {
  dir: 'users',
  // 文件名里的用户名做安全转义（防止 / 等字符构造路径）
  fileName(username, ts) {
    const safeName = username.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_');
    return `${this.dir}/${safeName}_${ts}.json`;
  },

  // 用户配置快照：扁平结构（与需求 JSON 一致）
  snapshot(username) {
    const wallpaperUrl =
      state.wallpaper?.type === 'random' || state.wallpaper?.type === 'daily' || state.wallpaper?.type === 'custom'
        ? (state.wallpaper.cache?.url || null)
        : null;
    return {
      username,
      createdAt: new Date().toISOString(),
      lastLoginAt: new Date().toISOString(),
      wallpaper: wallpaperUrl || '',
      // 所有标签统一三字段：title / url / iconUrl（iconUrl 兜底为上传图标 dataURL 或站点 favicon）
      topSites: (topSitesCache || []).slice(0, 6).map((s) => ({
        title: s.title || '',
        url: s.url,
        iconUrl: s.iconUrl || s.icon || autoIconUrl(s.url),
      })),
      shortcuts: (state.shortcuts || []).map((s) => ({
        title: s.name || s.title || '',
        url: s.url,
        iconUrl: s.iconUrl || s.icon || autoIconUrl(s.url),
      })),
      dock: (state.dock || []).map((id) => {
        const s = (state.shortcuts || []).find((x) => x.id === id);
        return s ? {
          title: s.name || s.title || '',
          url: s.url,
          iconUrl: s.iconUrl || s.icon || autoIconUrl(s.url),
        } : null;
      }).filter(Boolean),
      engine: state.engine || 'baidu',
    };
  },

  // 把用户配置应用回本地 state（登录/换设备时恢复）
  applyToState(snap) {
    if (!snap) return;
    if (Array.isArray(snap.shortcuts) && snap.shortcuts.length) {
      state.shortcuts = snap.shortcuts.map((s) => ({
        id: newId(),
        name: s.title || s.name || '', // 新字段 title，兼容旧 name
        url: s.url,
        size: SIZES.includes(s.size) ? s.size : '1x1',
        iconUrl: s.iconUrl || autoIconUrl(s.url), // 恢复图标地址
      }));
    }
    if (Array.isArray(snap.dock) && snap.dock.length) {
      // dock 存的是 {title,url,iconUrl}，映射回 shortcuts 的 id（兼容旧 name）
      state.dock = snap.dock
        .map((d) => {
          const title = d.title || d.name;
          const found = state.shortcuts.find((s) => s.url === d.url || s.name === title);
          return found ? found.id : null;
        })
        .filter(Boolean);
    }
    if (snap.engine && ENGINES[snap.engine]) state.engine = snap.engine;
    if (snap.wallpaper && typeof snap.wallpaper === 'string') {
      state.wallpaper = { type: 'random', value: 0, cache: { url: snap.wallpaper } };
    }
  },

  // 尝试拉取现有用户文件（按用户名前缀在 users/ 目录里找）
  async findExisting(username) {
    try {
      const res = await fetch(PROXY.api(`https://api.cnb.cool/${CLOUD.repo}/-/git/contents/${this.dir}`), {
        headers: { Authorization: CLOUD.headers().Authorization, Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const tree = await res.json();
      const safeName = username.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_');
      const entry = (tree.entries || []).find((e) => e.type === 'blob' && e.name.startsWith(`${safeName}_`) && e.name.endsWith('.json'));
      return entry ? `${this.dir}/${entry.name}` : null;
    } catch {
      return null; // 目录不存在（还没有任何用户文件）
    }
  },

  // 写用户文件（覆盖已有，或按给定文件名新建）
  async write(path, snapshot) {
    await GIT.pushFile({
      repoUrl: CLOUD.repoUrl,
      token: CLOUD.token,
      branch: 'main',
      filePath: path,
      content: JSON.stringify(snapshot, null, 2),
      message: `user file ${snapshot.username} ${new Date().toISOString()}`,
    });
  },
};

function setAuthMode(mode) {
  authMode = mode;
  $('#tab-login').classList.toggle('sel', mode === 'login');
  $('#tab-register').classList.toggle('sel', mode === 'register');
  $('#auth-submit').textContent = mode === 'login' ? '登录' : '注册';
  $('#auth-error').textContent = '';
}

$('#cc-avatar').addEventListener('click', () => {
  setAuthMode('login');
  authDlg.showModal();
  $('#auth-user').focus();
});
$('#tab-login').addEventListener('click', () => setAuthMode('login'));
$('#tab-register').addEventListener('click', () => setAuthMode('register'));

$('#auth-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const user = $('#auth-user').value.trim();
  const pass = $('#auth-pass').value;
  const err = $('#auth-error');
  if (!user || !pass) return;
  if (!CLOUD.token) {
    err.textContent = '云同步令牌未配置';
    return;
  }
  err.textContent = '处理中…';

  try {
    const list = await USERS.pull();
    const users = list.users;
    const existing = users.find((u) => u.username === user);

    if (authMode === 'register') {
      if (existing) {
        err.textContent = '用户名已存在，请直接登录';
        return;
      }
      const now = new Date().toISOString();
      // 创建用户配置文件：users/<用户名>_<时间戳>.json
      state.currentUser = { username: user, loginAt: Date.now() };
      const ts = Math.floor(Date.now() / 1000);
      const configPath = USER_FILE.fileName(user, ts);
      const snap = USER_FILE.snapshot(user);
      snap.createdAt = now;
      await USER_FILE.write(configPath, snap);
      userFilePathCache = configPath; // 记住路径，后续自动同步免碰 userList

      // userList 条目带 config 字段，指向用户配置文件
      users.push({
        username: user,
        password: MD5(pass),
        registeredAt: now,
        config: `/${configPath}`,
      });
      await USERS.push({ users });

      err.textContent = '';
      await save();
      renderAvatar();
      toast(`注册成功，欢迎 ${user}！`);
      authDlg.close();
    } else {
      if (!existing) {
        err.textContent = '用户不存在，请先注册';
        return;
      }
      if (existing.password !== MD5(pass)) {
        err.textContent = '密码错误';
        return;
      }
      err.textContent = '';
      state.currentUser = { username: user, loginAt: Date.now() };

      // 登录后按 config 路径拉取用户配置并恢复到本地
      let restored = false;
      try {
        const configPath = existing.config?.replace(/^\//, '');
        if (configPath) {
          const res = await fetch(PROXY.api(`https://api.cnb.cool/${CLOUD.repo}/-/git/raw/main/${configPath}`), {
            headers: CLOUD.headers(),
          });
          if (res.ok) {
            const snap = await res.json();
            USER_FILE.applyToState(snap);
            restored = true;
          }
        } else {
          // 旧账号没有 config 字段：找 users/ 里的文件补上
          const legacyPath = await USER_FILE.findExisting(user);
          if (legacyPath) {
            const res = await fetch(PROXY.api(`https://api.cnb.cool/${CLOUD.repo}/-/git/raw/main/${legacyPath}`), {
              headers: CLOUD.headers(),
            });
            if (res.ok) {
              USER_FILE.applyToState(await res.json());
              restored = true;
              existing.config = `/${legacyPath}`;
            }
          }
        }
      } catch { /* 配置恢复失败不阻塞登录 */ }

      // 更新用户文件的最后登录时间与当前配置快照
      try {
        // 重新拉最新 userList 再改（避免内存旧数组覆盖别的用户条目）
        const freshList = await USERS.pull();
        const freshEntry = freshList.users.find((u) => u.username === user) || existing;
        const ts = Math.floor(Date.now() / 1000);
        const path = freshEntry.config?.replace(/^\//, '') || USER_FILE.fileName(user, ts);
        if (!freshEntry.config) freshEntry.config = `/${path}`;
        const snap = USER_FILE.snapshot(user);
        snap.createdAt = restored ? snap.createdAt : new Date().toISOString();
        await USER_FILE.write(path, snap);
        await USERS.push(freshList);
        userFilePathCache = path; // 记住路径，后续自动同步免碰 userList
      } catch { /* 用户文件更新失败不阻塞登录 */ }

      await save();
      // 恢复的配置要立刻反映到界面
      applyWallpaper();
      syncEngine();
      renderGrid();
      renderDock();
      renderAvatar();
      renderTopSites();
      toast(restored ? `欢迎回来，${user}！（已恢复云端配置）` : `欢迎回来，${user}！`);
      authDlg.close();
    }
  } catch (ex) {
    err.textContent = `失败：${ex.message}（预览模式有跨域限制，装进扩展后可用）`;
  }
});

// 头像反映登录态：未登录显示人形剪影，已登录显示用户名首字 + 头像下方用户名
function renderAvatar() {
  const box = $('#cc-avatar');
  const nameEl = $('#cc-username');
  // 重置事件：先克隆替换，避免重复绑定
  const fresh = box.cloneNode(true);
  box.replaceWith(fresh);
  const avatar = $('#cc-avatar');

  if (state.currentUser?.username) {
    const name = state.currentUser.username;
    avatar.textContent = name.charAt(0).toUpperCase();
    avatar.title = `${name}（点击退出）`;
    nameEl.textContent = name;
    nameEl.title = name;
    avatar.addEventListener('click', async () => {
      if (confirm(`退出登录 ${name}？`)) {
        delete state.currentUser;
        userFilePathCache = null; // 清路径缓存，下次登录重新定位
        await save();
        renderAvatar();
      }
    });
  } else {
    avatar.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M12 12a5 5 0 1 0-5-5 5 5 0 0 0 5 5zm0 2c-4 0-8 2-8 5v3h16v-3c0-3-4-5-8-5z"/></svg>';
    avatar.title = '点击登录';
    nameEl.textContent = '';
    avatar.addEventListener('click', () => {
      setAuthMode('login');
      authDlg.showModal();
      $('#auth-user').focus();
    });
  }
}

// 点击弹窗以外的地方（遮罩）关闭登录/注册弹窗
authDlg.addEventListener('click', (e) => {
  // 点击发生在 dialog 自身（即 padding/遮罩区域）而非内部元素时视为点外部
  const rect = authDlg.getBoundingClientRect();
  const inside =
    e.clientX >= rect.left && e.clientX <= rect.right &&
    e.clientY >= rect.top && e.clientY <= rect.bottom;
  if (!inside) authDlg.close();
});

/* ---------- 意见反馈（富文本 → 仓库 feedback.json） ---------- */

// 复用 CLOUD/GIT：feedback.json 不存在时 pull 返回空数组，提交走追加写（pushFile 会保留仓库其他文件）
const FEEDBACK = {
  file: 'feedback.json',

  async pull() {
    const res = await fetch(CLOUD.api(`raw/main/${FEEDBACK.file}`), { headers: CLOUD.headers() });
    if (res.status === 404) return [];
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    return Array.isArray(j) ? j : (j.items || []);
  },

  // 字段：内容（富文本 HTML）、时间（ISO）、登录用户名称（未登录降级为「未登录」）
  async append(contentHtml) {
    const item = {
      content: contentHtml,
      time: new Date().toISOString(),
      username: state.currentUser?.username || '未登录',
    };
    const list = await FEEDBACK.pull();
    list.push(item);
    await GIT.pushFile({
      repoUrl: CLOUD.repoUrl,
      token: CLOUD.token,
      branch: 'main',
      filePath: FEEDBACK.file,
      content: JSON.stringify(list, null, 2),
      message: `feedback from ${item.username} ${item.time}`,
    });
    return item;
  },
};

const fbDlg = $('#fb-dlg');
const fbEditor = $('#fb-editor');
const fbError = $('#fb-error');
const fbSubmit = $('#fb-submit');

function openFeedback() {
  $('#fb-user').textContent = state.currentUser?.username || '未登录';
  fbError.textContent = '';
  fbEditor.innerHTML = '';
  fbDlg.showModal();
  fbEditor.focus();
}

// 富文本工具条：mousedown 阻止默认，避免点击按钮时丢失编辑器选区
$('#fb-tools').addEventListener('mousedown', (e) => {
  if (e.target.closest('button[data-cmd]')) e.preventDefault();
});
$('#fb-tools').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-cmd]');
  if (!btn) return;
  e.preventDefault();
  fbEditor.focus();
  document.execCommand(btn.dataset.cmd, false, null);
});

// 粘贴强制纯文本：避免外部富文本样式/脚本混入提交内容
fbEditor.addEventListener('paste', (e) => {
  e.preventDefault();
  const text = (e.clipboardData || window.clipboardData)?.getData('text/plain') || '';
  document.execCommand('insertText', false, text);
});

$('#fb-cancel').addEventListener('click', () => fbDlg.close());
// 点击遮罩关闭（与其它弹窗一致）
fbDlg.addEventListener('click', (e) => {
  const rect = fbDlg.getBoundingClientRect();
  const inside =
    e.clientX >= rect.left && e.clientX <= rect.right &&
    e.clientY >= rect.top && e.clientY <= rect.bottom;
  if (!inside) fbDlg.close();
});

$('#fb-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!fbEditor.textContent.trim()) { fbError.textContent = '请填写反馈内容'; return; }
  if (!CLOUD.token) { fbError.textContent = '仓库令牌未配置'; return; }
  fbError.textContent = '';
  fbSubmit.disabled = true;
  fbSubmit.textContent = '提交中…';
  try {
    await FEEDBACK.append(fbEditor.innerHTML.trim());
    fbEditor.innerHTML = '';
    fbDlg.close();
    toast('反馈已提交，感谢支持！');
  } catch (ex) {
    fbError.textContent = `提交失败：${ex.message}`;
  } finally {
    fbSubmit.disabled = false;
    fbSubmit.textContent = '提交';
  }
});

/* ---------- 深色模式（控制中心分段控件） ---------- */

const media = matchMedia('(prefers-color-scheme: dark)');

function applyDark() {
  const eff = state.dark === 'auto' ? (media.matches ? 'dark' : 'light') : state.dark;
  document.documentElement.dataset.theme = eff;
  document.querySelectorAll('#dark-seg button').forEach((b) => {
    b.classList.toggle('sel', b.dataset.v === state.dark);
  });
}

$('#dark-seg').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  state.dark = btn.dataset.v;
  save({ silent: true });
  applyDark();
});
media.addEventListener('change', () => { if (state.dark === 'auto') applyDark(); });

/* ---------- 全局快捷键 ---------- */

document.addEventListener('keydown', (e) => {
  // 按 / 聚焦搜索框
  if (e.key === '/' && document.activeElement !== q && !dlg.open && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    q.focus();
  }
  if (e.key === 'Escape' && !dlg.open) {
    engineMenu.classList.add('hidden');
    closeContextMenu();
  }
});

/* ---------- 初始化 ---------- */

(async function init() {
  state = JSON.parse(JSON.stringify(DEFAULT_STATE));
  const saved = await store.load();
  migrate(saved);

  // 令牌：内置令牌兜底，本地保存过自定义令牌则用自定义的
  CLOUD.token = localStorage.getItem('qtab-token') || BUILTIN_TOKEN;

  // 接口配置：本地缓存先应用（保证秒开），随后后台从云端 qtab.json 拉取最新
  try {
    const cached = JSON.parse(localStorage.getItem('qtab-apiConfig') || 'null');
    if (cached) apiConfig = normApiConfig(cached);
  } catch { /* 忽略坏缓存 */ }
  // 加载扩展时主动获取云端接口配置（后台静默，不阻塞首屏）
  (async () => {
    try {
      const res = await fetch(PROXY.api(`https://api.cnb.cool/${CLOUD.repo}/-/git/raw/main/qtab.json`), {
        headers: { Authorization: CLOUD.headers().Authorization },
      });
      if (!res.ok) return;
      const remote = await res.json();
      if (!remote.apiConfig) return;
      apiConfig = normApiConfig(remote.apiConfig);
      localStorage.setItem('qtab-apiConfig', JSON.stringify(remote.apiConfig));
    } catch { /* 云端不可达：沿用本地缓存 */ }
  })();

  $('#search-ic').innerHTML = ICONS.search;
  $('#go').innerHTML = ICONS.arrow;
  $('#engine-caret').innerHTML = ICONS.caret;

  const sel = $('#engine-sel');
  for (const [id, eng] of Object.entries(ENGINES)) {
    const o = el('option', null, eng.name);
    o.value = id;
    sel.appendChild(o);
  }

  tick();
  setInterval(tick, 1000);
  renderCalendar();
  applyDark();
  syncEngine();
  applyWallpaper();
  applyZen();
  loadWeather();
  renderAvatar();
  renderPages();   // 依据 state.pages 重建页面 DOM（多页系统）
  renderGrid();
  renderDock();
  renderTopSites();
  goToPage(0, false); // 初始定位第一页 + 渲染指示器
  fitCards();
  q.focus();
})();
