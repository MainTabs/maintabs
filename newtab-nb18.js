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
  bookmarks: [],  // 仓库书签库（「所有书签」抽屉管理）[{id, group, name, url, iconUrl, addedAt}]
  pages: [{ type: 'home' }], // 页面序列：第一页 home（含全部卡片），其余为 blank 空白页
  blur: 14, // 统一毛玻璃模糊度（px）；弹层不跟随，保持默认
  workHours: { start: '09:00', end: '18:00' }, // 上班/下班时间（上班模块展示与倒计时用）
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
  if (!Array.isArray(state.bookmarks)) state.bookmarks = []; // 仓库书签库
  // blur 兼容：旧版分区域对象 {card,search,dock,ui} → 统一数值（取平均值，弹层固定不跟随）
  if (typeof state.blur === 'object' && state.blur !== null) {
    const vals = Object.values(state.blur).filter((v) => Number.isFinite(v));
    state.blur = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 14;
  }
  if (!Number.isFinite(state.blur)) state.blur = 14;
  // 上班/下班时间兜底（旧数据无此字段）
  if (!state.workHours || typeof state.workHours !== 'object') state.workHours = { start: '09:00', end: '18:00' };
  if (!/^\d{2}:\d{2}$/.test(state.workHours.start || '')) state.workHours.start = '09:00';
  if (!/^\d{2}:\d{2}$/.test(state.workHours.end || '')) state.workHours.end = '18:00';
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

// Zen 模式下把「时间/日期 + 搜索框」整组向下移到垂直居中；
// 退出 Zen 恢复顶部原位。高度用实测值，任意视口/窄屏字号都自适应。
function layoutZen() {
  const th = document.querySelector('.time-header');
  const sa = document.querySelector('.search-area');
  if (!th || !sa) return;
  if (state.zen) {
    // 原始间距以当前布局实测（搜索框 top − 时间区底），保持原间距不变
    const thTop = 44;
    const gap = Math.max(0, sa.getBoundingClientRect().top - (th.getBoundingClientRect().top + th.offsetHeight));
    const groupH = th.offsetHeight + gap + sa.offsetHeight;
    const top = Math.max(thTop, Math.round((window.innerHeight - groupH) / 2)) - 180;
    th.style.top = top + 'px';
    sa.style.top = (top + th.offsetHeight + gap)   + 'px';
  } else {
    th.style.top = '';
    sa.style.top = '';
  }
}

function applyZen() {
  document.querySelector('.page').classList.toggle('zen', !!state.zen);
  layoutZen();
  fitCards();
  // 进入专注模式回到第一页（其余页面已隐藏）
  if (state.zen) goToPage(0, false);
}

// 当前页索引 + 翻页动画锁（goToPage 用；applyZen 定义在此之后使用无碍）
let pageIndex = 0;
let pageAnimTimer = null;

/* ---------- 卡片区自适应缩放（禁止上下滚动条） ----------
   时间/搜索/Dock 保持原尺寸原位；只把 .cards 在剩余空间内等比缩放，
   使首页全部卡片（含 apps）在任意视口高度下都完整可见、不触发滚动条。
   apps-card 已是 .cards 内的 grid 项，随 .cards 一起缩放，无需单独处理。 */
function fitCards() {
  const wrap = document.querySelector('.cards-wrap');
  const cards = document.querySelector('.cards');
  // Zen 模式下容器 display:none，高度 0，跳过
  if (!wrap || !cards || !wrap.clientHeight) return;
  // 窄屏（≤980px）卡片改为竖排堆叠，此时不做等比缩放，否则卡片会被压成一条缝
  if (window.innerWidth <= 980) {
    cards.style.transform = '';
    return;
  }
  // 先清掉上一轮的缩放以便测量自然高度
  cards.style.transform = 'none';
  const avail = wrap.clientHeight;
  const natural = cards.scrollHeight;
  if (!natural) return;
  const scale = Math.min(1, avail / natural);
  cards.style.transform = scale < 1 ? `scale(${scale})` : '';
}

/* ---------- 多页系统：页面切换/指示器/新增空白页 ----------
   所有页面（.page-view）排成一列，JS 用 transform 位移 .page-views 翻页。
   时间/搜索框/Dock fixed 常驻所有页面；左侧竖排指示器 + 底部「+」新增空白页。 */

// 页面内容类型：'home' 首页（含全部卡片，含 apps）、'blank' 空白页
// 结构: state.pages = [{type:'home'}, {type:'blank'}, ...]
// 第一页固定为 home；页面命名按实际页序：首页=第1页，第 i 个空白页=第 (i+1) 页
// （n 字段仅为旧数据兼容保留，不再用于显示，删除中间页后名称自动顺延）
function normPages(p) {
  const pages = Array.isArray(p) && p.length ? p : [{ type: 'home' }];
  // 第一页强制 home；迁移老数据：丢弃旧的 apps 独立页（应用已并入首页）
  pages[0] = { type: 'home' };
  const valid = pages.filter((x) => x && ['home', 'blank'].includes(x.type)).slice(0, 20);
  // 空白页携带自己的标签数组 shortcuts（结构同 state.shortcuts）；旧数据补齐
  valid.forEach((pg) => {
    if (pg.type === 'blank' && !Array.isArray(pg.shortcuts)) pg.shortcuts = [];
    if (pg.type === 'blank') {
      pg.shortcuts.forEach((s) => {
        if (s && s.isGroup) s.layout = normGroupLayout(s.layout);
      });
    }
  });
  return valid;
}

/* ---------- 空白页标签分组（拖拽合并组，类似手机桌面文件夹） ----------
   数据模型：page.shortcuts 里每项 {id,name,url,iconUrl,size}（自由标签）或
   {isGroup:true, gid, name, layout}（组条目）；被收进组的标签仍在数组中，仅标记
   s.folded = gid（不再独立渲染）。合并 = 标记 folded + 插入组条目。
   layout 与参考图一致：1x1 / 2x1 / 1x2 / 2x2 / 4x2。 */

const GROUP_LAYOUTS = [
  { value: '1x1', label: '1×1', cols: 2, rows: 2, max: 4 },
  { value: '2x1', label: '2×1', cols: 2, rows: 1, max: 2 },
  { value: '1x2', label: '1×2', cols: 2, rows: 1, max: 2 },
  { value: '2x2', label: '2×2', cols: 2, rows: 2, max: 4 },
  { value: '4x2', label: '4×2', cols: 4, rows: 2, max: 8 },
];

// 空白页自由标签的跨格尺寸（与组布局同名：1x1/2x1/1x2/2x2/4x2）。
// 1x1 保持「图标 + 名称」形态；其余为整块色块（背景铺满、名称居中大字、整块可点击跳转）。
const PAGE_TILE_SIZES = GROUP_LAYOUTS.map((x) => x.value);
function normPageTileSize(size) {
  return PAGE_TILE_SIZES.includes(size) ? size : '1x1';
}

// 兼容早期 s/m/w 数据，并统一未知布局为默认小格。
function normGroupLayout(layout) {
  if (layout === 's') return '1x1';
  if (layout === 'm') return '2x2';
  if (layout === 'w') return '2x1';
  return GROUP_LAYOUTS.some((x) => x.value === layout) ? layout : '1x1';
}

function groupLayoutConfig(layout) {
  return GROUP_LAYOUTS.find((x) => x.value === normGroupLayout(layout)) || GROUP_LAYOUTS[0];
}

// 某组内的可见成员（未再被其他组收编的标签）
function groupMembers(page, gid) {
  return (page.shortcuts || []).filter((s) => s.folded === gid && !s.isGroup);
}

// 组条目所在下标（组条目本身也是 shortcuts 数组成员）
function groupEntryIndex(page, gid) {
  return (page.shortcuts || []).findIndex((s) => s.isGroup && s.gid === gid);
}

// 解散组：清掉成员 folded 标记，删除组条目（成员回到自由标签，保持原相对顺序）
function unfoldGroup(page, gid) {
  page.shortcuts.forEach((s) => { if (s.folded === gid) delete s.folded; });
  const gi = groupEntryIndex(page, gid);
  if (gi >= 0) page.shortcuts.splice(gi, 1);
}

// 从组中移出一个标签（拖出到空白处/组外）
function unfoldOne(page, s) {
  const gid = s.folded;
  delete s.folded;
  const members = groupMembers(page, gid);
  if (members.length <= 1) unfoldGroup(page, gid); // 组内只剩 1 个：自动解散
}

// 新建组条目（组 id 全局唯一即可，页内唯一足够）
// 默认 1x1：保留参考图中的 2×2 迷你预览，点击打开弹窗。
function makeGroupEntry(name, layout) {
  return { isGroup: true, gid: `g${Date.now().toString(36)}${(idSeq++).toString(36)}`, name: name || '新建分组', layout: normGroupLayout(layout) };
}

// 空白页：标签网格（复用应用区 .tile 样式）+ 添加按钮
// 每个空白页的标签存于 state.pages[pageIdx].shortcuts
// 支持拖拽合并组：拖 A 到 B 上合成组；拖到组上加入组；拖出到空白处移出组。
// 自由标签与组条目都渲染为 .tile；组条目按布局显示迷你预览或可直接点击的图标网格。
function fillBlankGrid(box, pageIdx) {
  box.textContent = '';
  const page = state.pages[pageIdx];
  const list = (page && page.shortcuts) || [];

  const freeTiles = []; // 自由标签（含组条目）的原始下标，供拖拽数据用

  list.forEach((s, i) => {
    if (s.folded) return; // 已收进组的标签不独立渲染

    if (s.isGroup) {
      const members = groupMembers(page, s.gid);
      const layout = normGroupLayout(s.layout);
      const layoutCfg = groupLayoutConfig(layout);
      const tile = el('div', `tile group layout-${layout}`);
      tile.draggable = true;
      tile.dataset.title = `${s.name}（${members.length}）`;
      tile.dataset.gid = s.gid;
      tile.dataset.i = i;
      tile.setAttribute('role', layout === '1x1' ? 'button' : 'group');
      if (layout === '1x1') tile.setAttribute('tabindex', '0');
      tile.setAttribute('aria-label', `${s.name}，${members.length} 个标签`);

      // 参考图结构：半透明底板只包住图标，组名始终在底板下方。
      const surface = el('div', 'group-surface');
      const mini = el('div', 'group-mini');
      const shown = members.slice(0, layoutCfg.max);
      shown.forEach((m) => {
        const mi = el('div', 'group-mini-ic');
        mi.appendChild(letterSpan(m.name, m.iconText));
        mi.style.background = m.iconColor || letterColor(m.name);
        if (m.icon || m.iconUrl) {
          const img = el('img');
          img.src = m.icon || m.iconUrl;
          img.onerror = () => { mi.classList.remove('has-icon'); img.remove(); };
          mi.appendChild(bindIconLoaded(mi, img));
        } else if (!(m.iconText || '').trim()) {
          mi.appendChild(bindIconLoaded(mi, faviconImg(m.url, 64)));
        }
        // 组格内的每个图标都是独立成员：非最小布局直接打开，所有布局都支持成员右键菜单。
        mi.title = m.name;
        if (layout !== '1x1') {
          mi.setAttribute('role', 'button');
          mi.setAttribute('tabindex', '0');
          mi.addEventListener('click', (e) => {
            e.stopPropagation();
            if (e.metaKey || e.ctrlKey) openNewTab(m.url);
            else openUrl(m.url);
          });
          mi.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              if (e.metaKey || e.ctrlKey) openNewTab(m.url);
              else openUrl(m.url);
            }
          });
          mi.addEventListener('auxclick', (e) => {
            if (e.button === 1) { e.preventDefault(); e.stopPropagation(); openNewTab(m.url); }
          });
        }
        mi.setAttribute('aria-label', m.name);
        mi.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          openGroupItemMenu(e, pageIdx, list.indexOf(m), s.gid);
        });
        mini.appendChild(mi);
      });
      surface.appendChild(mini);
      if (members.length > shown.length) {
        surface.appendChild(el('div', 'group-more-badge', `+${members.length - shown.length}`));
      }
      tile.appendChild(surface);
      tile.appendChild(el('div', 'name', s.name));

      if (layout === '1x1') {
        // 只有最小格点击后打开弹窗；其余布局直接点图标。
        tile.addEventListener('click', (e) => {
          if (e.metaKey || e.ctrlKey) return;
          openGroupPopup(pageIdx, s.gid);
        });
        tile.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openGroupPopup(pageIdx, s.gid);
          }
        });
      } else {
        tile.setAttribute('aria-label', `${s.name}，${members.length} 个标签，右键可修改布局`);
      }
      // 右键：布局切换 / 重命名 / 解散分组
      tile.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openGroupContextMenu(e, pageIdx, s.gid);
      });
      tile.querySelectorAll('img').forEach((img) => { img.draggable = false; });
      box.appendChild(tile);
      return;
    }

    const size = normPageTileSize(s.size);
    const tile = el('div', `tile sz-${size}`);
    tile.draggable = true;
    tile.dataset.title = s.name;
    tile.dataset.i = i;
    // 1x1 保持「图标 + 名称」；跨格尺寸渲染为整块色块（背景铺满、名称居中大字）。
    if (size === '1x1') {
      tile.appendChild(buildIcon(s));
      tile.appendChild(el('div', 'name', s.name));
    } else {
      const face = el('div', 'tile-face');
      face.style.background = s.iconColor || letterColor(s.name);
      face.appendChild(el('div', 'face-name', s.name));
      tile.appendChild(face);
    }
    tile.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey) openNewTab(s.url);
      else openUrl(s.url);
    });
    tile.addEventListener('auxclick', (e) => {
      if (e.button === 1) { e.preventDefault(); openNewTab(s.url); }
    });
    // 右键：编辑 / 删除（page 作用域）
    tile.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openContextMenu(e, i, 'page', pageIdx);
    });
    tile.querySelectorAll('img').forEach((img) => { img.draggable = false; });
    box.appendChild(tile);
    freeTiles.push(i);
  });

  bindBlankDrag(box, pageIdx);

  // 添加按钮
  const add = el('div', 'tile add');
  add.dataset.title = '添加标签';
  add.append(el('div', 'icon', '+'));
  add.append(el('div', 'name', '添加'));
  add.addEventListener('click', () => openDialog(null, 'page', pageIdx));
  box.appendChild(add);
}

/* ---------- 空白页拖拽：合并组 / 加入组 / 移出组 ---------- */

let blankDrag = null; // {i, pageIdx}：拖动中的自由标签或组条目（i 为 shortcuts 原始下标）

function bindBlankDrag(box, pageIdx) {
  box.addEventListener('dragstart', (e) => {
    const t = e.target.closest('.tile[data-i]');
    if (!t || t.classList.contains('add') || Number(t.dataset.i) === -1) return;
    blankDrag = { i: Number(t.dataset.i), pageIdx };
    t.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', 'blank-tile');
    // 同步设置全局 drag（zone:'page'）：让 Dock 等跨区落点也能识别空白页标签
    // 组条目不设置（组不进 Dock）；dragDataOf 已排除 group，这里兜底
    const src = state.pages[pageIdx]?.shortcuts?.[blankDrag.i];
    if (src && !src.isGroup) drag = { zone: 'page', i: blankDrag.i, pageIdx };
  });
  box.addEventListener('dragend', () => {
    blankDrag = null;
    if (drag?.zone === 'page') drag = null; // 与全局 dragend 兜底一致
    box.querySelectorAll('.dragging').forEach((n) => n.classList.remove('dragging'));
    box.querySelectorAll('.drop-target').forEach((n) => n.classList.remove('drop-target'));
    box.querySelectorAll('.group.drop-hover').forEach((n) => n.classList.remove('drop-hover'));
  });
  // dragover 三态：自由标签上（合并/排序）、组上（加入/内部成员高亮）、空白处（移动/移出）
  box.addEventListener('dragover', (e) => {
    // 外部拖入（dock/app/top/page）也接受：整个网格高亮。
    // blankDrag 属于其他页时同样视为外部拖入（跨页移动标签），不能落入下面的内部分支
    if (drag && (!blankDrag || blankDrag.pageIdx !== pageIdx)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (markEl !== box) { clearMarks(); markEl = box; box.classList.add('drop-target'); }
      return;
    }
    if (!blankDrag || blankDrag.pageIdx !== pageIdx) return;
    const t = e.target.closest('.tile[data-i]:not(.add)');
    if (t && Number(t.dataset.i) !== blankDrag.i) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (markEl !== t) { clearMarks(); markEl = t; }
      if (t.classList.contains('group')) {
        t.classList.add('drop-hover'); // 组接收成员：组框亮起
      } else {
        t.classList.add('drop-target'); // 自由标签：合并候选虚线框
      }
      return;
    }
    if (!t || e.target === box || e.target.closest('.blank-grid') === box) {
      // 空白处：自由标签排序 / 组成员拖出解散
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (markEl !== box) { clearMarks(); markEl = box; box.classList.add('drop-target'); }
    }
  });
  box.addEventListener('drop', async (e) => {
    // 外部拖入（dock/app/top/page）：先于 blankDrag 处理。
    // blankDrag 属于其他页时也是外部拖入（跨页移动）：源页 dragstart 同时设置了
    // blankDrag 与全局 drag，若不在此分流会落入内部分支且因页号不符被丢弃。
    if (drag && (!blankDrag || blankDrag.pageIdx !== pageIdx)) {
      blankDrag = null; // 跨页拖动：源页的内部拖拽状态随之作废
      await handleBlankExternalDrop(e, box, pageIdx);
      return;
    }
    if (!blankDrag || blankDrag.pageIdx !== pageIdx) return;
    const page = state.pages[pageIdx];
    if (!page) return;
    const t = e.target.closest('.tile[data-i]:not(.add)');
    const onSelf = t && Number(t.dataset.i) === blankDrag.i;
    const toBlank = !t;

    e.preventDefault();
    const d = blankDrag;
    blankDrag = null;
    box.querySelectorAll('.dragging').forEach((n) => n.classList.remove('dragging'));
    box.querySelectorAll('.drop-target').forEach((n) => n.classList.remove('drop-target'));
    box.querySelectorAll('.group.drop-hover').forEach((n) => n.classList.remove('drop-hover'));

    if (onSelf) return;
    const src = page.shortcuts[d.i];
    if (!src) return;

    if (t) {
      const dst = page.shortcuts[Number(t.dataset.i)];
      if (!dst) return;

      if (dst.isGroup) {
        // 拖到组上
        if (src.isGroup) return; // 组拖到组：暂不支持嵌套，忽略
        if (src.folded === dst.gid) return; // 已在本组
        // 自由标签（或从其他组拖来的成员）加入目标组
        if (src.folded) unfoldOne(page, src);
        src.folded = dst.gid;
        toast(`已加入「${dst.name}」`);
      } else if (src.isGroup) {
        // 组拖到自由标签上：把该标签收进组
        if (dst.folded) unfoldOne(page, dst);
        dst.folded = src.gid;
        toast(`已把「${dst.name}」收进「${src.name}」`);
      } else {
        // 自由标签 → 自由标签：合成新组（两标记 folded + 插入组条目在源位置）
        if (src.folded) unfoldOne(page, src);
        if (dst.folded) unfoldOne(page, dst);
        const g = makeGroupEntry('新建分组');
        src.folded = g.gid;
        dst.folded = g.gid;
        page.shortcuts.splice(d.i, 0, g); // 组条目占住拖动源位置
        toast(`已将「${src.name}」「${dst.name}」合成一组`);
      }
    } else {
      // 拖到空白处
      if (src.folded) {
        unfoldOne(page, src); // 从组里拖出
        toast(`已从组中移出「${src.name}」`);
      }
      // 自由标签拖到空白处：视觉上没有位置变化需求（flex 居中布局），不处理
    }

    await save();
    renderBlankGrid(pageIdx);
  });
}

