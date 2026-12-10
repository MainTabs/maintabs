# MTabs标签页（起始页 + 标签管理）

一个 Manifest V3 扩展，包含两部分：

1. **iTab 风格的起始页**（接管新标签页）：多引擎搜索 + 联想词、常用网址导航、壁纸、时钟、深色模式
2. **标签页管理弹窗**：点工具栏图标列出/搜索/切换/去重/排序所有标签页

## 功能

起始页（新标签页）：

- **搜索**：百度 / 必应 / 谷歌 / 搜狗 / 360 可切换，带搜索联想词（百度、必应、谷歌）；输入网址（如 `github.com`）直接访问；按 `/` 聚焦搜索框
- **网址导航**：手机桌面式 app 图标（大圆角方块 + 底部名称）。点击打开（Ctrl/⌘+点击或中键在新标签打开）、拖拽排序、"+" 添加
  - **右键图标**：编辑图标、删除
  - **编辑图标弹窗**：自动获取网站 favicon、上传自定义图片、改名称/网址、选布局大小
- **壁纸**：内置渐变色、必应每日一图、上传本地图片
- **时钟**：实时时间 + 日期星期
- **深色模式**：跟随系统 / 强制开 / 强制关 三档切换
- 所有配置存在 `chrome.storage.local`，重开浏览器不丢失

## 安装

1. 打开 `chrome://extensions`（Edge 是 `edge://extensions`）
2. 打开右上角「开发者模式」
3. 点「加载已解压的扩展程序」，选择本 `tab-manager` 目录

### 设为「打开浏览器就显示」

扩展无法替你改浏览器启动设置（Chrome 没提供这个 API），一次性手动设置：

- **新标签页**：装好即生效，Ctrl+T / 点 ➕ 显示的就是起始页
- **浏览器启动时**：Chrome 设置 → 「启动时」→ 选 **「打开新标签页」**，之后每次启动浏览器看到的就是起始页

## 文件结构

```
tab-manager/
├── manifest.json      # MV3 清单：权限、newtab 覆盖、弹窗入口
├── newtab.html/css/js # 起始页（搜索、导航、壁纸、时钟、深色模式）
├── background.js      # Service Worker：标签数徽标
├── popup.html/css/js  # 标签页管理弹窗
├── icons/             # 16 / 48 / 128 图标
└── scripts/
    └── gen_icons.py   # 图标生成脚本
```

## 工作原理

- **接管新标签页**：`manifest.json` 里 `"chrome_url_overrides": {"newtab": "newtab.html"}`，浏览器所有"开新标签"的动作都会打开这个页面
- **数据持久化**：`chrome.storage.local`（声明了 `unlimitedStorage`，壁纸图片可整张存下）；直接双击 `newtab.html` 预览时自动退回 `localStorage`
- **搜索联想词**：`host_permissions` 允许直接 fetch 百度/必应/谷歌的联想接口，无需服务器
- **网站图标**：三级降级——站点自己的 `/favicon.ico` → Chrome 的 `_favicon/` 缓存（需 `favicon` 权限）→ 首字母色块
- **每日壁纸**：必应官方 `HPImageArchive` 接口，按天缓存，不重复请求

## 权限说明

- `tabs`：标签管理弹窗需要（安装时提示"读取浏览记录"是标准警告）
- `favicon`：读取 Chrome 的网站图标缓存
- `unlimitedStorage`：存放自定义壁纸
- `host_permissions`（百度/必应/谷歌域名）：搜索联想词与每日壁纸

## 可以继续加的东西

- 热榜小组件（微博/知乎热搜，需要对应接口权限）
- 待办清单、纪念日小组件（iTab 同款）
- 书签文件夹分类导航（`chrome.bookmarks` API）
- 壁纸商城（更多图片来源）
- 上架 Web Store：`zip -r tab-manager.zip .`（排除 `scripts/`），需 $5 开发者注册费
