// 后台 Service Worker：在扩展图标上显示当前打开的标签页总数。
// MV3 的后台脚本事件驱动、按需唤醒，所以只靠监听事件工作。

const BADGE_COLOR = '#4F46E5';

async function updateBadge() {
  const tabs = await chrome.tabs.query({});
  await chrome.action.setBadgeBackgroundColor({ color: BADGE_COLOR });
  await chrome.action.setBadgeText({ text: tabs.length ? String(tabs.length) : '' });
}

chrome.tabs.onCreated.addListener(updateBadge);
chrome.tabs.onRemoved.addListener(updateBadge);
updateBadge();