// 空白页网格接收外部拖入：dock / app / top / page 四种来源
// dock→应用落到空白页（从 Dock 移除）；app→应用网格拖入（复制一份，同址去重）；
// top→常用拖入（复制，不动常用区）；page→空白页之间跨页移动（源页移除）。
async function handleBlankExternalDrop(e, box, pageIdx) {
  if (!e.target.closest('.blank-grid')) return;
  e.preventDefault();

  const d = drag;
  drag = null;
  clearMarks();

  const page = state.pages[pageIdx];
  if (!page) return;
  if (!Array.isArray(page.shortcuts)) page.shortcuts = [];

  // 通用落点：构造新条目并 push 到目标页（同址去重）
  const pushEntry = (src) => {
    if (!src || !src.url) return false;
    if (page.shortcuts.some((s) => !s.isGroup && normUrl(s.url) === normUrl(src.url))) {
      toast('该页已有此标签');
      return false;
    }
    const entry = { id: newId(), name: src.name || src.title || domOf(src.url) || '网站', url: src.url, size: '1x1' };
    if (src.icon) entry.icon = src.icon;
    if (src.iconUrl) entry.iconUrl = src.iconUrl;
    if (src.iconColor) entry.iconColor = src.iconColor;
    if (src.iconText) entry.iconText = src.iconText;
    page.shortcuts.push(entry);
    return true;
  };

  if (d.zone === 'dock') {
    // Dock 拖到空白页：条目落到该页（move 语义——从 Dock 移除；全局 shortcuts 条目保留）
    const s = state.shortcuts[d.i];
    if (!s) return;
    if (pushEntry(s)) {
      state.dock.splice(d.p, 1);
      toast(`已将「${s.name}」移到第 ${pageIdx + 1} 页`);
    }
  } else if (d.zone === 'app') {
    // 应用网格拖入空白页：复制一份到该页（网格条目保留——应用网格是全局共用的）
    const s = state.shortcuts[d.i];
    if (!s) return;
    if (pushEntry(s)) toast(`已将「${s.name}」添加到第 ${pageIdx + 1} 页`);
  } else if (d.zone === 'top') {
    // 常用拖入空白页：登记隐藏（常用区不再显示），标签落到该页
    const src = topSitesCache[d.i];
    if (!src) return;
    if (pushEntry({ name: src.title, url: src.url })) {
      hideFromTop(src.url);
      renderTopSites();
      toast(`已将「${src.title || domOf(src.url)}」添加到第 ${pageIdx + 1} 页`);
    }
  } else if (d.zone === 'page') {
    // 空白页之间跨页移动：源页移除（move 语义）
    if (d.pageIdx === pageIdx) return;
    const srcPage = state.pages[d.pageIdx];
    const src = srcPage?.shortcuts?.[d.i];
    if (!src || src.isGroup) return;
    if (pushEntry(src)) {
      if (src.folded) unfoldOne(srcPage, src);
      srcPage.shortcuts.splice(d.i, 1);
      renderBlankGrid(d.pageIdx);
      toast(`已将「${src.name}」移到第 ${pageIdx + 1} 页`);
    }
  } else {
    return;
  }

  await save();
  renderBlankGrid(pageIdx);
  if (d.zone === 'dock') renderDock(); // dock→blank 移动后同步 Dock（否则 Dock 残留已移走条目）
}

/* ---------- 组弹窗：点击组 → 展示组内标签（直接点击打开） ---------- */

let groupPopupMask = null; // 当前打开的组弹窗（成员变动时同步关闭）

function closeGroupPopup() {
  if (!groupPopupMask) return;
  groupPopupMask.classList.remove('on');
  const m = groupPopupMask;
  groupPopupMask = null;
  setTimeout(() => m.remove(), 220);
}

function openGroupPopup(pageIdx, gid) {
  const page = state.pages[pageIdx];
  if (!page) return;
  const g = page.shortcuts.find((s) => s.isGroup && s.gid === gid);
  const members = groupMembers(page, gid);

  // 参考图：标题悬浮在面板上方，面板本身只展示图标与名称。
  const mask = el('div', 'group-mask');
  const dialog = el('div', 'group-dialog');
  const title = el('div', 'group-popup-title', g ? g.name : '分组');
  const panel = el('div', 'group-panel');
  const grid = el('div', 'group-grid');

  members.forEach((s) => {
    const i = page.shortcuts.indexOf(s);
    const item = el('div', 'group-item');
    item.setAttribute('role', 'button');
    item.setAttribute('tabindex', '0');
    item.setAttribute('aria-label', s.name);
    item.appendChild(buildIcon(s));
    item.querySelector('.icon').style.background = s.iconColor || letterColor(s.name);
    item.appendChild(el('div', 'name', s.name));
    item.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey) openNewTab(s.url);
      else openUrl(s.url);
    });
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (e.metaKey || e.ctrlKey) openNewTab(s.url);
        else openUrl(s.url);
      }
    });
    item.addEventListener('auxclick', (e) => {
      if (e.button === 1) { e.preventDefault(); openNewTab(s.url); }
    });
    item.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openGroupItemMenu(e, pageIdx, i, gid);
    });
    item.querySelectorAll('img').forEach((img) => { img.draggable = false; });
    grid.appendChild(item);
  });

  dialog.append(title, panel);
  panel.appendChild(grid);
  mask.appendChild(dialog);
  document.body.appendChild(mask);
  groupPopupMask = mask;
  requestAnimationFrame(() => mask.classList.add('on'));

  const closePopup = () => {
    if (groupPopupMask === mask) groupPopupMask = null;
    mask.classList.remove('on');
    setTimeout(() => mask.remove(), 220);
  };
  mask.addEventListener('click', (e) => { if (e.target === mask) closePopup(); });
  document.addEventListener('keydown', function esc(e) {
    if (e.key === 'Escape') { closePopup(); document.removeEventListener('keydown', esc); }
  });
}

/* ---------- 组右键菜单：重命名 / 解散 ---------- */

function openGroupContextMenu(e, pageIdx, gid) {
  closeContextMenu();
  ctx.classList.add('group-ctx');
  const page = state.pages[pageIdx];
  const g = page?.shortcuts.find((s) => s.isGroup && s.gid === gid);
  if (!g) return;
  const current = normGroupLayout(g.layout);

  // 布局选择与参考图一致：1x1 / 2x1 / 1x2 / 2x2 / 4x2。
  ctx.appendChild(el('div', 'ctx-layout-head', '布局'));
  const layoutGrid = el('div', 'ctx-layout-grid');
  GROUP_LAYOUTS.forEach(({ value, label }) => {
    const item = el('div', `ctx-layout-btn${current === value ? ' sel' : ''}`, label);
    item.setAttribute('role', 'button');
    item.setAttribute('tabindex', '0');
    item.addEventListener('click', () => {
      closeContextMenu();
      if (current === value) return;
      g.layout = value;
      save();
      renderBlankGrid(pageIdx);
    });
    item.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        item.click();
      }
    });
    layoutGrid.appendChild(item);
  });
  ctx.appendChild(layoutGrid);

  const sep = el('div', 'ctx-sep');
  ctx.appendChild(sep);

  const renItem = el('div', 'ctx-item', '重命名分组');
  renItem.addEventListener('click', () => {
    closeContextMenu();
    const name = prompt('分组名称', g.name);
    if (name == null) return;
    g.name = name.trim() || g.name;
    save();
    renderBlankGrid(pageIdx);
  });
  ctx.appendChild(renItem);

  const disItem = el('div', 'ctx-item danger', '解散分组');
  disItem.addEventListener('click', () => {
    closeContextMenu();
    unfoldGroup(page, gid);
    save();
    renderBlankGrid(pageIdx);
    toast('分组已解散，标签已恢复');
  });
  ctx.appendChild(disItem);

  ctx.classList.remove('hidden');
  const rect = ctx.getBoundingClientRect();
  const x = Math.min(e.clientX, window.innerWidth - rect.width - 8);
  const y = Math.min(e.clientY, window.innerHeight - rect.height - 8);
  ctx.style.left = Math.max(8, x) + 'px';
  ctx.style.top = Math.max(8, y) + 'px';
}

/* ---------- 组内成员右键菜单：编辑 / 移出 / 删除 ---------- */

function openGroupItemMenu(e, pageIdx, i, gid) {
  closeContextMenu();
  const page = state.pages[pageIdx];
  const s = page?.shortcuts[i];
  if (!s) return;

  const editItem = el('div', 'ctx-item', '编辑');
  editItem.addEventListener('click', () => {
    closeContextMenu();
    openDialog(i, 'page', pageIdx);
  });
  ctx.appendChild(editItem);

  // 移到桌面：标签脱离分组并放到第 2 页顶层；跨页移动后自动切到桌面页。
  const deskItem = el('div', 'ctx-item', '移到桌面');
  deskItem.addEventListener('click', async () => {
    closeContextMenu();
    const name = s.name;
    const targetIdx = 1;
    const crossPage = pageIdx !== targetIdx;

    if (!state.pages[targetIdx] || state.pages[targetIdx].type !== 'blank') {
      if (state.pages.length === targetIdx) state.pages.push({ type: 'blank', shortcuts: [] });
      else state.pages[targetIdx] = { type: 'blank', shortcuts: [] };
      renderPages();
      renderPager();
    }
    const target = state.pages[targetIdx];
    if (!Array.isArray(target.shortcuts)) target.shortcuts = [];

    // 先脱离分组；组内只剩 1 个时 unfoldOne 会自动解散组。
    unfoldOne(page, s);

    const duplicate = target.shortcuts.some((t) => !t.isGroup && t !== s && normUrl(t.url) === normUrl(s.url));
    if (duplicate) {
      // 桌面已有同址标签：删除本次移动项，避免产生重复标签。
      const at = page.shortcuts.indexOf(s);
      if (at >= 0) page.shortcuts.splice(at, 1);
      await save();
      renderBlankGrid(pageIdx);
      closeGroupPopup();
      if (crossPage) goToPage(targetIdx, false);
      toast('桌面已有此标签');
      return;
    }

    // 从源数组移除，再插入桌面页第一个组条目之后；没有组则放到最前面。
    const at = page.shortcuts.indexOf(s);
    if (at >= 0) page.shortcuts.splice(at, 1);
    const gi = target.shortcuts.findIndex((x) => x.isGroup);
    target.shortcuts.splice(gi >= 0 ? gi + 1 : 0, 0, s);

    await save();
    renderBlankGrid(pageIdx);
    if (crossPage) renderBlankGrid(targetIdx);
    closeGroupPopup(); // 成员变动后弹窗内容过期：直接关闭
    if (crossPage) goToPage(targetIdx, false);
    toast(crossPage ? `已移到桌面（第 ${targetIdx + 1} 页）：${name}` : `已移到桌面：${name}`);
  });
  ctx.appendChild(deskItem);

  const delItem = el('div', 'ctx-item danger', '删除');
  delItem.addEventListener('click', async () => {
    closeContextMenu();
    page.shortcuts.splice(i, 1);
    await save();
    renderBlankGrid(pageIdx);
    closeGroupPopup(); // 成员删除后弹窗内容过期：直接关闭
  });
  ctx.appendChild(delItem);

  ctx.classList.remove('hidden');
  const rect = ctx.getBoundingClientRect();
  const x = Math.min(e.clientX, window.innerWidth - rect.width - 8);
  const y = Math.min(e.clientY, window.innerHeight - rect.height - 8);
  ctx.style.left = Math.max(8, x) + 'px';
  ctx.style.top = Math.max(8, y) + 'px';
}

function blankPageEl(pageIdx) {
  const page = state.pages[pageIdx] || {};
  const wrap = el('div', 'blank-wrap');

  // 页头：仅「删除本页」按钮（空白页才有，首页不可删）
  // 只在空白页为空（无任何标签）时显示；有标签后隐藏
  const head = el('div', 'blank-head');
  if (!(page.shortcuts || []).length) {
    const del = el('button', 'blank-del', '删除此页');
    del.title = '删除这个空白页';
    del.addEventListener('click', () => deletePage(pageIdx));
    head.appendChild(del);
  }

  const grid = el('div', 'blank-grid');
  fillBlankGrid(grid, pageIdx);

  wrap.append(head, grid);
  return wrap;
}

// 删除空白页：首页不可删；删除后校正页序并重建页面树
// 页面按实际页序命名（第 i+1 页），删除中间页后自动顺延，无需维护 n
function deletePage(i) {
  const page = state.pages[i];
  if (!page) return;
  if (page.type !== 'blank') { toast('首页不可删除'); return; }
  const label = `第 ${i + 1} 页`;
  const cnt = (page.shortcuts || []).length;
  const tip = cnt ? `确定删除${label}？页内 ${cnt} 个标签会一并删除。` : `确定删除${label}？`;
  if (!confirm(tip)) return;

  state.pages.splice(i, 1);
  save({ silent: true });

  let target = pageIndex;
  if (i < pageIndex) target = pageIndex - 1;
  else if (i === pageIndex) target = Math.min(i, state.pages.length - 1);
  renderPages();
  goToPage(target, false);
  toast(`已删除${label}`);
}

// 空白页标签增删改后局部重绘（不重建整棵页面树，避免打断翻页动画）
// 同时同步页头上「删除此页」按钮的显隐：页面为空才显示
function renderBlankGrid(pageIdx) {
  const view = $(`#page-views .page-view[data-page='${pageIdx}'] .blank-grid`);
  if (view) fillBlankGrid(view, pageIdx);
  const page = state.pages[pageIdx];
  const empty = !page || !(page.shortcuts || []).length;
  const head = $(`#page-views .page-view[data-page='${pageIdx}'] .blank-head`);
  if (!head) return;
  let del = head.querySelector('.blank-del');
  if (!empty && del) {
    del.remove(); // 有标签了：隐藏删除按钮（按钮也没了页头自然消失）
  } else if (empty && !del) {
    del = el('button', 'blank-del', '删除此页');
    del.title = '删除这个空白页';
    del.addEventListener('click', () => deletePage(pageIdx));
    head.appendChild(del);
  }
}

// 依据 state.pages 重建 .page-views 的 DOM（首两页已有静态节点，其余动态生成）
function renderPages() {
  const views = $('#page-views');
  const pages = state.pages;
  // 首两页固定复用静态节点
  views.querySelectorAll('.page-view[data-dyn]').forEach((n) => n.remove());
  pages.forEach((p, i) => {
    let v;
    if (i === 0) {
      // 第一页复用静态节点（含全部卡片）
      v = views.querySelector(".page-view[data-page='0']");
    } else {
      // 其余为空白页
      v = el('section', 'page-view blank-page');
      v.dataset.page = i;
      v.dataset.dyn = '1';
      v.appendChild(blankPageEl(i));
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
// 注意：删除入口只放在空白页的眉页标签上，指示器不提供删除（第 1 页也常驻指示器）
function renderPager() {
  const pager = $('#pager');
  if (!pager) return;
  pager.textContent = '';
  state.pages.forEach((p, i) => {
    const dot = el('button', 'pager-dot' + (i === pageIndex ? ' sel' : ''));
    dot.title = p.type === 'home' ? '首页' : `第 ${i + 1} 页`;
    dot.addEventListener('click', () => goToPage(i));
    pager.appendChild(dot);
  });
  const add = el('button', 'pager-add', '+');
  add.title = '新增页面';
  add.addEventListener('click', () => {
    if (pageCount() >= 20) { toast('最多 20 页'); return; }
    state.pages.push({ type: 'blank', shortcuts: [] });
    save({ silent: true });
    renderPages();
    goToPage(pageCount() - 1); // 跳到新页
    toast(`已新增第 ${pageCount()} 页`);
  });
  pager.appendChild(add);
}

// 滚轮翻页：一段滚动事件（一次手势）只翻一页
let wheelCooldown = false;
window.addEventListener('wheel', (e) => {
  // 沉浸展示打开时：不翻页（时间已移入沉浸层，主页内容也不该动）
  if (immOpen) { e.preventDefault(); return; }
  // 抽屉打开时：滚轮完全交给抽屉内部滚动（绝不 preventDefault，否则会阻止内部滚动）
  if ($('#bm-drawer').classList.contains('open')) return;
  // 弹窗/zen 模式不翻页（wx/work/fb 等所有 dialog 都算）
  if (document.querySelector('dialog[open]') ||
      document.querySelector('.page').classList.contains('zen')) return;
  if (wheelCooldown || pageAnimTimer) { e.preventDefault(); return; }
  const dir = e.deltaY > 0 ? 1 : e.deltaY < 0 ? -1 : 0;
  if (!dir) return;
  const target = pageIndex + dir;
  if (target < 0 || target >= pageCount()) return;
  e.preventDefault();
  wheelCooldown = true;
  goToPage(target);
  setTimeout(() => { wheelCooldown = false; }, 500);
}, { passive: false, capture: true });

// 键盘翻页：PageUp/PageDown/方向键
window.addEventListener('keydown', (e) => {
  if (immOpen) return; // 沉浸展示打开时不翻页
  if (document.querySelector('dialog[open]')) return; // 弹窗打开时不劫持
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
window.addEventListener('resize', () => { fitCards(); layoutZen(); });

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
// 定位失败/未授权时的默认坐标（成都）
const WEATHER_FALLBACK = { latitude: 30.6598, longitude: 104.0633 };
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

// 用指定坐标立即请求天气并渲染主卡 + 写缓存（定位按钮/定位增强共用）
async function refreshWeatherAt(latitude, longitude) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
    `&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.status);
  const data = await res.json();
  renderWeather(data.current);
  localStorage.setItem(W_CACHE_KEY, JSON.stringify({
    t: Date.now(), current: data.current, latitude, longitude,
  }));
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

/* ---------- 天气详情弹窗（hover 提示 + 点击天气块打开，扩展字段来自 Open-Meteo 接口） ---------- */

const wxDlg = $('#wx-dlg');
const wxBody = $('#wx-body');

// 风向角度 → 中文方位（0°=北，45° 一档，337.5°~22.5° 均为北）
function wxDir(deg) {
  const dirs = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
  const d = Number(deg);
  return Number.isFinite(d) ? `${dirs[Math.round((d % 360) / 45) % 8]}风` : '--';
}

// 预报日期 → 显示名（首日"今天"，其余"周X"）
function wxDayName(iso, i) {
  if (i === 0) return '今天';
  const d = new Date(`${iso}T00:00`);
  return Number.isNaN(d.getTime()) ? iso : `周${'日一二三四五六'[d.getDay()]}`;
}

/* 分时/7日温度折线：原生 SVG，viewBox 700×160，左右留白 34px，
   每点上方标温度值（首位加大高亮），下方标时间/日期标签。 */
const WX_CHART_W = 700;
const WX_CHART_H = 160;
const WX_CHART_PAD = 34;

function wxChartSvg({ labels, values, extraLine = null, extraLabels = null, highlight = 0, labelCls = '', fixedDomain = null, unit = '°' }) {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${WX_CHART_W} ${WX_CHART_H}`);
  const n = values.length;
  if (!n) return svg;
  const lo = fixedDomain ? fixedDomain[0] : (extraLine ? Math.min(...values, ...extraLine) : Math.min(...values));
  const hi = fixedDomain ? fixedDomain[1] : (extraLine ? Math.max(...values, ...extraLine) : Math.max(...values));
  const span = (hi - lo) || 1;
  // 值域映射到 y∈[48, 128]（上方留温度标签、下方留时间标签）
  const yOf = (v) => 128 - ((v - lo) / span) * 80;
  const xOf = (i) => WX_CHART_PAD + (i / (n - 1 || 1)) * (WX_CHART_W - WX_CHART_PAD * 2);
  const line = (vals, cls) => {
    const p = document.createElementNS(svgNS, 'polyline');
    p.setAttribute('points', vals.map((v, i) => `${xOf(i).toFixed(1)},${yOf(v).toFixed(1)}`).join(' '));
    p.setAttribute('class', `wx-chart-line ${cls || ''}`);
    svg.appendChild(p);
  };
  line(values, '');
  if (extraLine) line(extraLine, 'hi');
  // 数据点 + 数值标签（折线首位 = 当前温度/今日，加大高亮）
  const dot = (v, i, cls) => {
    const c = document.createElementNS(svgNS, 'circle');
    c.setAttribute('cx', xOf(i).toFixed(1));
    c.setAttribute('cy', yOf(v).toFixed(1));
    c.setAttribute('r', i === highlight ? 4 : 2.5);
    c.setAttribute('class', `wx-chart-dot ${i === highlight ? 'cur' : (cls || '')}`);
    svg.appendChild(c);
    const t = document.createElementNS(svgNS, 'text');
    t.setAttribute('x', xOf(i).toFixed(1));
    t.setAttribute('y', (yOf(v) - 10).toFixed(1));
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('font-size', i === highlight ? '15' : '12');
    t.setAttribute('font-weight', i === highlight ? '700' : '500');
    t.setAttribute('fill', i === highlight ? '#ff9500' : 'currentColor');
    t.textContent = `${Math.round(v)}${unit}`;
    svg.appendChild(t);
  };
  values.forEach(dot);
  if (extraLine) extraLine.forEach((v, i) => {
    const t = document.createElementNS(svgNS, 'text');
    t.setAttribute('x', xOf(i).toFixed(1));
    t.setAttribute('y', (yOf(v) + 18).toFixed(1));
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('font-size', '12');
    t.setAttribute('fill', 'currentColor');
    t.setAttribute('opacity', '0.85');
    t.textContent = `${Math.round(v)}${unit}`;
    svg.appendChild(t);
  });
  // 底部时间/日期标签：首、尾必标，中间最多抽 6 个等距点
  const show = new Set([0, n - 1]);
  if (n <= 8) { for (let i = 1; i < n - 1; i++) show.add(i); }
  else for (let i = 1; i <= 5; i++) show.add(Math.round((i * (n - 1)) / 6));
  [...show].forEach((i) => {
    const t = document.createElementNS(svgNS, 'text');
    t.setAttribute('x', xOf(i).toFixed(1));
    t.setAttribute('y', WX_CHART_H - 2);
    t.setAttribute('text-anchor', i === 0 ? 'start' : (i === n - 1 ? 'end' : 'middle'));
    t.setAttribute('font-size', '11');
    t.setAttribute('fill', 'currentColor');
    t.setAttribute('opacity', '0.75');
    t.setAttribute('class', labelCls);
    t.textContent = labels[i];
    svg.appendChild(t);
  });
  return svg;
}

function wxChartBlock(title, svg, legendHtml) {
  const holder = el('div'); // 真实元素容器（fragment 的 querySelector 在 append 前不可用）
  if (title) holder.appendChild(el('div', 'wx-sep', title)); // 标题可空（tab 行自带标题）
  const box = el('div', 'wx-chart-wrap');
  box.appendChild(svg);
  holder.appendChild(box);
  if (legendHtml) {
    const lg = el('div', 'wx-chart-legend');
    lg.innerHTML = legendHtml; // 静态结构，无业务文本
    holder.appendChild(lg);
  }
  return holder;
}

// 分时标签 "2026-12-10T14:00" → "14时"
const wxHourLabel = (iso) => `${String(iso).slice(11, 13)}时`;

function renderWxDetail(c, daily, hourly) {
  const [ic, desc] = WMO[c.weather_code] || ['🌡️', '未知'];
  wxBody.textContent = '';
  // 头部合并区：左=图标+整体温度+描述，右=关键指标小表（体感/湿度/风/阵风/风向/气压/云量/降水/日出/日落）
  const hero = el('div', 'wx-hero');
  const heroMain = el('div', 'wx-hero-main');
  heroMain.append(
    el('div', 'wx-hero-temp', `${Math.round(c.temperature_2m)}°C`),
    el('div', 'wx-hero-desc', `${ic} ${desc}`),
  );
  // 定位按钮：点击获取当前位置并重刷天气（主卡 + 详情）
  const locBtn = el('button', 'wx-loc-btn', '📍');
  locBtn.title = '获取当前位置';
  locBtn.addEventListener('click', async () => {
    if (!navigator.geolocation) { toast('浏览器不支持定位'); return; }
    locBtn.classList.add('busy');
    locBtn.textContent = '⋯';
    const done = (ok) => {
      locBtn.classList.remove('busy');
      locBtn.textContent = '📍';
      toast(ok ? '已定位并更新天气' : '定位失败，请检查权限');
    };
    try {
      const coords = await new Promise((res, rej) => {
        navigator.geolocation.getCurrentPosition(
          (p) => res({ latitude: p.coords.latitude, longitude: p.coords.longitude }),
          rej,
          { timeout: 10000, enableHighAccuracy: false },
        );
      });
      // 立即用新坐标请求（主卡 + 详情数据源共用）
      await refreshWeatherAt(coords.latitude, coords.longitude);
      // 清坐标缓存让 loadWeather 走新坐标；写主卡缓存坐标供详情复用
      try {
        const cache = JSON.parse(localStorage.getItem(W_CACHE_KEY) || 'null');
        if (cache) { cache.latitude = coords.latitude; cache.longitude = coords.longitude; localStorage.setItem(W_CACHE_KEY, JSON.stringify(cache)); }
      } catch { /* 缓存读写失败忽略 */ }
      loadWeather();
      await loadWxDetail();
      done(true);
    } catch {
      done(false);
    }
  });
  heroMain.appendChild(locBtn);
  const heroGrid = el('div', 'wx-hero-grid');
  const hi = (k, v) => {
    const d = el('div', 'hi');
    d.append(el('span', 'k', k), el('span', 'v', v));
    return d;
  };
  heroGrid.append(
    hi('体感温度', `${Math.round(c.apparent_temperature)}°C`),
    hi('相对湿度', `${c.relative_humidity_2m}%`),
    hi('风速', `${c.wind_speed_10m} km/h`),
    hi('阵风', `${c.wind_gusts_10m} km/h`),
    hi('风向', wxDir(c.wind_direction_10m)),
    hi('气压', `${c.surface_pressure} hPa`),
    hi('云量', `${c.cloud_cover}%`),
    hi('降水量', `${c.precipitation} mm`),
    hi('日出', String(daily?.sunrise?.[0] || '').slice(11) || '--'),
    hi('日落', String(daily?.sunset?.[0] || '').slice(11) || '--'),
  );
  hero.append(el('div', 'w-ic', ic), heroMain, heroGrid);
  wxBody.appendChild(hero);
  // 分时天气折线（24h，从当前小时起）
  if (hourly?.time?.length && hourly.temperature_2m?.length) {
    const labels = hourly.time.map(wxHourLabel);
    const svg = wxChartSvg({ labels, values: hourly.temperature_2m, highlight: 0 });
    wxBody.appendChild(wxChartBlock('分时天气（24 小时）', svg,
      '<span class="lg"><span class="sw"></span>温度 (°C)</span>'));
  }
  // 未来 7 天：标题行（标题 + 温度/降雨 tab）+ 公用折线容器
  if (daily?.time?.length) {
    const days = daily.time.length;
    const labels = daily.time.map((t, i) => wxDayName(t, i));
    const chartData = { labels, highlight: 0 };
    const drawChart = (mode) => {
      if (mode === 'rain') {
        // 降雨趋势：单线（日降水概率 %），值域固定 0-100 避免小幅波动被放大
        return wxChartSvg({
          ...chartData,
          values: daily.time.map((_, i) => daily.precipitation_probability_max?.[i] ?? 0),
          fixedDomain: [0, 100],
          unit: '%',
        });
      }
      // 温度趋势：双线（最高/最低）
      return wxChartSvg({
        ...chartData,
        values: daily.temperature_2m_max,
        extraLine: daily.temperature_2m_min,
      });
    };
    // 标题行：左标题右 tabs
    const sepRow = el('div', 'wx-sep-row');
    const sepTitle = el('div', 'wx-sep', `未来 ${days} 天趋势`);
    const tabs = el('div', 'wx-tabs');
    const btnTemp = el('button', 'wx-tab on', '温度趋势');
    const btnRain = el('button', 'wx-tab', '降雨趋势');
    tabs.append(btnTemp, btnRain);
    sepRow.append(sepTitle, tabs);
    const chartWrap = wxChartBlock(null, drawChart('temp'),
      '<span class="lg"><span class="sw hi"></span>最高温 (°C)</span>' +
      '<span class="lg"><span class="sw lo"></span>最低温 (°C)</span>');
    // tab 切换：公用同一折线容器，替换 svg 与图例
    const onTab = (mode) => {
      btnTemp.classList.toggle('on', mode === 'temp');
      btnRain.classList.toggle('on', mode === 'rain');
      const box = chartWrap.querySelector('.wx-chart-wrap');
      const old = box.querySelector('svg');
      const svg = drawChart(mode);
      if (old) box.replaceChild(svg, old);
      else box.appendChild(svg);
      const lg = chartWrap.querySelector('.wx-chart-legend');
      if (lg) {
        lg.innerHTML = mode === 'rain'
          ? '<span class="lg"><span class="sw rain"></span>降水概率 (%)</span>'
          : '<span class="lg"><span class="sw hi"></span>最高温 (°C)</span>' +
            '<span class="lg"><span class="sw lo"></span>最低温 (°C)</span>';
      }
    };
    btnTemp.addEventListener('click', () => onTab('temp'));
    btnRain.addEventListener('click', () => onTab('rain'));
    wxBody.append(sepRow, chartWrap);
  }
}

let wxLoading = false;
async function loadWxDetail() {
  if (wxLoading) return;
  wxLoading = true;
  wxBody.textContent = '';
  wxBody.appendChild(el('div', 'wx-loading', '天气数据加载中…'));
  // 坐标与主卡一致：优先上次请求缓存里的坐标，否则用 fallback
  let lat = WEATHER_FALLBACK.latitude;
  let lon = WEATHER_FALLBACK.longitude;
  try {
    const cache = JSON.parse(localStorage.getItem(W_CACHE_KEY) || 'null');
    if (cache?.latitude != null && cache?.longitude != null) { lat = cache.latitude; lon = cache.longitude; }
  } catch { /* 坐标缓存损坏：用 fallback */ }
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,cloud_cover,surface_pressure,wind_speed_10m,wind_direction_10m,wind_gusts_10m` +
      `&hourly=temperature_2m,weather_code,precipitation_probability&forecast_hours=24` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset` +
      `&timezone=auto&forecast_days=7`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(res.status);
    const data = await res.json();
    renderWxDetail(data.current, data.daily, data.hourly);
  } catch {
    wxBody.textContent = '';
    const err = el('div', 'wx-error', '天气详情加载失败');
    const retry = el('button', 'ghost', '重试');
    retry.addEventListener('click', () => loadWxDetail());
    err.appendChild(retry);
    wxBody.appendChild(err);
  } finally {
    wxLoading = false;
  }
}

// 点击天气块打开详情弹窗（hover 有提示条，见 CSS .nb-weather::after）
$('.nb-weather')?.addEventListener('click', () => {
  wxDlg.showModal();
  loadWxDetail();
});
$('#wx-close').addEventListener('click', () => wxDlg.close());
// 点击遮罩关闭（与其它弹窗一致：点击落在 dialog 外部即关闭）
wxDlg.addEventListener('click', (e) => {
  const rect = wxDlg.getBoundingClientRect();
  const inside =
    e.clientX >= rect.left && e.clientX <= rect.right &&
    e.clientY >= rect.top && e.clientY <= rect.bottom;
  if (!inside) wxDlg.close();
});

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

/* ---------- 云笔记：上班/下班倒计时 + 影视/游戏快捷入口 ---------- */

// 兼容读取：旧常量 OFFWORK_HOUR=18 的语义由 state.workHours.end 接管
function workHM(key, fallback) {
  const v = (state.workHours || {})[key];
  return typeof v === 'string' && /^\d{2}:\d{2}$/.test(v) ? v : fallback;
}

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
  const timeEl = $('#nb-offwork-time');
  const subEl = $('#nb-offwork-sub');
  if (!timeEl || !subEl) return;
  const startStr = workHM('start', '09:00');
  const endStr = workHM('end', '18:00');
  const labelEl = document.querySelector('.nb-offwork .nb-label');
  if (labelEl) labelEl.textContent = `${startStr} - ${endStr}`;
  // 解析 HH:MM 为当日分钟数
  const toMin = (s) => {
    const [h, m] = s.split(':').map(Number);
    return h * 60 + m;
  };
  const startMin = toMin(startStr);
  const endMin = toMin(endStr);
  const nowMin = now.getHours() * 60 + now.getMinutes() + now.getSeconds() / 60;
  if (now.getDay() === 0 || now.getDay() === 6) {
    // 周末
    timeEl.textContent = '休息日';
    subEl.textContent = '好好享受假期 🎉';
    return;
  }
  // 以下班为锚点倒计时（上班前显示距上班）
  const dayStart = new Date(now).setHours(0, 0, 0, 0);
  const off = new Date(dayStart + endMin * 60000);
  if (nowMin < startMin) {
    // 还没上班：显示距上班倒计时
    const on = new Date(dayStart + startMin * 60000);
    const d = on - now;
    const h = Math.floor(d / 3600000);
    const m = Math.floor((d % 3600000) / 60000);
    const s = Math.floor((d % 60000) / 1000);
    timeEl.textContent = [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
    subEl.textContent = `距 ${startStr} 上班`;
    return;
  }
  const diff = off - now;
  if (diff <= 0) {
    timeEl.textContent = '已下班';
    subEl.textContent = '辛苦了，路上注意安全 ~';
    return;
  }
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  timeEl.textContent = [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
  const total = Math.max(1, endMin - startMin);
  const pct = Math.max(0, Math.min(100, Math.round(((nowMin - startMin) / total) * 100)));
  subEl.textContent = `距 ${endStr} 下班 · 今日已过 ${pct}%`;
}

// 上班模块右键：修改上班/下班时间（保存后经 save() 自动同步用户 JSON）
const workDlg = $('#work-dlg');
function openWorkDialog() {
  $('#work-start').value = workHM('start', '09:00');
  $('#work-end').value = workHM('end', '18:00');
  workDlg.showModal();
  $('#work-start').focus();
}
$('#work-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const hmRe = /^([01]\d|2[0-3]):[0-5]\d$/;
  const start = $('#work-start').value;
  const end = $('#work-end').value;
  if (!hmRe.test(start) || !hmRe.test(end)) return;
  state.workHours = { start, end };
  save(); // 非 silent → 自动 syncUserFile 推到用户 JSON
  workDlg.close();
  renderOffwork();
  toast(`已更新上班时间 ${start} - ${end}`);
});
$('#work-cancel').addEventListener('click', () => workDlg.close());
document.querySelector('.nb-offwork').addEventListener('contextmenu', (e) => {
  e.preventDefault();
  e.stopPropagation();
  openWorkDialog();
});

function renderNbLinks() {
  for (const [key, sites] of Object.entries(NB_LINKS)) {
    // game/movie 已改为随机封面展示（loadRandomGame/loadRandomMovie），不再渲染快捷链接
    if (key === 'game' || key === 'movie') continue;
    const box = document.querySelector(`#nb-${key} .nb-links-body`);
    if (!box) continue;
    box.textContent = '';
    for (const site of sites) {
      const link = el('div', 'nb-link');
      const ic = el('div', 'nb-link-ic', (site.name || '?').charAt(0));
      const img = faviconImg(site.url, 48);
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

// ---------- 游戏区：随机游戏封面展示 ----------
// 数据链路：Gitee Contents API 拉 share-index.json（key 列表）→ 随机挑 1 个 key →
// Contents API 拉 ankergames/detail/<key>.json（中英文名 + 封面）→
// 渲染封面卡；每次打开 MTabs 随机切换；点击跳 gamefinds 前台详情页。
// 注意走 api/v5 域名（Access-Control-Allow-Origin: *），raw 域名无 CORS 头会被拦。
const GAME_TOKEN = '5ebcc414df93776ccdb1681c0396e54b';
const GAME_API_BASE = 'https://gitee.com/api/v5/repos/hesir00/games/contents';
const GAME_FRONT_URL = 'https://gamefinds.github.io/gamefinds/#/home/';

// ---------- 影视区：随机影视封面展示 ----------
// 链路同游戏区：yunshuchuan-sql 仓库 data/my_counts.json 的 counts key →
// data/movies/<key>.json（t=中文名 / o=英文名 / p=封面）→ 点击跳 macsapps 前台。
const MOVIE_API_BASE = 'https://gitee.com/api/v5/repos/hesir00/yunshuchuan-sql/contents';
const MOVIE_FRONT_URL = 'https://macsapps.github.io/yunshuchuan/#/';

// Gitee Contents API 通用取文件：返回解码后的业务 JSON
async function giteeGetJson(apiBase, filePath, token) {
  const res = await fetch(`${apiBase}/${filePath}`, {
    headers: { Authorization: `token ${token}` },
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`${filePath} ${res.status}`);
  const meta = await res.json();
  // Contents API 返回 {encoding:'base64', content} 包装，需解码一次拿到真 JSON
  if (meta.encoding === 'base64') {
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob((meta.content || '').replace(/\s/g, '')), (c) => c.charCodeAt(0))));
  }
  return meta;
}

// 封面卡通用渲染：容器 id / 数据 / 详情跳转地址
// hoverDetail：悬浮展开的详情数据（电影/游戏各存一份，供浮层渲染）
const nbDetail = { movie: null, game: null };

function renderCoverCard(bodyId, game, detailUrl) {
  const body = $(`#${bodyId}`);
  if (!body) return;
  body.textContent = '';
  const card = el('div', 'nb-game-card');
  if (game.cover) {
    const img = el('img', 'nb-game-cover');
    img.src = game.cover;
    img.alt = game.nameZh || game.nameEn;
    img.loading = 'lazy';
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => { card.classList.add('noimg'); img.remove(); };
    card.appendChild(img);
  } else {
    card.classList.add('noimg');
  }
  const info = el('div', 'nb-game-info');
  const zh = el('div', 'nb-game-zh', game.nameZh || game.nameEn || '');
  const en = el('div', 'nb-game-en', game.nameZh ? (game.nameEn || '') : '');
  info.append(zh, en);
  if (!game.nameZh && !game.nameEn) info.textContent = '';
  card.appendChild(info);
  card.title = '打开详情页';
  card.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey) openNewTab(detailUrl);
    else openUrl(detailUrl);
  });
  card.addEventListener('auxclick', (e) => {
    if (e.button === 1) { e.preventDefault(); openNewTab(detailUrl); }
  });
  body.appendChild(card);
  // 记录详情数据 + 悬浮触发（body 是 #nb-movie-body / #nb-game-body，其父块 #nb-movie / #nb-game）
  const block = body.closest('.nb-item');
  const kind = bodyId === 'nb-movie-body' ? 'movie' : 'game';
  nbDetail[kind] = game;
  bindNbHover(block, kind);
}

function renderCoverError(bodyId, msg) {
  const body = $(`#${bodyId}`);
  if (!body) return;
  body.textContent = '';
  body.appendChild(el('div', 'nb-game-error', msg));
}

/* ---------- 影视/游戏悬浮详情浮层 ----------
   鼠标移到 #nb-movie / #nb-game 块上，上方展开浮动详情区（大封面 + 评分/类型/主演等 + 简介）；
   浮层 fixed 定位不挤压布局；延迟 100ms 防误触；隐藏用 document 级几何判定：
   鼠标在「触发块 ∪ 块与浮层间走廊 ∪ 浮层」联合区内就保持（横穿邻居走向浮层不消失），
   移出联合区 120ms 后收起。 */
let nbHoverTimer = null;
let nbHoverKind = null;
const nbHoverPop = document.createElement('div');
nbHoverPop.id = 'nb-hover-pop';
nbHoverPop.className = 'nb-hover-pop hidden';
document.body.appendChild(nbHoverPop);

// 转义 HTML（简介/人名等业务文本直接 innerHTML 前先转义）
function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function renderNbHoverPop(kind) {
  const d = nbDetail[kind];
  if (!d) return false;
  const stars = [];
  const score = parseFloat(d.rating);
  if (Number.isFinite(score)) {
    // 10 分制 → 5 星（半星用实心近似，保证可读）
    for (let i = 1; i <= 5; i++) stars.push(score >= i * 2 - 1 ? '★' : '☆');
  }
  const metaBits = [];
  if (d.year) metaBits.push(escHtml(d.year));
  if (d.runtime) metaBits.push(escHtml(d.runtime));
  if (d.releaseDate) metaBits.push(escHtml(d.releaseDate));
  if (d.size) metaBits.push(`容量 ${escHtml(d.size)}`);
  if (d.version) metaBits.push(escHtml(d.version));
  const peopleBits = [];
  if (d.director) peopleBits.push(`导演：${escHtml(d.director)}`);
  if (d.actors?.length) peopleBits.push(`主演：${d.actors.map(escHtml).join(' / ')}`);
  if (d.developer) peopleBits.push(`开发：${escHtml(d.developer)}`);
  if (d.publisher) peopleBits.push(`发行：${escHtml(d.publisher)}`);
  nbHoverPop.innerHTML = `
    <div class="nbhp-head">
      <img class="nbhp-cover" src="${escHtml(d.cover || '')}" alt="" referrerpolicy="no-referrer"/>
      <div class="nbhp-main">
        <div class="nbhp-zh">${escHtml(d.nameZh || d.nameEn || '')}</div>
        ${d.nameZh && d.nameEn ? `<div class="nbhp-en">${escHtml(d.nameEn)}</div>` : ''}
        ${score ? `<div class="nbhp-rating"><span class="nbhp-stars">${stars.join('')}</span><span class="nbhp-score">${score.toFixed(1)}</span></div>` : ''}
        ${d.genres?.length ? `<div class="nbhp-genres">${d.genres.slice(0, 5).map((g) => `<span class="nbhp-tag">${escHtml(g)}</span>`).join('')}</div>` : ''}
      </div>
    </div>
    ${metaBits.length ? `<div class="nbhp-meta">${metaBits.map((t) => `<span>${t}</span>`).join('<i class="nbhp-dot"></i>')}</div>` : ''}
    ${peopleBits.length ? `<div class="nbhp-people">${peopleBits.map((t) => `<div>${t}</div>`).join('')}</div>` : ''}
    ${d.description ? `<div class="nbhp-desc">${escHtml(String(d.description).slice(0, 110))}${String(d.description).length > 110 ? '…' : ''}</div>` : ''}
  `;
  // MV3 CSP 禁止内联事件属性，封面失败隐藏必须由外部脚本绑定。
  const cover = nbHoverPop.querySelector('.nbhp-cover');
  if (cover) cover.addEventListener('error', () => { cover.style.display = 'none'; }, { once: true });
  return true;
}

function positionNbHoverPop(block) {
  const b = block.getBoundingClientRect();
  nbHoverPop.style.visibility = 'hidden';
  nbHoverPop.classList.remove('hidden');
  const pw = nbHoverPop.offsetWidth;
  const ph = nbHoverPop.offsetHeight;
  // 默认出现在块正上方留 8px 间距；贴近顶/左/右边缘时收进视口
  let x = b.left + b.width / 2 - pw / 2;
  let y = b.top - ph - 8;
  x = Math.max(12, Math.min(x, window.innerWidth - pw - 12));
  if (y < 12) y = b.bottom + 8; // 上方放不下改到下方
  nbHoverPop.style.left = Math.round(x) + 'px';
  nbHoverPop.style.top = Math.round(y) + 'px';
  nbHoverPop.style.visibility = '';
  // 缓存最终几何（含块与浮层之间的走廊），供 document 级 mousemove 命中判定
  const p = nbHoverPop.getBoundingClientRect();
  nbHoverZone = {
    block: { left: b.left, top: b.top, right: b.right, bottom: b.bottom },
    // 走廊：块与浮层之间的 8px 空隙（横向取两者重叠范围），跨越间隙不算移出
    corridor: {
      left: Math.min(b.left, p.left), right: Math.max(b.right, p.right),
      top: Math.min(b.bottom, p.bottom), bottom: Math.max(b.top, p.top),
    },
    pop: { left: p.left, top: p.top, right: p.right, bottom: p.bottom },
  };
}

// 鼠标是否在悬浮保持区内（触发块 / 走廊 / 浮层任一命中）
function inNbHoverZone(mx, my) {
  if (!nbHoverZone) return false;
  const hit = (r) => mx >= r.left && mx <= r.right && my >= r.top && my <= r.bottom;
  return hit(nbHoverZone.block) || hit(nbHoverZone.pop) || hit(nbHoverZone.corridor);
}

function showNbHover(kind, block) {
  if (!renderNbHoverPop(kind)) return;
  clearTimeout(nbHoverTimer);
  const b = block.getBoundingClientRect();
  nbHoverTimer = setTimeout(() => {
    if (nbHoverKind !== kind) return;
    // 触发时鼠标已快速掠过离开块则不再弹出（防误触）
    if (nbHoverX >= 0 &&
        (nbHoverX < b.left || nbHoverX > b.right || nbHoverY < b.top || nbHoverY > b.bottom)) return;
    positionNbHoverPop(block);
    nbHoverPop.classList.add('on');
  }, 100); // 100ms 防误触（原 300ms 反馈迟钝）
}

function hideNbHover() {
  clearTimeout(nbHoverTimer);
  nbHoverKind = null;
  nbHoverZone = null;
  nbHoverPop.classList.remove('on');
}

function bindNbHover(block, kind) {
  if (!block || block.dataset.nbHoverBound) return;
  block.dataset.nbHoverBound = '1';
  block.addEventListener('mouseenter', () => { nbHoverKind = kind; showNbHover(kind, block); });
  block.addEventListener('mouseleave', () => {
    // 隐藏统一交给 document 级 mousemove 几何判定（鼠标移出保持区 120ms 后收起）
    clearTimeout(nbHoverHideTimer);
    nbHoverHideTimer = setTimeout(() => {
      if (!nbHoverKind) return;
      const zone = nbHoverZone;
      if (!zone || !inNbHoverZone(nbHoverX, nbHoverY)) hideNbHover();
    }, 120);
  });
}
let nbHoverHideTimer = null;
let nbHoverZone = null;
let nbHoverX = -1;
let nbHoverY = -1;
// document 级追踪：mousemove 持续记录坐标（mouseleave 判定时用最近位置，不怕事件时序）
document.addEventListener('mousemove', (e) => {
  nbHoverX = e.clientX;
  nbHoverY = e.clientY;
  // 浮层展开时移出保持区 → 120ms 后收起；期间回到区内（横穿邻居）则取消收起
  if (nbHoverKind && nbHoverZone && nbHoverPop.classList.contains('on')) {
    if (!inNbHoverZone(nbHoverX, nbHoverY)) {
      clearTimeout(nbHoverHideTimer);
      nbHoverHideTimer = setTimeout(() => {
        if (nbHoverKind && nbHoverZone && !inNbHoverZone(nbHoverX, nbHoverY)) hideNbHover();
      }, 120);
    } else {
      clearTimeout(nbHoverHideTimer);
    }
  }
}, { passive: true });
// 浮层内点击跳详情页
nbHoverPop.addEventListener('click', () => {
  const d = nbDetail[nbHoverKind];
  if (d?.detailUrl) openUrl(d.detailUrl);
});
// 滚轮翻页/页面切换时收起浮层
window.addEventListener('wheel', hideNbHover, { passive: true });

// ---------- 索引数据本地缓存 ----------
// share-index.json / my_counts.json 变化频率低（天级），每次开页都拉全量浪费带宽与时间。
// 缓存进 chrome.storage.local（双击预览退回 localStorage），带 TTL：
//   - 命中且未过期 → 直接用缓存，不发网络请求（开页只随机拉 1 个 detail，共 1 次请求）
//   - 过期/无缓存 → 拉远端并写回缓存；远端失败时降级用过期旧缓存（有总比失败强）
const CACHE_KEY_PREFIX = 'nbcache:';
async function cacheGet(key) {
  if (hasChrome) {
    const got = await chrome.storage.local.get(CACHE_KEY_PREFIX + key);
    return (got[CACHE_KEY_PREFIX + key]) ?? null;
  }
  try { return JSON.parse(localStorage.getItem(CACHE_KEY_PREFIX + key)); } catch { return null; }
}
async function cacheSet(key, data) {
  if (hasChrome) await chrome.storage.local.set({ [CACHE_KEY_PREFIX + key]: data });
  else localStorage.setItem(CACHE_KEY_PREFIX + key, JSON.stringify(data));
}
async function cachedGiteeJson(cacheKey, apiBase, filePath, token, ttlMs) {
  const hit = await cacheGet(cacheKey);
  const now = Date.now();
  if (hit && typeof hit.at === 'number' && now - hit.at < ttlMs && hit.data != null) {
    return hit.data; // 命中：0 网络请求
  }
  try {
    const fresh = await giteeGetJson(apiBase, filePath, token);
    await cacheSet(cacheKey, { at: now, data: fresh });
    return fresh;
  } catch (err) {
    if (hit && hit.data != null) return hit.data; // 网络失败降级：用过期旧缓存
    throw err;
  }
}

async function loadRandomGame() {
  const body = $('#nb-game-body');
  if (!body) return;
  try {
    // 索引走本地缓存（TTL 24h）：share-index/my_counts 变化频率低，避免每次开页都拉全量
    const index = await cachedGiteeJson('gameShareIndex', GAME_API_BASE, 'ankergames/share-index.json', GAME_TOKEN, 24 * 3600e3);
    const keys = Object.keys((index && index.shares) || {});
    if (!keys.length) throw new Error('分享列表为空');
    const slug = keys[Math.floor(Math.random() * keys.length)];
    const det = await giteeGetJson(GAME_API_BASE, `ankergames/detail/${encodeURIComponent(slug)}.json`, GAME_TOKEN);
    renderCoverCard('nb-game-body', {
      nameZh: det.name_zh || '',
      nameEn: det.name || det.name_en || '',
      cover: det.cover || det.cover_webp || '',
      // 悬浮详情扩展字段
      rating: det.rating?.average ?? det.rating?.score ?? '',
      genres: det.genres || [],
      size: det.size || '',
      version: det.version || '',
      releaseDate: det.release_date || '',
      developer: det.developer?.name || '',
      publisher: det.publisher?.name || '',
      description: det.description || det.description_en || '',
      detailUrl: GAME_FRONT_URL + encodeURIComponent(slug),
    }, GAME_FRONT_URL + encodeURIComponent(slug));
  } catch (err) {
    renderCoverError('nb-game-body', '游戏数据加载失败');
  }
}

async function loadRandomMovie() {
  const body = $('#nb-movie-body');
  if (!body) return;
  try {
    const counts = await cachedGiteeJson('movieCounts', MOVIE_API_BASE, 'data/my_counts.json', GAME_TOKEN, 24 * 3600e3);
    const keys = Object.keys((counts && counts.counts) || {});
    if (!keys.length) throw new Error('影视列表为空');
    const id = keys[Math.floor(Math.random() * keys.length)];
    const det = await giteeGetJson(MOVIE_API_BASE, `data/movies/${encodeURIComponent(id)}.json`, GAME_TOKEN);
    // 图床 http 占比高：升 https 防止扩展页 mixed content 拦截
    const cover = String(det.p || '').replace(/^http:\/\//, 'https://');
    renderCoverCard('nb-movie-body', {
      nameZh: det.t || '',
      nameEn: det.o || '',
      cover,
      // 悬浮详情扩展字段（电影字段为单字母缩写：f=评分 g=类型 z=主演 d=导演 s=片长 y=年代 j=简介）
      rating: det.f || '',
      genres: det.g || [],
      actors: (det.z || []).slice(0, 4),
      director: det.d || '',
      runtime: det.s || '',
      year: det.y || '',
      description: det.j || '',
      detailUrl: MOVIE_FRONT_URL,
    }, MOVIE_FRONT_URL);
  } catch (err) {
    renderCoverError('nb-movie-body', '影视数据加载失败');
  }
}

loadRandomGame();
loadRandomMovie();

// 点击时间或日期都可切换（整个时间块可点）
$('.time-header').addEventListener('click', () => {
  state.zen = !state.zen;
  save({ silent: true });
  applyZen();
});

/* ---------- 时钟与日历 ---------- */

/* ----- 翻页时钟（split-flap）：#time 内构建 时:分:秒 6 张翻卡 -----
   结构：.flip-unit（卡）= 静态上/下半面 + 动画上折叶/下折叶；
   数值变化时上折叶（旧值）向前折下，随后下折叶（新值）展开落位。
   时/分按位变化才翻，秒每秒翻。 */
const FLIP_SLOTS = [];
function buildFlipClock(root) {
  root.textContent = '';
  const groups = ['hour', 'minute', 'second'];
  groups.forEach((g, gi) => {
    for (let di = 0; di < 2; di++) {
      const unit = el('div', 'flip-unit');
      const upper = el('div', 'flip-upper');
      const lower = el('div', 'flip-lower');
      const leafTop = el('div', 'flip-leaf-top');
      const leafBottom = el('div', 'flip-leaf-bottom');
      // span 占整卡高，靠父级半面 overflow 裁出字形上半/下半
      upper.appendChild(el('span'));
      lower.appendChild(el('span'));
      leafTop.appendChild(el('span'));
      leafBottom.appendChild(el('span'));
      unit.append(upper, lower, leafTop, leafBottom);
      root.appendChild(unit);
      FLIP_SLOTS.push({ unit, upper, lower, leafTop, leafBottom, val: null, group: g, digit: di });
    }
    if (gi < groups.length - 1) {
      const sep = el('div', 'flip-sep');
      sep.append(el('i'), el('i')); // 上下两枚圆点
      root.appendChild(sep);
    }
  });
}

function setFlipSlot(slot, digit) {
  if (slot.val === digit) return;
  const prev = slot.val;
  slot.val = digit;
  const text = String(digit);
  // 半面基础值直接落位（首次渲染无动画）
  if (prev == null) {
    slot.upper.firstChild.textContent = text;
    slot.lower.firstChild.textContent = text;
    return;
  }
  // 翻页经典时序：静态上半即刻换新值（被旧值上折叶盖住）→ 上折叶（旧值）
  // 折下（0.36s）→ 静态下半此刻才换新值 → 下折叶（新值）展开盖住落位
  slot.leafTop.firstChild.textContent = String(prev);
  slot.upper.firstChild.textContent = text;
  slot.lower.firstChild.textContent = String(prev);
  slot.leafBottom.firstChild.textContent = text;
  const myVal = digit;
  setTimeout(() => {
    if (slot.val === myVal) slot.lower.firstChild.textContent = text;
  }, 360);
  slot.unit.classList.remove('go');
  void slot.unit.offsetWidth; // 重排重启动画
  slot.unit.classList.add('go');
}

/* ---------- 沉浸展示：翻页时钟全屏居中 ----------
   点击「沉浸展示」→ 浏览器全屏 + #time/#date 整块移入 #imm-clock
   （DOM 引用不变，FLIP_SLOTS/tick 照常驱动，字号放大即整体放大）；
   Esc 或 ✕ 退出；用户按 F11/原生 Esc 退出全屏时同步退出沉浸层。 */

const immEl = $('#imm');
const immClock = $('#imm-clock');
const immHeader = $('.time-header');
let immOpen = false;

function enterImm() {
  if (immOpen) return;
  immOpen = true;
  immClock.append($('#time'), $('#date'));
  immEl.classList.remove('hidden');
  requestAnimationFrame(() => immEl.classList.add('on'));
  // 浏览器全屏（须由用户手势触发；被拒/不支持不阻塞沉浸层）
  if (document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen().catch(() => {});
  }
}

function exitImm(skipExitFs) {
  if (!immOpen) return;
  immOpen = false;
  immEl.classList.remove('on');
  // 移回时间区原位（「沉浸展示」按钮之前）
  immHeader.insertBefore($('#time'), $('#imm-open'));
  immHeader.insertBefore($('#date'), $('#imm-open'));
  setTimeout(() => { if (!immOpen) immEl.classList.add('hidden'); }, 320);
  if (!skipExitFs && document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
  }
}

$('#imm-open').addEventListener('click', (e) => {
  e.stopPropagation(); // 不触发时间区的 zen 切换
  enterImm();
});
$('#imm-close').addEventListener('click', () => exitImm(false));
// Esc 退出（非全屏兜底；全屏下 Esc 先触发 fullscreenchange 路径）
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && immOpen) exitImm(false);
});
// 用户以原生方式（F11/Esc 系统手势）退出全屏 → 同步退出沉浸层
document.addEventListener('fullscreenchange', () => {
  if (immOpen && !document.fullscreenElement) exitImm(true);
});

function tick() {
  const d = new Date();
  const digits = [
    Math.floor(d.getHours() / 10), d.getHours() % 10,
    Math.floor(d.getMinutes() / 10), d.getMinutes() % 10,
    Math.floor(d.getSeconds() / 10), d.getSeconds() % 10,
  ];
  FLIP_SLOTS.forEach((slot, i) => setFlipSlot(slot, digits[i]));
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

$('#engine-sel')?.addEventListener('change', (e) => {
  state.engine = e.target.value;
  save({ silent: true });
  syncEngine();
});

/* ---------- 模糊度设置：单滑轨统一调节（弹层除外，保持默认） ---------- */

// 统一模糊度 → CSS 变量映射；持久化于 state.blur = 14（px，0 = 关闭毛玻璃模糊）。
// 弹层（右键菜单/抽屉/弹窗/toast）不跟随，保留 --blur-s 的 CSS 默认 14px。
const BLUR_VAR = '--blur-px';

// 把统一模糊度应用到文档根变量（init 与拖动时调用）
function applyBlur() {
  const v = Number.isFinite(state.blur) ? state.blur : null;
  document.documentElement.style.setProperty(BLUR_VAR, v == null ? '' : `${v}px`);
}

// 初始化滑轨位置并绑定 input 事件（拖动即时生效，change 时持久化）
function initBlurControls() {
  const input = document.getElementById('blur-all');
  const val = document.getElementById('blur-all-val');
  if (!input || !val) return;
  const cur = Number.isFinite(state.blur) ? state.blur : Number(input.value);
  input.value = cur;
  val.textContent = cur;
  input.addEventListener('input', () => {
    val.textContent = input.value;
    state.blur = Number(input.value);
    applyBlur();
  });
  input.addEventListener('change', () => {
    save({ silent: true }); // 偏好类数据，不触发云同步
  });
  applyBlur();
}

/* ---------- favicon 工具 ---------- */

function domOf(url) {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

// 图标背景色预设（8 色），按名称哈希自动取色时也从这个序列取，保证观感统一
const ICON_COLORS = ['#ff3b30', '#ff9500', '#34c759', '#00b3a4', '#007aff', '#5856d6', '#af52de', '#ff2d55'];

// 按名称哈希从预设里取色（无自定义色时的默认底色）
function letterColor(text) {
  let h = 0;
  for (const c of text || '') h = (h * 31 + c.codePointAt(0)) >>> 0;
  return ICON_COLORS[h % ICON_COLORS.length];
}

// 图标获取：并行探测全部源，最终展示分辨率最高的一张——有高清的显示高清的，没有才用下一级。
// 旧顺序链「首个达标即锁定」的模糊根因：32px 的 favicon.ico 先到就锁死，即便镜像有 512px 也不再尝试。
// 现在各源（Chrome 缓存 _favicon → 站点 /favicon.ico → favicon.im 镜像）同时探测：
// - 任一源成功立即先显示（首字母尽快隐藏，不等最慢的源）；
// - 更高分辨率的源随后到达就原地换图（缓存命中秒换，has-icon 状态保持不闪烁）；
// - 全部探测结束后兜底对齐一次，确保最终展示的就是最高清那张；
// - 所有源都失败才移除图片，露出首字母色块。
// svg 矢量图无固定分辨率，视为最高级，之后不会被位图替换。
// 每源 6s 超时：网络不通时请求可能一直挂起（onerror 不触发）。
// size 语义 = 槽位实际显示像素（dock 57 / 常用 57 / 弹窗 60 / 网格 57…）。
function faviconImg(url, size = 57) {
  const img = el('img');
  const tries = [];
  // Chrome 内置缓存：请求 2 倍槽位（高分屏预留），命中即高清且零网络请求
  if (hasChrome && chrome.runtime?.getURL) {
    tries.push(chrome.runtime.getURL(`_favicon/?pageUrl=${encodeURIComponent(url)}&size=${Math.min(128, size * 2)}`));
  }
  try { tries.push(new URL(url).origin + '/favicon.ico'); } catch { /* 忽略非法网址 */ }
  const dom = domOf(url);
  if (dom) tries.push(`https://favicon.im/${dom}?larger=true`);
  if (!tries.length) { img.remove(); return img; }

  const isSvgSrc = (src) => /(\.svg(\?|$)|image\/svg)/i.test(src || '');
  const pool = [];           // 全部成功源 [{ src, w }]，可见图意外失败时按分辨率取备选
  const burned = new Set();  // 在可见图上加载失败过的 src，不再重试
  let best = null;           // 当前分辨率最高的成功源
  let settled = 0;           // 已终结（成功/失败/超时）的探测数
  let shown = false;         // 可见图是否已设置过 src
  let done = false;          // 是否全部探测结束

  const show = (cand) => { shown = true; img.src = cand.src; };
  const pickBest = () => pool.filter((c) => !burned.has(c.src)).sort((a, b) => b.w - a.w)[0];
  const finish = () => {
    if (done) return;
    done = true;
    const alt = pickBest();
    if (!alt) { img.remove(); return; } // 全灭：露出首字母色块
    if (!shown || img.getAttribute('src') !== alt.src) show(alt); // 兜底对齐到最高清
  };
  // 每源独立 Image 探测：成功登记进池，若刷新最高分且可见图还没锁 SVG 就先显示/升级
  const probe = (src) => {
    const im = new Image();
    let over = false;
    const settle = () => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      settled += 1;
      if (settled >= tries.length) finish();
    };
    const timer = setTimeout(settle, 6000);
    im.onload = () => {
      if (over) return;
      const cand = { src, w: isSvgSrc(src) ? Infinity : im.naturalWidth };
      pool.push(cand);
      if ((!best || cand.w > best.w) && !done && !burned.has(src)) {
        best = cand;
        show(cand); // 首个成功立即显示，更高清的到达后原地升级
      }
      settle();
    };
    im.onerror = settle;
    im.src = src;
  };
  // 可见图加载失败（如缓存被清）：换成功池里下一高清张；探测未结束时等后续源再试
  img.onerror = () => {
    burned.add(img.getAttribute('src'));
    best = pickBest() || null; // 失败源出局，后续探测的升级判断以可用池为准
    const alt = pickBest();
    if (alt) show(alt);
    else if (done) img.remove();
  };
  tries.forEach(probe);
  return img;
}

// 首字母降级层：包成 span，图片成功加载后由 .has-icon 隐藏，避免透明 PNG logo 透出字母。
// 图片加载失败被移除时，容器自动失去 .has-icon，首字母重新露出。
// 图标首字母：iconText（用户自定义显示文字）优先，否则取名称首字符
function letterSpan(text, iconText) {
  const t = (iconText || '').trim();
  return el('span', 'letter', t ? t : (text || '?').charAt(0).toUpperCase());
}

// 文字图标字号自适应：缩放 class 加在 .letter 子元素上（em 相对 .icon 自身基准字号，
// 而非父级文字字号），57px 图标（22px 基准）下 2字≈15px/3字≈13px/4字≈11px。
// 1 字不缩；组内 mini 格基准小（10px），同比例缩小仍协调。
function applyTextIconFit(box, text) {
  const n = [...(text || '').trim()].length;
  const letter = box.querySelector(':scope > .letter');
  if (!letter) return;
  letter.classList.toggle('fit-2', n === 2);
  letter.classList.toggle('fit-3', n === 3);
  letter.classList.toggle('fit-4', n >= 4);
}
// 给图片绑定加载成功标记：加载到真实内容才隐藏首字母（naturalWidth>0 防止空图误判）
function bindIconLoaded(box, img) {
  img.addEventListener('load', () => {
    if (img.naturalWidth > 0) box.classList.add('has-icon');
  });
  return img;
}

// 图标层：优先自定义上传图片 → 记录的图标地址(iconUrl) → 自动获取链（首字母仅在无图/图失败时显示）
// shortcut.iconColor：用户在编辑弹窗选的背景色（8 色预设之一），为空时按名称哈希取预设色
// shortcut.iconText：用户自定义图标文字（≤2 字）。设置后图标固定显示「文字+背景色」，不加载网站图标；
// 图片加载失败时仍降级露出该文字。iconText 与 iconUrl/icon 互斥：iconText 优先。
function buildIcon(shortcut) {
  const icon = el('div', 'icon');
  icon.appendChild(letterSpan(shortcut.name, shortcut.iconText));
  icon.style.background = shortcut.iconColor || letterColor(shortcut.name);
  const textIcon = (shortcut.iconText || '').trim();
  applyTextIconFit(icon, textIcon); // 文字图标字数自适应缩小
  if (shortcut.icon) {
    const img = el('img');
    img.src = shortcut.icon;
    img.onerror = () => { icon.classList.remove('has-icon'); img.remove(); };
    icon.appendChild(bindIconLoaded(icon, img));
  } else if (textIcon) {
    // 文字图标：跳过图片加载，图标恒为「文字 + 背景色」
  } else if (shortcut.iconUrl) {
    const img = el('img');
    img.src = shortcut.iconUrl;
    img.onerror = () => { icon.classList.remove('has-icon'); img.remove(); }; // 记录地址失效：露字母
    icon.appendChild(bindIconLoaded(icon, img));
  } else {
    icon.appendChild(bindIconLoaded(icon, faviconImg(shortcut.url, 57)));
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

  // 首页最多 12 个标签：可见标签（fixed 固定 + 未进 Dock 的自建标签）满 12 个时隐藏「添加」按钮
  const APPS_MAX = 12;
  const visibleCount =
    fixedApps.length + state.shortcuts.filter((s) => !state.dock.includes(s.id)).length;
  if (visibleCount < APPS_MAX) {
    const add = el('div', 'tile add');
    add.dataset.title = '添加网址';
    add.append(el('div', 'icon', '+'));
    add.addEventListener('click', () => openDialog(null));
    grid.appendChild(add);
  }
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
    icon.appendChild(letterSpan(s.name, s.iconText));
    icon.style.background = s.iconColor || letterColor(s.name);
    applyTextIconFit(icon, s.iconText); // 文字图标字数自适应缩小
    if (s.icon) {
      const img = el('img');
      img.src = s.icon;
      img.onerror = () => { icon.classList.remove('has-icon'); img.remove(); };
      icon.appendChild(bindIconLoaded(icon, img));
    } else if (!(s.iconText || '').trim()) {
      icon.appendChild(bindIconLoaded(icon, faviconImg(s.url, 57)));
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
    icon.appendChild(letterSpan(site.title, site.iconText));
    icon.style.background = site.iconColor || letterColor(site.title);
    applyTextIconFit(icon, site.iconText); // 文字图标字数自适应缩小
    // 右键「编辑图标」写入自定义图标后，优先显示它（含失败降级）
    const tsText = (site.iconText || '').trim();
    if (site.icon || site.iconUrl) {
      const img = el('img');
      img.src = site.icon || site.iconUrl;
      img.onerror = () => {
        icon.classList.remove('has-icon');
        img.remove();
        if (!tsText) icon.appendChild(bindIconLoaded(icon, faviconImg(site.url, 57)));
      };
      icon.appendChild(bindIconLoaded(icon, img));
    } else if (!tsText) {
      icon.appendChild(bindIconLoaded(icon, faviconImg(site.url, 57)));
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
  ctx.classList.remove('group-ctx');
  ctx.innerHTML = '';
}

function openContextMenu(e, idx, zone = 'app', pageIdx = null) {
  closeContextMenu();

  // 空白页自由标签：尺寸切换（1x1 图标 / 其余跨格色块），与组布局菜单同款控件。
  if (zone === 'page') {
    const page = state.pages[pageIdx];
    const s = page?.shortcuts?.[idx];
    if (s && !s.isGroup) {
      const current = normPageTileSize(s.size);
      ctx.appendChild(el('div', 'ctx-layout-head', '尺寸'));
      const sizeGrid = el('div', 'ctx-layout-grid');
      PAGE_TILE_SIZES.forEach((value) => {
        const label = value.replace('x', '×');
        const item = el('div', `ctx-layout-btn${current === value ? ' sel' : ''}`, label);
        item.setAttribute('role', 'button');
        item.setAttribute('tabindex', '0');
        item.addEventListener('click', () => {
          closeContextMenu();
          if (current === value) return;
          s.size = value;
          save();
          renderBlankGrid(pageIdx);
        });
        item.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); item.click(); }
        });
        sizeGrid.appendChild(item);
      });
      ctx.appendChild(sizeGrid);
      ctx.appendChild(el('div', 'ctx-sep'));
    }
  }

  const editItem = el('div', 'ctx-item', '编辑图标');
  editItem.addEventListener('click', () => {
    closeContextMenu();
    if (zone === 'top') openTopDialog(idx);
    else if (zone === 'page') openDialog(idx, 'page', pageIdx);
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
    if (zone === 'page') {
      const page = state.pages[pageIdx];
      if (!page || !Array.isArray(page.shortcuts)) return;
      page.shortcuts.splice(idx, 1);
      await save();
      renderBlankGrid(pageIdx);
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
let editScope = 'app'; // app | top | page：编辑目标是应用条目、常用固定项还是空白页标签
let editTopKey = null; // 编辑常用项时原网址的归一化值，用于定位 topPins 条目
let editPageIdx = null; // 编辑空白页标签时所在页索引
let draft = null; // 弹窗中的临时图标数据

// draft.iconMode：'image'（默认，显示网站/上传图标）| 'text'（文字图标，显示「文字+背景色」）。
// text 档下若 iconText 为空则退化显示名称首字母（仍为文字形态）；image 档下 iconText 仅作备份字段保留。
function renderDraftIcon() {
  const textMode = draft.iconMode === 'text' && (draft.iconText || '').trim();
  dlgIcon.textContent = '';
  // 切档/改字重渲染时清掉上一轮图片加载留下的 has-icon：
  // 该类会经 CSS（.dlg-icon.has-icon .letter{display:none}）隐藏文字层，残留会导致文字图标档预览空白
  dlgIcon.classList.remove('has-icon');
  // 预览语义：text 模式显示 iconText（空则首字母兜底）；image 模式显示首字母（被图片覆盖）
  dlgIcon.appendChild(letterSpan(draft.name, textMode ? draft.iconText : ''));
  dlgIcon.style.background = draft.iconColor || letterColor(draft.name);
  applyTextIconFit(dlgIcon, textMode ? draft.iconText : '');
  dlgIcon.classList.toggle('text-mode', draft.iconMode === 'text');
  paintIconColors();
  if (draft.iconMode === 'text') {
    return; // 文字图标：预览恒为「文字 + 背景色」，不加载任何图片
  }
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
    dlgIcon.appendChild(bindIconLoaded(dlgIcon, faviconImg(draft.url || '', 60)));
  }
}

// 图标展示模式分段控件：image=显示图标，text=显示文字图标；联动文字输入框显隐与预览
function syncIconModeUI() {
  const seg = $('#icon-mode-seg');
  if (!seg) return;
  seg.querySelectorAll('button').forEach((b) => b.classList.toggle('sel', b.dataset.v === (draft.iconMode || 'image')));
  $('#f-icon-text-field').hidden = draft.iconMode !== 'text';
}

function openDialog(idx, scope = 'app', pageIdx = null) {
  editIdx = idx;
  editScope = scope;
  editPageIdx = pageIdx;
  // 数据源：app→shortcuts；page→对应空白页的 shortcuts
  const list = scope === 'page' ? ((state.pages[pageIdx] || {}).shortcuts || []) : state.shortcuts;
  const s = idx == null ? { name: '', url: '' } : list[idx];
  draft = { ...(s || { name: '', url: '' }) };
  // 图标展示模式：iconText 已存在或历史数据显式存了 text 模式 → 文字图标；否则默认 image
  draft.iconMode = draft.iconMode || (draft.iconText ? 'text' : 'image');
  if (!draft.icon && !draft.iconUrl) draft.iconUrl = autoIconUrl(draft.url || '');
  $('#dlg-title').textContent = idx == null ? '添加网址' : '编辑图标';
  $('#f-name').value = draft.name || '';
  $('#f-icon-text').value = draft.iconText || '';
  $('#f-url').value = draft.url || '';
  syncIconModeUI();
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
  draft.iconMode = draft.iconMode || (draft.iconText ? 'text' : 'image');
  if (!draft.icon && !draft.iconUrl) draft.iconUrl = autoIconUrl(site.url);
  $('#dlg-title').textContent = '编辑图标';
  $('#f-name').value = draft.name || '';
  $('#f-icon-text').value = draft.iconText || '';
  $('#f-url').value = draft.url || '';
  syncIconModeUI();
  renderDraftIcon();
  dlg.showModal();
  $('#f-url').focus();
}

// 主动探测网站图标：依次请求候选源，返回第一个能加载的图片地址（探测超时 4s/源）
// Chrome 缓存源排最前（最高 128px 高清）；镜像源 favicon.im 有大图兜底
function probeIconUrl(url) {
  const candidates = [];
  if (hasChrome && chrome.runtime?.getURL) {
    candidates.push(chrome.runtime.getURL(`_favicon/?pageUrl=${encodeURIComponent(url)}&size=128`));
  }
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

// 8 色背景预设色板 + 末位自定义色点：点选预设即应用到预览，再点同一颜色取消（恢复按名称自动配色）；
// 自定义色点唤起系统取色器（input[type=color]），拖动取色实时预览，再次点自定义色点也可取消
function paintIconColors() {
  const box = $('#icon-colors');
  if (!box) return;
  box.textContent = '';
  ICON_COLORS.forEach((c) => {
    const dot = el('button', 'dlg-color-dot' + (draft.iconColor === c ? ' sel' : ''));
    dot.type = 'button';
    dot.style.background = c;
    dot.title = '图标背景颜色';
    dot.setAttribute('aria-label', `背景色 ${c}`);
    dot.addEventListener('click', () => {
      draft.iconColor = draft.iconColor === c ? null : c;
      renderDraftIcon();
    });
    box.appendChild(dot);
  });
  // 自定义色点：draft.iconColor 不在 8 预设内即视为自定义色，实色显示 + 选中描边
  const custom = draft.iconColor && !ICON_COLORS.includes(draft.iconColor) ? draft.iconColor : null;
  const cdot = el('button', 'dlg-color-dot custom' + (custom ? ' sel has-color' : ''));
  cdot.type = 'button';
  if (custom) cdot.style.setProperty('--custom-color', custom);
  cdot.title = '自定义颜色';
  cdot.setAttribute('aria-label', '自定义颜色');
  cdot.addEventListener('click', () => {
    if (custom) { draft.iconColor = null; renderDraftIcon(); return; } // 再点取消
    const picker = $('#icon-color-custom');
    if (!picker) return;
    picker.value = custom || draft.iconColor || '#007aff'; // 取色器起点=当前色
    picker.click(); // 唤起系统取色器
  });
  box.appendChild(cdot);
}

// 系统取色器：拖动实时预览（input 事件），确认即应用；关闭不选不改动
$('#icon-color-custom')?.addEventListener('input', () => {
  draft.iconColor = $('#icon-color-custom').value;
  renderDraftIcon();
});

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

$('#f-name').addEventListener('input', () => {
  draft.name = $('#f-name').value;
  if (!draft.icon) renderDraftIcon(); // 名称变化时同步首字母和颜色
});

// 图标文字变化：实时刷新预览（有字=文字图标；清空=首字母兜底，仍是文字形态）
$('#f-icon-text').addEventListener('input', () => {
  draft.iconText = $('#f-icon-text').value.trim();
  renderDraftIcon();
});

// 图标展示模式切换：image=网站/上传图标；text=文字图标（显示文字输入框，预览为文字+背景色）
$('#icon-mode-seg').addEventListener('click', (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  draft.iconMode = btn.dataset.v;
  syncIconModeUI();
  renderDraftIcon();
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
dlg.addEventListener('close', () => { draft = null; editScope = 'app'; editTopKey = null; editPageIdx = null; editBmId = null; editRepoUrl = null; q.focus(); });

$('#dlg-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('#f-name').value.trim();
  let url = $('#f-url').value.trim();
  if (!name || !url) return;
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
  const entry = { id: newId(), name, url }; // 布局大小在右键菜单里调，弹窗不管
  if (draft.icon) entry.icon = draft.icon; // 上传的自定义图标（dataURL，历史数据兼容）
  else entry.iconUrl = draft.iconUrl || autoIconUrl(url); // 优先探测到的图标地址
  if (draft.iconColor) entry.iconColor = draft.iconColor; // 图标背景色（8 色预设）
  // 图标展示模式：text=文字图标；image 或 text-但文字为空=显示网站图标（iconText 不写入）
  // 旧 iconText 的清除在各编辑分支合并旧值后统一处理（见下方 delete）
  const iconText = ($('#f-icon-text').value || '').trim();
  if (draft.iconMode === 'text' && iconText) entry.iconText = iconText;

  // 编辑已有条目时保留原 id：Dock/常用/页面按 id 关联条目，
  // 换新 id 会让 Dock 里存着的旧 id 落空，条目「编辑完就从 Dock 消失」。
  if (editIdx != null) {
    const list = editScope === 'page' ? ((state.pages[editPageIdx] || {}).shortcuts || []) : state.shortcuts;
    const old = list[editIdx];
    if (old?.id) entry.id = old.id;
  }

  if (editScope === 'top') {
    // 常用项：写入 topPins 覆盖层（chrome.topSites 只读，无法直接改）
    const pin = { title: entry.name, url: entry.url };
    if (entry.icon) pin.icon = entry.icon;
    else pin.iconUrl = entry.iconUrl;
    if (entry.iconColor) pin.iconColor = entry.iconColor;
    if (entry.iconText) pin.iconText = entry.iconText; // 文字图标；切回 image 时自然不携带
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

  if (editScope === 'page') {
    // 空白页标签：写入对应页的 shortcuts 数组
    const page = state.pages[editPageIdx];
    if (!page) { dlg.close(); return; }
    if (!Array.isArray(page.shortcuts)) page.shortcuts = [];
    if (editIdx == null) page.shortcuts.push(entry);
    else {
      page.shortcuts[editIdx] = { ...page.shortcuts[editIdx], ...entry };
      // 切回图标模式或文字为空：显式删除旧 iconText（展开合并不会覆盖掉缺失的 key）
      if (draft.iconMode !== 'text' || !iconText) delete page.shortcuts[editIdx].iconText;
    }
    await save();
    renderBlankGrid(editPageIdx);
    dlg.close();
    if (state.currentUser?.username) syncUserFile();
    return;
  }

  if (editScope === 'bm') {
    // Chrome 书签编辑：调 chrome.bookmarks.update 同步浏览器
    try {
      await chrome.bookmarks.update(editBmId, { title: entry.name, url: entry.url });
      // 本地树同步改写（保持抽屉即时反映）
      const node = BM.flat.find((n) => n.id === editBmId);
      if (node) { node.title = entry.name; node.url = entry.url; }
      // 仓库里同址书签的名称同步更新（按 url 定位）
      (state.bookmarks || []).forEach((b) => {
        if (b.url === draft.url || b.url === entry.url) {
          b.name = entry.name; b.url = entry.url;
          if (entry.iconText) b.iconText = entry.iconText; else delete b.iconText;
        }
      });      await save();
      refreshBm();
      if (state.currentUser?.username) syncUserFile();
      toast('已保存（浏览器已同步）');
    } catch (err) {
      toast('保存失败：' + (err && err.message || err));
    }
    dlg.close();
    return;
  }

  if (editScope === 'repo') {
    // 仓库书签编辑：仅本地/云端库
    const b = (state.bookmarks || []).find((x) => x.url === editRepoUrl);
    if (b) {
      b.name = entry.name;
      b.url = entry.url;
      if (entry.icon) b.icon = entry.icon;
      else b.iconUrl = entry.iconUrl || autoIconUrl(entry.url);
      if (entry.iconColor) b.iconColor = entry.iconColor;
      if (entry.iconText) b.iconText = entry.iconText; else delete b.iconText;
      await save();
      refreshBm();
      if (state.currentUser?.username) syncUserFile();
      toast('仓库书签已更新');
    }
    dlg.close();
    return;
  }

  if (editIdx == null) state.shortcuts.push(entry);
  else {
    state.shortcuts[editIdx] = { ...state.shortcuts[editIdx], ...entry };
    // 切回图标模式或文字为空：显式删除旧 iconText（展开合并不会覆盖掉缺失的 key）
    if (draft.iconMode !== 'text' || !iconText) delete state.shortcuts[editIdx].iconText;
  }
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
  // 空白页标签：在 .blank-grid 内的 tile（首页 .grid 的 tile 不含 blank-grid）
  if (t.classList.contains('tile') && !t.classList.contains('add') && t.dataset.i != null
    && t.closest('.blank-grid') && !t.classList.contains('group')) {
    const box = t.closest('.blank-grid');
    const pageIdx = Number(box.closest('.page-view')?.dataset.page);
    if (Number.isInteger(pageIdx)) return { zone: 'page', i: Number(t.dataset.i), pageIdx };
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
  const pin = { title, url: shortcut.url };
  if (shortcut.iconColor) pin.iconColor = shortcut.iconColor;
  if (shortcut.iconText) pin.iconText = shortcut.iconText;
  state.topPins.unshift(pin);
}

// 从常用项创建/复用一个应用条目（拖去应用或 Dock 时的落点数据）
function shortcutFromTop(src) {
  let entry = state.shortcuts.find((s) => normUrl(s.url) === normUrl(src.url));
  if (!entry) {
    entry = { id: newId(), name: (src.title || domOf(src.url) || '网站').slice(0, 16), url: src.url, size: '1x1' };
    if (src.iconColor) entry.iconColor = src.iconColor;
    if (src.iconText) entry.iconText = src.iconText;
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

// Dock：接收 app/page 拖入、dock 排序、top 拖入
dock.addEventListener('dragover', (e) => {
  if (!drag) return;
  if ((drag.zone === 'app' || drag.zone === 'page') && state.dock.length >= DOCK_MAX) return; // 已满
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
  } else if (d.zone === 'page') {
    // 空白页标签拖入 Dock：搬进全局 shortcuts（同址复用已有条目），从源页移除，再入 dock
    const page = state.pages[d.pageIdx];
    const src = page?.shortcuts?.[d.i];
    if (!src || src.isGroup) return; // 组条目不进 Dock
    const key = normUrl(src.url);
    // 容量前置检查：Dock 满则直接拒绝（源页保持原状，不产生半截状态）
    const reusedEntry = state.shortcuts.find((s) => normUrl(s.url) === key);
    const alreadyInDock = reusedEntry && state.dock.includes(reusedEntry.id);
    if (!alreadyInDock && state.dock.length >= DOCK_MAX) {
      toast(`Dock 最多放 ${DOCK_MAX} 个应用`);
      return;
    }
    let entry = reusedEntry;
    const isNewEntry = !entry; // 源页标签在全局 shortcuts 无同址条目时才新建
    if (!entry) {
      entry = { id: newId(), name: src.name || domOf(src.url) || '网站', url: src.url, size: '1x1' };
      if (src.icon) entry.icon = src.icon;
      if (src.iconUrl) entry.iconUrl = src.iconUrl;
      if (src.iconColor) entry.iconColor = src.iconColor;
      state.shortcuts.push(entry);
    }
    // 从源页移除（若是组内成员被拖出，先移出组再删源条目）
    if (src.folded) unfoldOne(page, src);
    page.shortcuts.splice(d.i, 1);
    if (state.dock.includes(entry.id)) {
      toast('Dock 已有该应用');
    } else {
      state.dock.splice(Math.min(p, state.dock.length), 0, entry.id);
    }
    await save();
    renderBlankGrid(d.pageIdx); // 源页重渲染（空了显示「添加」块）
    renderGrid();
    renderDock();
    toast(`已将「${entry.name}」加入 Dock`);
    return;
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
  // 从索引 1 开始：跳过「默认」项，色板只展示渐变壁纸预设
  PRESETS.forEach((p, i) => {
    if (i === 0) return;
    const selected = state.wallpaper.type === 'preset' && state.wallpaper.value === i;
    const s = el('div', 'swatch' + (selected ? ' sel' : ''));
    s.style.background = p.css;
    s.title = p.name;
    s.addEventListener('click', () => {
      state.wallpaper = { ...state.wallpaper, type: 'preset', value: i };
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
     wallpaperApis: [ { name, url } ... ],   // 壁纸接口候选列表（每次切换随机选一个）
     weatherApis:  [ { name, url } ... ],    // 天气接口候选列表
     weatherActive: 0                        // 当前使用的天气接口下标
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
    weatherApis,
    weatherActive: Math.min(Math.max(0, cfg?.weatherActive | 0), weatherApis.length - 1),
  };
}

let apiConfig = normApiConfig(null); // 运行时配置（init 时从云端/存储恢复）

// 用壁纸接口列表随机选一个拉图（不再固定走 wallpaperActive，多接口分散请求）
function pickWallpaperApi() {
  const list = apiConfig.wallpaperApis?.length ? apiConfig.wallpaperApis : BUILTIN_WALLPAPER_APIS;
  return list[Math.floor(Math.random() * list.length)] || BUILTIN_WALLPAPER_APIS[0];
}

// 用选中的壁纸接口拉一张随机壁纸
async function loadRandomWallpaper() {
  if (randomLoading) return false;
  randomLoading = true;
  const btn = $('#btn-random');
  btn.disabled = true;
  btn.setAttribute('aria-busy', 'true');
  btn.title = '壁纸切换中…';
  try {
    const api = pickWallpaperApi();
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
    btn.removeAttribute('aria-busy');
    btn.title = '壁纸切换';
  }
}

$('#btn-random').addEventListener('click', loadRandomWallpaper);

/* ---------- 云同步（CNB MTabsData 仓库） ---------- */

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
    const author = 'MTabs Sync <mtabs@sync>';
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
      `${parentSha || '0'.repeat(40)} ${commitSha} refs/heads/${branch}\u0000report-status agent=mtabs-sync`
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

  /* ---------- 版本更新检查（qtab.json 的 app 字段管理最新版本） ----------
     云端 qtab.json 约定：{ "app": { "version": "1.2.0", "download": "https://..." } }
     当前版本取自 manifest.json；当前 < 云端即显示绿色呼吸按钮，点击跳下载地址。 */
  semverGt(a, b) {
    const pa = String(a || '').split('.').map((n) => parseInt(n, 10) || 0);
    const pb = String(b || '').split('.').map((n) => parseInt(n, 10) || 0);
    for (let i = 0; i < 3; i++) {
      if ((pa[i] || 0) > (pb[i] || 0)) return true;
      if ((pa[i] || 0) < (pb[i] || 0)) return false;
    }
    return false; // 相等
  },

  async checkUpdate() {
    try {
      const remote = await CLOUD.pull();
      const app = remote?.app;
      if (!app?.version) return; // 云端未配置版本信息：不提示
      const cur = chrome?.runtime?.getManifest?.().version
        || '1.1.0'; // 预览环境兜底（与 manifest 当前版本一致）
      if (!CLOUD.semverGt(app.version, cur)) return; // 无新版本
      // 顶部绿色呼吸按钮：有新版本：版本号
      const btn = $('#update-btn');
      if (!btn) return;
      btn.textContent = `有新版本：${app.version}`;
      btn.title = app.download ? '点击前往下载' : '';
      btn.classList.remove('hidden');
      btn.addEventListener('click', () => {
        if (app.download) openNewTab(app.download);
        else toast('云端未配置下载地址');
      }, { once: true });
    } catch { /* 云端不可达：静默跳过 */ }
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
        ...(s.iconText ? { iconText: s.iconText } : {}),
      })),
      shortcuts: (state.shortcuts || []).map((s) => ({
        title: s.name || s.title || '',
        url: s.url,
        iconUrl: s.iconUrl || s.icon || autoIconUrl(s.url),
        ...(s.iconText ? { iconText: s.iconText } : {}),
      })),
      dock: (state.dock || []).map((id) => {
        const s = (state.shortcuts || []).find((x) => x.id === id);
        return s ? {
          title: s.name || s.title || '',
          url: s.url,
          iconUrl: s.iconUrl || s.icon || autoIconUrl(s.url),
          ...(s.iconText ? { iconText: s.iconText } : {}),
        } : null;
      }).filter(Boolean),
      engine: state.engine || 'baidu',
      // 上班/下班时间（上班模块展示与倒计时）
      workHours: {
        start: workHM('start', '09:00'),
        end: workHM('end', '18:00'),
      },
      // 仓库书签库（所有书签抽屉管理的数据，登录用户进仓库）
      bookmarks: (state.bookmarks || []).map((b) => ({
        group: b.group || '未分组',
        name: b.name || '',
        url: b.url,
        iconUrl: b.iconUrl || autoIconUrl(b.url),
        ...(b.iconText ? { iconText: b.iconText } : {}),
        addedAt: b.addedAt || '',
      })),
      // 多页：空白页及其自有标签（同样统一 title/url/iconUrl）
      // 分组数据一并上云：isGroup 组条目原样保留，成员 folded gid 原样保留
      //（依赖数组顺序与 gid 稳定性，恢复后即可还原分组关系）
      pages: (state.pages || []).map((p) => p.type === 'blank'
        ? {
            type: 'blank',
            shortcuts: (p.shortcuts || []).map((s) => s.isGroup
              ? { isGroup: true, gid: s.gid, name: s.name || '', ...(s.layout ? { layout: s.layout } : {}) }
              : {
                  title: s.name || s.title || '',
                  url: s.url,
                  iconUrl: s.iconUrl || s.icon || autoIconUrl(s.url),
                  ...(s.folded ? { folded: s.folded } : {}),
                  ...(s.size && s.size !== '1x1' ? { size: normPageTileSize(s.size) } : {}),
                  ...(s.iconText ? { iconText: s.iconText } : {}),
                }),
          }
        : { type: p.type }),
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
        ...(s.iconText ? { iconText: s.iconText } : {}),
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
    // 上班/下班时间恢复（非法值走兜底）
    if (snap.workHours && typeof snap.workHours === 'object') {
      if (/^([01]\d|2[0-3]):[0-5]\d$/.test(snap.workHours.start || '')) state.workHours.start = snap.workHours.start;
      if (/^([01]\d|2[0-3]):[0-5]\d$/.test(snap.workHours.end || '')) state.workHours.end = snap.workHours.end;
    }
    // 仓库书签库恢复（登录/换设备）
    if (Array.isArray(snap.bookmarks)) {
      const existing = new Set((state.bookmarks || []).map((b) => b.url));
      snap.bookmarks.forEach((b) => {
        if (!b || !b.url || existing.has(b.url)) return;
        state.bookmarks.push({
          id: newId(),
          group: b.group || '未分组',
          name: b.name || '',
          url: b.url,
          iconUrl: b.iconUrl || autoIconUrl(b.url),
          ...(b.iconText ? { iconText: b.iconText } : {}),
          addedAt: b.addedAt || '',
        });
      });
    }
    if (snap.wallpaper && typeof snap.wallpaper === 'string') {
      state.wallpaper = { type: 'random', value: 0, cache: { url: snap.wallpaper } };
    }
    // 多页：恢复空白页序列及其自有标签（含分组：组条目与成员 folded 标记原样还原）
    if (Array.isArray(snap.pages) && snap.pages.length) {
      state.pages = normPages(snap.pages.map((p) => (
        p.type === 'blank'
          ? {
              type: 'blank',
              shortcuts: (p.shortcuts || []).map((s) => s.isGroup
                ? { isGroup: true, gid: s.gid, name: s.name || '', ...(s.layout ? { layout: s.layout } : {}) }
                : {
                    id: newId(),
                    name: s.title || s.name || '',
                    url: s.url,
                    iconUrl: s.iconUrl || autoIconUrl(s.url),
                    ...(s.folded ? { folded: s.folded } : {}),
                    ...(s.size && s.size !== '1x1' ? { size: normPageTileSize(s.size) } : {}),
                    ...(s.iconText ? { iconText: s.iconText } : {}),
                  }),
            }
          : { type: 'home' }
      )));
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

      // userList 条目带 config 字段，指向用户配置文件；
      // id = 16 位唯一标识（与访问统计同源），注册后以它作为该用户的 id
      users.push({
        id: STATS.uid(),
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
      renderPages();          // 多页结构可能来自云端，重建页面 DOM
      goToPage(0, false);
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

/* ---------- 所有书签：右侧滑出抽屉（仓库管理 + Chrome 导入） ----------
   state.bookmarks：仓库管理的书签库 [{id, group, name, url, iconUrl}]
   group 为 Chrome 文件夹路径（'书签栏 / 工具站'，根级书签 group 为 '书签栏' 等）。
   登录用户的 bookmarks 随用户配置快照进仓库；未登录仅存本地。
   抽屉左侧列出 Chrome 标签组树 + 已导入的仓库分组，右侧显示所选组的标签。 */

const BM = {
  flat: [],          // Chrome 书签扁平树 [{id,title,url,depth,isFolder,folderId,parentId}]
  openFolders: new Set(), // 左侧树展开的文件夹 id
  selFolder: null,   // 左侧当前选中分组（chrome folder id 或 'repo:*'）
};

// 读取 Chrome 全量书签树并扁平化（保留 parentId 供重建父子），过滤不可打开的节点
function flattenBookmarks(nodes, depth, out) {
  for (const n of nodes) {
    if (n.url) {
      // 只收 http(s)，chrome:// javascript: 等无法作为标签打开
      if (/^https?:\/\//i.test(n.url)) {
        out.push({
          id: n.id, parentId: n.parentId, title: n.title || domOf(n.url) || n.url,
          url: n.url, depth, isFolder: false,
        });
      }
    } else if (Array.isArray(n.children)) {
      const folderTitle = n.title || (depth === 0 ? '书签' : '');
      out.push({
        id: n.id,
        // 根容器（depth 0）不记 parentId：部分数据源根节点 parentId 指向自身，
        // 会让孩子映射出现自引用，渲染时无限递归崩页
        parentId: depth === 0 ? null : n.parentId,
        title: folderTitle || '文件夹',
        depth, isFolder: true, folderId: n.id, isRoot: depth === 0,
      });
      flattenBookmarks(n.children, depth + 1, out);
    }
  }
  return out;
}

// Chrome 文件夹路径（'书签栏 / 工具站'）：沿 parentId 向上拼接（根层不参与）
function bmFolderPath(flat, folderNode) {
  const byId = new Map(flat.map((n) => [n.id, n]));
  const parts = [];
  let cur = folderNode;
  while (cur && cur.isFolder && cur.title) {
    parts.unshift(cur.title);
    cur = byId.get(cur.parentId);
    // 根层（书签/书签栏/其他书签的父）无标题，循环自然终止
  }
  return parts.join(' / ');
}

// ---------- 抽屉开关 ----------

async function openBmDrawer() {
  // 优先读 Chrome 书签（读不到也能看仓库里已导入的书签）
  if (typeof chrome !== 'undefined' && chrome.bookmarks && chrome.bookmarks.getTree) {
    try {
      const roots = await chrome.bookmarks.getTree();
      BM.flat = flattenBookmarks(roots, 0, []);
    } catch { BM.flat = []; }
  }
  BM.openFolders = new Set(BM.flat.filter((n) => n.isFolder && n.depth === 0).map((n) => n.id));
  BM.selFolder = BM.flat.find((n) => n.isFolder)?.id || 'repo:全部';
  // 备份按钮：登录用户可点，未登录置灰（HTML 初始 disabled）
  $('#bm-backup').disabled = !state.currentUser?.username;
  renderBmFolders();
  renderBmList();
  $('#bm-mask').classList.remove('hidden');
  $('#bm-drawer').classList.add('open');
}

function closeBmDrawer() {
  $('#bm-drawer').classList.remove('open');
  $('#bm-mask').classList.add('hidden');
}

// ---------- 左侧：标签组树 ----------

function renderBmFolders() {
  const box = $('#bm-folders');
  box.textContent = '';

  // 仓库已导入分组（置顶）：'repo:全部' + 各 group
  const repoGroups = [...new Set((state.bookmarks || []).map((b) => b.group || '未分组'))];
  const repoItem = el('div', 'bm-folder-item' + (BM.selFolder === 'repo:全部' ? ' sel' : ''), '📦 仓库书签');
  repoItem.dataset.repo = 'repo:全部';
  repoItem.addEventListener('click', () => { BM.selFolder = 'repo:全部'; refreshBm(); });
  box.appendChild(repoItem);
  repoGroups.forEach((g) => {
    const cnt = (state.bookmarks || []).filter((b) => (b.group || '未分组') === g).length;
    const item = el('div', 'bm-folder-item' + (BM.selFolder === `repo:${g}` ? ' sel' : ''), `${g}`);
    const c = el('span', 'cnt', String(cnt));
    item.dataset.repo = `repo:${g}`;
    item.appendChild(c);
    item.addEventListener('click', () => { BM.selFolder = `repo:${g}`; refreshBm(); });
    box.appendChild(item);
  });

  // 分隔线
  if (repoGroups.length || (state.bookmarks || []).length) {
    const sep = el('div');
    sep.style.cssText = 'height:1px;background:var(--border);margin:8px 4px;';
    box.appendChild(sep);
  }

  // Chrome 标签组树（缩进层级）。根节点的直接子文件夹（书签栏/其他书签）特殊处理：
  // 根节点自身 id 为 '0'（parentId 也是 '0'），其子项 parentId = '0'
  const kidsOf = new Map();
  BM.flat.forEach((n) => {
    const p = n.parentId || 'root';
    if (!kidsOf.has(p)) kidsOf.set(p, []);
    kidsOf.get(p).push(n);
  });
  // 根层节点 = 没有出现在 flat 里的 parentId（真实根 '0' 不进 flat）
  // 跳过 flat 里的伪根（depth 0 的根容器「书签」）：isRoot 标记
  const flatIds = new Set(BM.flat.map((n) => n.id));
  const rootLevel = [];
  kidsOf.forEach((kids, pKey) => {
    if (!flatIds.has(pKey)) rootLevel.push(...kids.filter((n) => n.isFolder && !n.isRoot));
  });
  // 若 flat 里存在 depth0 根容器（mock 数据 parentId 缺失时），其子文件夹提升为根层
  const pseudoRoots = BM.flat.filter((n) => n.isFolder && n.isRoot);
  pseudoRoots.forEach((r) => {
    rootLevel.push(...(kidsOf.get(r.id) || []).filter((n) => n.isFolder));
  });
  const visitedParents = new Set(); // renderLevel 递归访问过的父键（自引用防护）
  const renderLevel = (parentKey, depth, container) => {
    if (visitedParents.has(parentKey)) return; // 自引用防护：父链已在渲染中，防无限递归
    visitedParents.add(parentKey);
    (kidsOf.get(parentKey) || []).forEach((n) => {
      if (!n.isFolder) return;
      const cnt = countBmChildren(n);
      const hasKids = (kidsOf.get(n.id) || []).some((k) => k.isFolder);
      const item = el('div', 'bm-folder-item' + (BM.selFolder === n.id ? ' sel' : ''));
      item.style.paddingLeft = `${10 + depth * 18}px`;
      const caret = el('button', 'bm-caret' + (BM.openFolders.has(n.id) ? ' open' : '') + (hasKids ? '' : ' hidden'), '▶');
      caret.addEventListener('click', (e) => {
        e.stopPropagation();
        if (!hasKids) return;
        if (BM.openFolders.has(n.id)) BM.openFolders.delete(n.id);
        else BM.openFolders.add(n.id);
        renderBmFolders();
      });
      const name = el('span', null, n.title);
      const c = el('span', 'cnt', String(cnt));
      item.append(caret, name, c);
      item.addEventListener('click', () => { BM.selFolder = n.id; refreshBm(); });
      container.appendChild(item);
      if (BM.openFolders.has(n.id)) {
        const kidsBox = el('div', 'bm-folder-kids');
        container.appendChild(kidsBox);
        renderLevel(n.id, depth + 1, kidsBox);
      }
    });
  };
  // 根层：书签栏 / 其他书签 / 移动设备书签
  rootLevel.forEach((n) => {
    const cnt = countBmChildren(n);
    const hasKids = (kidsOf.get(n.id) || []).some((k) => k.isFolder);
    const item = el('div', 'bm-folder-item' + (BM.selFolder === n.id ? ' sel' : ''));
    const caret = el('button', 'bm-caret' + (BM.openFolders.has(n.id) ? ' open' : '') + (hasKids ? '' : ' hidden'), '▶');
    caret.addEventListener('click', (e) => {
      e.stopPropagation();
      if (BM.openFolders.has(n.id)) BM.openFolders.delete(n.id);
      else BM.openFolders.add(n.id);
      renderBmFolders();
    });
    const name = el('span', null, n.title);
    const c = el('span', 'cnt', String(cnt));
    item.append(caret, name, c);
    item.addEventListener('click', () => { BM.selFolder = n.id; refreshBm(); });
    box.appendChild(item);
    if (BM.openFolders.has(n.id)) {
      const kidsBox = el('div', 'bm-folder-kids');
      box.appendChild(kidsBox);
      renderLevel(n.id, 1, kidsBox);
    }
  });
}

// 右侧列表数据源：按当前选中分组过滤
function bmCurrentItems() {
  if (BM.selFolder === 'repo:全部') return state.bookmarks || [];
  if (typeof BM.selFolder === 'string' && BM.selFolder.startsWith('repo:')) {
    const g = BM.selFolder.slice(5);
    return (state.bookmarks || []).filter((b) => (b.group || '未分组') === g);
  }
  // Chrome 文件夹：直属书签 + 子文件夹直属书签（平铺，跳过文件夹节点本身）
  const idx = BM.flat.findIndex((n) => n.id === BM.selFolder);
  if (idx < 0) return [];
  const folder = BM.flat[idx];
  const out = [];
  for (let i = idx + 1; i < BM.flat.length && BM.flat[i].depth > folder.depth; i++) {
    const n = BM.flat[i];
    if (!n.isFolder && n.parentId) {
      // 任何后代书签都列出（含子文件夹里的），归属更直观
      out.push(n);
    }
  }
  return out;
}

// ---------- 右侧：标签列表（无多选框；单击=添加到首页应用；右键=编辑/删除并同步浏览器） ----------

function renderBmList() {
  const box = $('#bm-list');
  box.textContent = '';
  const kw = ($('#bm-search').value || '').trim().toLowerCase();

  let items;
  if (kw) {
    // 搜索：跨全部分组（仓库 + Chrome），命中即列
    const chromeHits = BM.flat.filter((n) => !n.isFolder &&
      (n.title.toLowerCase().includes(kw) || n.url.toLowerCase().includes(kw)));
    const repoHits = (state.bookmarks || []).filter((b) =>
      (b.name || '').toLowerCase().includes(kw) || (b.url || '').toLowerCase().includes(kw));
    items = [...repoHits.map((b) => ({ repo: true, ...b })), ...chromeHits];
  } else {
    items = bmCurrentItems();
  }

  if (!items.length) {
    box.appendChild(el('div', 'bm-empty', kw ? '没有匹配的书签' : '此分组暂无标签'));
    updateBmCount();
    return;
  }

  items.forEach((n) => {
    const isRepo = !!n.repo;
    const url = n.url;
    const row = el('div', 'bm-item');
    row.dataset.url = url;
    row.dataset.bmId = isRepo ? '' : n.id;
    row.dataset.repo = isRepo ? '1' : '';
    const ic = new Image(22, 22);
    ic.className = 'bm-item-ic';
    ic.loading = 'lazy';
    ic.src = isRepo ? (n.iconUrl || autoIconUrl(url)) : autoIconUrl(url);
    ic.onerror = () => ic.remove();
    // 上下两行：上名称、下链接
    const text = el('div', 'bm-item-text');
    const name = el('span', 'bm-item-name', n.title || n.name || domOf(url));
    name.title = `${n.title || n.name || ''}${isRepo ? '（已在仓库）' : ''}`;
    const urlEl = el('span', 'bm-item-url', url.replace(/^https?:\/\//, ''));
    urlEl.title = url;
    text.append(name, urlEl);
    row.append(ic, text);
    // 单击 = 打开该标签对应的浏览器书签网址
    row.addEventListener('click', () => openUrl(url));
    // 右键 = 编辑/删除（编辑/删除直接同步浏览器书签；仓库书签仅删本地库）
    row.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openBmContextMenu(e, n, isRepo);
    });
    box.appendChild(row);
  });
  updateBmCount();
}

// 抽屉内右键菜单：编辑 / 删除（浏览器书签同步）
function openBmContextMenu(e, item, isRepo) {
  closeContextMenu();
  const title = item.title || item.name || '';
  const url = item.url;

  // 编辑：复用主编辑弹窗（bm 作用域，保存时调 chrome.bookmarks.update）
  const editItem = el('div', 'ctx-item', '编辑');
  editItem.addEventListener('click', () => {
    closeContextMenu();
    if (isRepo) openRepoDialog(item);
    else openBmEditDialog(item);
  });
  ctx.appendChild(editItem);

  // 打开网址
  const openItem = el('div', 'ctx-item', '打开网址');
  openItem.addEventListener('click', () => { closeContextMenu(); openUrl(url); });
  ctx.appendChild(openItem);

  // 添加到 MTabs 桌面：默认第 2 页（不存在则先创建空白页）
  const addAppItem = el('div', 'ctx-item', '添加到 MTabs 桌面');
  addAppItem.addEventListener('click', async () => {
    closeContextMenu();
    // 目标页：第 2 页（数组下标 1）；没有就先创建
    let pageIdx = 1;
    if (!state.pages[pageIdx]) {
      state.pages.push({ type: 'blank', shortcuts: [] });
      renderPages();
      renderPager(); // 新建页后刷新左侧指示器（新增圆点）
    }
    const page = state.pages[pageIdx];
    if ((page.shortcuts || []).some((s) => normUrl(s.url) === normUrl(url))) { toast('该页已有此标签'); return; }
    page.shortcuts.push({ id: newId(), name: title.slice(0, 16) || domOf(url), url, iconUrl: autoIconUrl(url) });
    await save();
    renderBlankGrid(pageIdx);
    toast(`已添加到第 ${pageIdx + 1} 页`);
  });
  ctx.appendChild(addAppItem);

  // 删除（二次确认；Chrome 书签删除调 chrome.bookmarks.remove 同步浏览器）
  const delItem = el('div', 'ctx-item danger', isRepo ? '删除（仓库）' : '删除（含浏览器书签）');
  delItem.addEventListener('click', async () => {
    closeContextMenu();
    const tip = isRepo
      ? `删除仓库书签「${title}」？`
      : `删除书签「${title}」？浏览器中的书签也会一并删除。`;
    if (!confirm(tip)) return;
    try {
      if (isRepo) {
        state.bookmarks = (state.bookmarks || []).filter((b) => b.url !== url);
        await save();
        refreshBm();
        if (state.currentUser?.username) syncUserFile();
        toast('已删除仓库书签');
      } else {
        await chrome.bookmarks.remove(item.id);
        // 本地树同步移除并刷新
        BM.flat = BM.flat.filter((n) => n.id !== item.id);
        // 仓库里如有同址书签也一并清掉（保持两视图一致）
        state.bookmarks = (state.bookmarks || []).filter((b) => b.url !== url);
        await save();
        refreshBm();
        if (state.currentUser?.username) syncUserFile();
        toast('已删除（浏览器已同步）');
      }
    } catch (err) {
      toast('删除失败：' + (err && err.message || err));
    }
  });
  ctx.appendChild(delItem);

  // 定位在鼠标处，越界回收
  ctx.classList.remove('hidden');
  const rect = ctx.getBoundingClientRect();
  ctx.style.left = Math.max(8, Math.min(e.clientX, window.innerWidth - rect.width - 8)) + 'px';
  ctx.style.top = Math.max(8, Math.min(e.clientY, window.innerHeight - rect.height - 8)) + 'px';
}

function refreshBm() {
  renderBmFolders();
  renderBmList();
}

// 统计文件夹直下书签数（Chrome 树标题旁提示用）
function countBmChildren(folderNode) {
  const idx = BM.flat.indexOf(folderNode);
  let cnt = 0;
  for (let i = idx + 1; i < BM.flat.length && BM.flat[i].depth > folderNode.depth; i++) {
    if (!BM.flat[i].isFolder) cnt++;
  }
  return cnt;
}

function updateBmCount() {
  const total = BM.flat.filter((n) => !n.isFolder).length + (state.bookmarks || []).length;
  $('#bm-count').textContent = `共 ${total} 个标签`;
}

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
  fbError.textContent = '';
  fbEditor.innerHTML = '';
  fbDlg.showModal();
  fbEditor.focus();
}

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

/* ---------- 用户访问统计 ----------
   唯一标识：16 位随机码存 localStorage（长期，跨用户共享设备标识）；
   24 小时为一个上报周期：周期内每次打开新标签页只在本地累计访问次数，
   距上次上报 ≥24h 才 pull→合并→push stats.json（git push 重，必须节流）；
   云端按 uid 合并：firstSeen 保留首次、visits 累加、lastSeen 取最新；
   注册时把 uid 写入 userList 条目的 id 字段（唯一标识作为用户 id）。 */
const STATS = {
  file: 'stats.json',
  KEY_UID: 'mtabs-uid',           // 16 位唯一标识（长期）
  KEY_WIN: 'mtabs-stats-window',  // 上次成功上报的时间戳
  KEY_PEND: 'mtabs-stats-pending', // 周期内累计、尚未上报的访问次数

  // 16 位随机码（A-Za-z0-9）：crypto.getRandomValues 优先，localStorage 持久化
  uid() {
    let u = null;
    try { u = localStorage.getItem(this.KEY_UID); } catch { /* 沙箱受限 */ }
    if (u && u.length === 16) return u;
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const buf = new Uint32Array(16);
    if (window.crypto?.getRandomValues) crypto.getRandomValues(buf);
    else for (let i = 0; i < 16; i++) buf[i] = Math.floor(Math.random() * 4294967296);
    u = [...buf].map((n) => chars[n % chars.length]).join('');
    try { localStorage.setItem(this.KEY_UID, u); } catch { /* 会话内沿用 */ }
    return u;
  },

  // 环境：系统 / 浏览器 / 屏宽（Edge UA 含 Chrome，先判 Edge）
  env() {
    const ua = navigator.userAgent;
    const os = /Windows/i.test(ua) ? 'Windows'
      : /Android/i.test(ua) ? 'Android'
      : /iPhone|iPad|iPod/i.test(ua) ? 'iOS'
      : /Mac OS X/i.test(ua) ? 'macOS'
      : /Linux/i.test(ua) ? 'Linux' : '其他';
    const browser = /Edg\//i.test(ua) ? 'Edge'
      : /OPR\//i.test(ua) ? 'Opera'
      : /Firefox\//i.test(ua) ? 'Firefox'
      : /Chrome\//i.test(ua) ? 'Chrome'
      : /Safari\//i.test(ua) ? 'Safari' : '其他';
    return { os, browser, screen: String(screen.width) };
  },

  async pull() {
    const res = await fetch(CLOUD.api(`raw/main/${this.file}`), { headers: CLOUD.headers() });
    if (res.status === 404) return {};
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = await res.json();
    return j && typeof j === 'object' && !Array.isArray(j) ? j : {};
  },

  // 每次打开新标签页调用（init 内不 await，后台静默，失败不影响使用）
  async beat() {
    try {
      const now = Date.now();
      const last = Number(localStorage.getItem(this.KEY_WIN) || 0);
      const pending = Number(localStorage.getItem(this.KEY_PEND) || 0) + 1;
      localStorage.setItem(this.KEY_PEND, String(pending)); // 先持久化计数再判断，失败不丢
      if (last && now - last < 24 * 3600 * 1000) return; // 24h 周期内：只累计不上报

      const list = await this.pull();
      const id = this.uid();
      const prev = list[id] || {};
      list[id] = {
        id,
        os: this.env().os,
        browser: this.env().browser,
        screen: this.env().screen,
        username: state.currentUser?.username || prev.username || '', // 注册用户关联
        visits: (prev.visits || 0) + pending, // 累计：云端已有 + 本周期未上报
        firstSeen: prev.firstSeen || new Date().toISOString(),
        lastSeen: new Date().toISOString(),
      };
      await GIT.pushFile({
        repoUrl: CLOUD.repoUrl,
        token: CLOUD.token,
        branch: 'main',
        filePath: this.file,
        content: JSON.stringify(list, null, 2),
        message: `stats beat ${id} ${new Date().toISOString()}`,
      });
      // push 成功才推进周期窗口并清计数（失败下个周期重试，不丢访问量）
      localStorage.setItem(this.KEY_WIN, String(now));
      localStorage.removeItem(this.KEY_PEND);
    } catch { /* 统计静默失败：不影响任何功能 */ }
  },
};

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

/* ---------- 所有书签：事件绑定 ---------- */

$('#bm-search').addEventListener('input', () => renderBmList());
$('#bm-close').addEventListener('click', closeBmDrawer);
$('#bm-mask').addEventListener('click', closeBmDrawer);
// Esc 关闭
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#bm-drawer').classList.contains('open')) closeBmDrawer();
});

// 编辑 Chrome 书签：复用主编辑弹窗（bm 作用域，保存时调 chrome.bookmarks.update 同步浏览器）
let editBmId = null; // 正在编辑的 Chrome 书签节点 id

function openBmEditDialog(item) {
  editIdx = null;
  editScope = 'bm';
  editBmId = item.id;
  draft = { name: item.title || '', url: item.url, iconUrl: autoIconUrl(item.url) };
  draft.iconMode = draft.iconMode || (draft.iconText ? 'text' : 'image');
  $('#dlg-title').textContent = '编辑书签';
  $('#f-name').value = draft.name;
  $('#f-icon-text').value = draft.iconText || '';
  $('#f-url').value = draft.url;
  syncIconModeUI();
  renderDraftIcon();
  dlg.showModal();
  $('#f-url').focus();
}

// 编辑仓库书签（仅本地/云端库，不动浏览器）
let editRepoUrl = null;
function openRepoDialog(item) {
  editIdx = null;
  editScope = 'repo';
  editRepoUrl = item.url;
  draft = { name: item.name || '', url: item.url, iconUrl: item.iconUrl || autoIconUrl(item.url) };
  draft.iconMode = draft.iconMode || (draft.iconText ? 'text' : 'image');
  $('#dlg-title').textContent = '编辑仓库书签';
  $('#f-name').value = draft.name;
  $('#f-icon-text').value = draft.iconText || '';
  $('#f-url').value = draft.url;
  syncIconModeUI();
  renderDraftIcon();
  dlg.showModal();
  $('#f-url').focus();
}

// 设置卡入口：所有书签（从右侧滑出）
$('#bm-entry').addEventListener('click', () => openBmDrawer());

/* ---------- 书签备份：推 tabs/<用户名>_<时间戳>.json + userList 条目加 tabs 字段 ---------- */

// 把当前书签快照备份到仓库 tabs/ 目录（仓库书签库 + Chrome 全量书签），
// 并在 userList.json 对应用户条目的 tabs 字段（数组）里登记本次备份路径。
async function backupBookmarks() {
  const user = state.currentUser?.username;
  if (!user) { toast('请先登录后再备份书签'); return; } // 置灰兜底（键盘 focus 强点等极端路径）
  if (!CLOUD.token) { toast('云同步令牌未配置'); return; }

  const btn = $('#bm-backup');
  btn.disabled = true;
  btn.textContent = '备份中…';
  try {
    // Chrome 树：抽屉打开过直接复用；否则现场拉一次
    let flat = BM.flat;
    if (!flat.length && typeof chrome !== 'undefined' && chrome.bookmarks?.getTree) {
      try { flat = flattenBookmarks(await chrome.bookmarks.getTree(), 0, []); } catch { flat = []; }
    }
    const byId = new Map(flat.map((n) => [n.id, n]));
    const ms = Date.now();
    const safeName = user.replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]/g, '_');
    const path = `tabs/${safeName}_${ms}.json`;
    const repoBookmarks = (state.bookmarks || []).map((b) => ({
      title: b.name || '',
      url: b.url,
      group: b.group || '未分组',
      iconUrl: b.iconUrl || autoIconUrl(b.url),
      addedAt: b.addedAt || '',
    }));
    const chromeBookmarks = flat.filter((n) => !n.isFolder).map((n) => ({
      title: n.title || '',
      url: n.url,
      group: byId.get(n.parentId) ? bmFolderPath(flat, byId.get(n.parentId)) : '',
    }));
    const snapshot = {
      username: user,
      backupAt: new Date(ms).toISOString(),
      count: repoBookmarks.length + chromeBookmarks.length,
      repoBookmarks,
      chromeBookmarks,
    };
    await GIT.pushFile({
      repoUrl: CLOUD.repoUrl,
      token: CLOUD.token,
      branch: 'main',
      filePath: path,
      content: JSON.stringify(snapshot, null, 2),
      message: `bookmarks backup ${user} ${snapshot.backupAt}`,
    });

    // userList 对应条目加 tabs 字段（数组累计每次备份；条目不存在则补建）
    const list = await USERS.pull();
    const entry = list.users.find((u) => u.username === user);
    if (entry) {
      if (!Array.isArray(entry.tabs)) entry.tabs = [];
      entry.tabs.push(`/${path}`);
    } else {
      list.users.push({ username: user, registeredAt: new Date().toISOString(), tabs: [`/${path}`] });
    }
    await USERS.push(list);

    toast(`已备份 ${snapshot.count} 个书签（${path}）`);
  } catch (e) {
    toast(`备份失败：${e?.message || e}`);
  } finally {
    btn.disabled = false;
    btn.textContent = '备份书签';
  }
}

$('#bm-backup').addEventListener('click', backupBookmarks);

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

  buildFlipClock($('#time')); // 翻页时钟：构建 6 张翻卡后再启动 tick
  tick();
  setInterval(tick, 1000);
  STATS.beat(); // 访问统计：24h 周期节流上报，后台静默不阻塞首屏
  CLOUD.checkUpdate(); // 版本检查：云端 qtab.json app.version 高于当前则顶部呼吸提示
  renderCalendar();
  applyDark();
  syncEngine();
  initBlurControls();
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
