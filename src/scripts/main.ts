import { ref, computed } from 'vue';
import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { readWorldMetadata, saveLevelNameTxt, saveWorldIcon } from './leveldataAPI';

// パック型定義（アプリ側で扱いやすい形にマッピング）
export interface Pack {
  id: string;
  name: string;
  description?: string;
  type: 'resource' | 'behavior';
  version?: string;
  size?: string;
  // selectedSubpack: if this resource pack has a selected subpack in world_resource_packs.json
  selectedSubpack?: string | null;
  // normalized list of subpacks from manifest (if any)
  manifestSubpacks?: any[] | null;
  enabled: boolean;
  features?: string[];
  raw?: any;
}

export interface World {
  name: string;
  path: string;
}

// ワールド / UI 状態
export const selectedWorld = ref<World | null>(null);
export const worldPath = ref<string | null>(null);
export const worldName = ref('');
export const worldError = ref('');
export const validating = ref(false);
export const loading = ref(false);
export const error = ref('');

export const packs = ref<Pack[]>([]);
export const selectedPack = ref<Pack | null>(null);
export const modalOpen = ref(false);
export const searchQuery = ref('');
export const activeFilter = ref('all');
export const sidebarOpen = ref(false);

const iconDataUrls = ref<Record<string, string>>({});
const iconLoading = ref<Record<string, boolean>>({});
export const uninstallConfirmOpen = ref(false);
export const uninstallTarget = ref<Pack | null>(null);

export const installModalOpen = ref(false);
export const installInProgress = ref(false);
export const installElapsedMs = ref(0);
export const installResult = ref<any>(null);
export const installProgressPercent = ref(0);
let __installTimer: number | null = null;
let __installUnlisten: UnlistenFn | null = null;

export const priorityModalOpen = ref(false);
export const priorityKind = ref<'behavior' | 'resource'>('behavior');
export const priorityList = ref<Pack[]>([]);

export async function openPriority(kind: 'behavior' | 'resource') {
  priorityKind.value = kind;
  priorityList.value = [];
  // close mobile sidebar if open (opened via hamburger)
  try { if (window.innerWidth <= 1024 && sidebarOpen.value) closeSidebar(); } catch (e) { /* ignore */ }
  // gather enabled packs of this kind
  const enabled = packs.value.filter(p => p.type === kind && p.enabled).map(p => ({ ...p }));

  // try to read the world reference ordering from backend
  let order: string[] = [];
  try {
    if (worldPath.value) {
      const res: any = await invoke('read_pack_priority', { worldPath: worldPath.value, kind });
      if (Array.isArray(res)) order = res as string[];
    }
  } catch (e) {
    console.warn('read_pack_priority failed', e);
    order = [];
  }

  // build map of id/uuid -> pack
  const map = new Map<string, Pack>();
  for (const p of enabled) {
    const key = (p.raw?.uuid || p.id || '').toString();
    map.set(key, p);
  }

  const ordered: Pack[] = [];
  for (const id of order) {
    const it = map.get(id);
    if (it) {
      // compute display name (trim, fallback to id/uuid)
      const rawName = (it.name || it.raw?.name || it.raw?.header?.name || it.id || '').toString().trim();
      it.name = rawName && rawName.length > 0 ? rawName : (it.raw?.uuid || it.id);
      ordered.push(it);
      map.delete(id);
    }
  }

  // append any remaining enabled packs not referenced in the file
  for (const [, p] of map.entries()) {
    const rawName = (p.name || p.raw?.name || p.raw?.header?.name || p.id || '').toString().trim();
    p.name = rawName && rawName.length > 0 ? rawName : (p.raw?.uuid || p.id);
    ordered.push(p);
  }

  priorityList.value = ordered;
  priorityModalOpen.value = true;
}

export function closePriorityModal() {
  priorityModalOpen.value = false;
  priorityList.value = [];
}

export async function movePriorityUp(id: string) {
  const idx = priorityList.value.findIndex(p => p.id === id);
  if (idx <= 0) return;
  const list = priorityList.value.slice();
  const [item] = list.splice(idx, 1);
  list.splice(idx - 1, 0, item);
  priorityList.value = list;
  // save
  try {
    const order = priorityList.value.map(p => p.raw?.uuid || p.id);
    await invoke('save_pack_priority', { worldPath: worldPath.value, kind: priorityKind.value, order });
    await loadPacks();
  } catch (e: any) {
    console.error('save priority failed', e);
    error.value = '優先順位の保存に失敗しました: ' + (e?.message || String(e));
  }
}

export async function movePriorityDown(id: string) {
  const idx = priorityList.value.findIndex(p => p.id === id);
  if (idx === -1 || idx >= priorityList.value.length - 1) return;
  const list = priorityList.value.slice();
  const [item] = list.splice(idx, 1);
  list.splice(idx + 1, 0, item);
  priorityList.value = list;
  // save
  try {
    const order = priorityList.value.map(p => p.raw?.uuid || p.id);
    await invoke('save_pack_priority', { worldPath: worldPath.value, kind: priorityKind.value, order });
    await loadPacks();
  } catch (e: any) {
    console.error('save priority failed', e);
    error.value = '優先順位の保存に失敗しました: ' + (e?.message || String(e));
  }
}

export function formatElapsed(ms: number) {
  const s = Math.floor((ms || 0) / 1000);
  const mm = Math.floor(s / 60).toString().padStart(2, '0');
  const ss = (s % 60).toString().padStart(2, '0');
  return `${mm}:${ss}`;
}

function startInstallTimer() {
  installElapsedMs.value = 0;
  const start = Date.now();
  if (__installTimer) clearInterval(__installTimer);
  __installTimer = window.setInterval(() => { installElapsedMs.value = Date.now() - start; }, 200) as unknown as number;
}

function stopInstallTimer() {
  if (__installTimer) { clearInterval(__installTimer); __installTimer = null; }
}


// ヘルパ: Tauri の戻り値を Pack にマッピング
export function mapPack(p: any, kind: string): Pack {
  const version = Array.isArray(p.version) ? p.version.join('.') : (p.version_string || (p.version && String(p.version)));
  // helper: convert bytes to human-readable string
  function bytesToHuman(b: any): string | undefined {
    if (b === null || b === undefined) return undefined;
    const n = typeof b === 'number' ? b : (typeof b === 'string' && /^[0-9]+$/.test(b) ? parseInt(b, 10) : NaN);
    if (!isFinite(n) || isNaN(n)) return undefined;
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let v = n / 1024;
    let idx = 0;
    while (v >= 1024 && idx < units.length - 1) { v = v / 1024; idx++; }
    return `${v.toFixed(v < 10 ? 2 : 1)} ${units[idx]}`;
  }

  const sizeStr = p.size || (p.size_bytes !== undefined ? bytesToHuman(p.size_bytes) : undefined);

  // normalize manifest subpacks: check common locations where backend may have placed manifest
  function extractSubpacks(candidate: any): any[] | null {
    if (!candidate) return null;
    if (Array.isArray(candidate)) return candidate;
    if (candidate.subpacks && Array.isArray(candidate.subpacks)) return candidate.subpacks;
    if (candidate.manifest && candidate.manifest.subpacks && Array.isArray(candidate.manifest.subpacks)) return candidate.manifest.subpacks;
    if (candidate.metadata && candidate.metadata.subpacks && Array.isArray(candidate.metadata.subpacks)) return candidate.metadata.subpacks;
    return null;
  }
  // build a combined raw object that includes manifest plus useful top-level fields (path, icon)
  const rawCandidate = (p && p.raw) ? p.raw : p;
  const rawCombined: any = Object.assign({}, rawCandidate || {});
  if (p.path && !rawCombined.path) rawCombined.path = p.path;
  if (p.icon && !rawCombined.icon) rawCombined.icon = p.icon;
  if (p.pack_icon && !rawCombined.pack_icon) rawCombined.pack_icon = p.pack_icon;
  const manifestSubpacks = extractSubpacks(rawCombined);

  return {
    id: p.uuid || `${kind}:${p.name}`,
    name: p.name || p.uuid || 'unknown',
    description: p.description || p.header?.description || '',
    type: kind === 'behavior' ? 'behavior' : 'resource',
    version: version || undefined,
    size: sizeStr || undefined,
    enabled: !!p.enabled,
    selectedSubpack: p.selected_subpack && typeof p.selected_subpack === 'string' ? p.selected_subpack : (p.selected_subpack || null),
    manifestSubpacks: manifestSubpacks || null,
    features: p.modules ? (Array.isArray(p.modules) ? p.modules.map((m: any) => m.name || m.type || JSON.stringify(m)) : []) : [],
    raw: rawCombined
  };
}

// Helper to normalize a version value into a sequence/array expected by backend invokes
function prepareVersionForInvoke(v: any): any {
  if (v === null || v === undefined) return undefined;
  if (Array.isArray(v)) return v;
  if (typeof v === 'string') {
    // split on dots and convert numeric parts to numbers when possible
    const parts = v.split('.').map(s => {
      const n = Number(s);
      return (s.trim() === '' || isNaN(n)) ? s : n;
    });
    return parts;
  }
  if (typeof v === 'number') return [v];
  // fallback: try to coerce to string and split
  try {
    const s = String(v);
    return s.split('.').map(p => { const n = Number(p); return isNaN(n) ? p : n; });
  } catch (e) {
    return undefined;
  }
}

// パック読み込み
export async function loadPacks() {
  if (!worldPath.value) return;
  loading.value = true;
  error.value = '';
  try {
    const result = await invoke<any>('world_list_packs', { path: worldPath.value });
    const behavior = result?.behavior || [];
    const resource = result?.resource || [];
    packs.value = [
      ...behavior.map((p: any) => mapPack(p, 'behavior')),
      ...resource.map((p: any) => mapPack(p, 'resource'))
    ];

  // (debug logs removed)

    // preload icons for UI (do not await per-pack)
    packs.value.forEach(p => { loadPackIcon(p).catch(() => { }); });
    selectedPack.value = null;
  } catch (e: any) {
    console.error(e);
    error.value = e?.message || String(e);
  } finally {
    loading.value = false;
  }
}

// ダイアログでワールドを選択して検証 -> パックを読み込む
export async function triggerDirPick() {
  worldError.value = '';
  try {
    const selected = await openDialog({ directory: true, multiple: false, title: 'Bedrock ワールドフォルダを選択' });
    if (!selected || Array.isArray(selected)) return;
    await validateWorld(selected as string);
  } catch (e: any) {
    console.error(e);
    worldError.value = e?.message || String(e);
  }
}

export async function validateWorld(path: string) {
  validating.value = true;
  try {
    const result = await invoke<any>('world_validate', { path });
    if (!result || !result.isBedrock) {
      worldError.value = 'Bedrock ワールドではありません (必要なファイルが見つかりません)';
      return;
    }
    worldPath.value = path;
    worldName.value = result.worldName || 'Unknown World';
    selectedWorld.value = { name: worldName.value, path };
  // load world metadata (including icon) before loading packs so UI can show world icon
  try { await loadLevelInfo(); } catch (e) { /* ignore */ }
  await loadPacks();
  } catch (e: any) {
    console.error(e);
    worldError.value = e?.message || String(e);
  } finally {
    validating.value = false;
  }
}

export function resetWorld() {
  window.location.reload();
}

// パックの有効/無効切替（Tauri へ invoke）
export async function togglePack(pack: Pack) {
  if (!worldPath.value) {
    error.value = 'ワールドが選択されていません';
    return;
  }
  const newState = !pack.enabled;
  try {
    await invoke('world_toggle_pack', {
      path: worldPath.value,
      kind: pack.raw?.kind || (pack.type === 'behavior' ? 'behavior' : 'resource'),
      uuid: pack.raw?.uuid || pack.id,
      version: prepareVersionForInvoke(pack.raw?.version || pack.version),
      enable: newState,
      subpack: pack.selectedSubpack || null
    });
    pack.enabled = newState;
  } catch (e: any) {
    console.error(e);
    error.value = e?.message || String(e);
  }
}

// UI ヘルパー
export const totalPacks = computed(() => packs.value.length);
export const resourcePacks = computed(() => packs.value.filter(p => p.type === 'resource'));
export const behaviorPacks = computed(() => packs.value.filter(p => p.type === 'behavior'));
export const enabledPacks = computed(() => packs.value.filter(p => p.enabled));
export const disabledPacks = computed(() => packs.value.filter(p => !p.enabled));

export const filteredPacks = computed(() => {
  let filtered = packs.value.slice();
  const q = (searchQuery.value || '').trim().toLowerCase();
  if (q) {
    filtered = filtered.filter(p => (p.name || '').toLowerCase().includes(q) || (p.description || '').toLowerCase().includes(q) || (p.id || '').toLowerCase().includes(q));
  }
  switch (activeFilter.value) {
    case 'resource': filtered = filtered.filter(p => p.type === 'resource'); break;
    case 'behavior': filtered = filtered.filter(p => p.type === 'behavior'); break;
    case 'enabled': filtered = filtered.filter(p => p.enabled); break;
    case 'disabled': filtered = filtered.filter(p => !p.enabled); break;
  }
  return filtered;
});

export function selectPack(pack: Pack) {
  selectedPack.value = pack;
  if (window.innerWidth <= 1024) closeSidebar();
}

export function setFilter(filter: string) {
  activeFilter.value = filter;
  selectedPack.value = null;
  if (window.innerWidth <= 1024) closeSidebar();
}

export function clearFilter() {
  activeFilter.value = 'all';
  searchQuery.value = '';
}

export function toggleSidebar() { sidebarOpen.value = !sidebarOpen.value; }
export function closeSidebar() { sidebarOpen.value = false; }

export async function importPack() {
  // close mobile sidebar if open (opened via hamburger)
  try { if (window.innerWidth <= 1024 && sidebarOpen.value) closeSidebar(); } catch (e) { /* ignore */ }
  if (!worldPath.value) { error.value = '先にワールドを選択してください'; return; }
  try {
    // allow selecting files with .mcpack or .mcaddon
    const selected = await openDialog({ multiple: false, filters: [{ name: 'Addons', extensions: ['mcpack', 'mcaddon', 'zip'] }], title: 'インポートするパックを選択' });
    if (!selected || Array.isArray(selected)) return;
    const file = selected as string;
    // open modal and start timer
    installModalOpen.value = true;
    installInProgress.value = true;
    installResult.value = null;
    startInstallTimer();
    try {
      // listen for progress events
      try {
        const un = await listen('install-progress', (e: any) => {
          const p = Number(e.payload) || 0;
          installProgressPercent.value = Math.max(0, Math.min(100, p));
        });
        __installUnlisten = un;
      } catch (e) {
        console.warn('progress listen failed', e);
      }

      const res: any = await invoke('install_pack_file', { filePath: file, worldPath: worldPath.value });
      installResult.value = res || null;
      // on success, refresh list
      if (res) await loadPacks();
    } catch (e: any) {
      console.error('install invoke failed', e);
      installResult.value = { error: e?.message || String(e) };
    } finally {
      stopInstallTimer();
      installInProgress.value = false;
      // cleanup listener
      try { if (__installUnlisten) { __installUnlisten(); __installUnlisten = null; } } catch (e) { /* ignore */ }
      installProgressPercent.value = 0;
    }
  } catch (e: any) {
  console.error('importPack failed', e);
  showAlertInfo('パックのインポートに失敗しました: ' + (e?.message || String(e)), 5000);
  }
}

export function closeInstallModal() {
  installModalOpen.value = false;
  installInProgress.value = false;
  stopInstallTimer();
  installResult.value = null;
}
export function refreshPacks() { if (worldPath.value) loadPacks(); }
export const settingsOpen = ref(false);
export const levelInfo = ref<any | null>(null);

// --- Alert / Modal UI API (toast + modal) ---
export const alertInfo = ref<{ message: string; visible: boolean }>({ message: '', visible: false });
export const alertModalState = ref<any>({ visible: false, title: '', message: '', buttons: [] as any[], resolve: null });

export function showAlertInfo(msg: string, duration = 3000) {
  try {
    alertInfo.value.message = String(msg || '');
    alertInfo.value.visible = true;
    if (duration && duration > 0) {
      setTimeout(() => { alertInfo.value.visible = false; }, duration);
    }
  } catch (e) { console.warn('showAlertInfo failed', e); }
}

export function showAlertModal(opts: { title?: string; message?: string; buttons?: { id: string; label: string }[] } = {}) {
  return new Promise<string | null>((resolve) => {
    alertModalState.value.title = opts.title || '';
    alertModalState.value.message = opts.message || '';
    alertModalState.value.buttons = (opts.buttons && opts.buttons.length) ? opts.buttons : [{ id: 'ok', label: 'OK' }];
    alertModalState.value.visible = true;
    alertModalState.value.resolve = (v: any) => {
      alertModalState.value.visible = false;
      alertModalState.value.resolve = null;
      resolve(v);
    };
  });
}

export function alertModalChoose(id: string | null) {
  try {
    if (alertModalState.value && typeof alertModalState.value.resolve === 'function') {
      alertModalState.value.resolve(id);
    } else {
      alertModalState.value.visible = false;
    }
  } catch (e) { console.warn('alertModalChoose failed', e); }
}
export async function loadLevelInfo() {
  if (!worldPath.value) { levelInfo.value = null; return; }
  try {
    const info = await readWorldMetadata(worldPath.value);
  levelInfo.value = info;
    // if backend returned an iconPath, load it as base64 via Tauri for UI (avoid file:// loading restrictions)
    try {
      if (info && info.iconPath) {
        const res: any = await invoke('read_file_base64', { path: info.iconPath });
        if (res && res.base64 && res.mime) {
          levelInfo.value.iconDataUrl = `data:${res.mime};base64,${res.base64}`;
        }
      }
    } catch (e) {
      // ignore icon load failure
    }
  } catch (e: any) {
    console.warn('loadLevelInfo failed', e);
    levelInfo.value = { error: e?.message || String(e) };
  }
}

// Save current edited level name (from levelInfo.worldName) to levelname.txt and refresh
export async function saveLevelNameAndRefresh() {
  if (!worldPath.value) { showAlertInfo('ワールドが選択されていません'); return; }
  if (!levelInfo.value || typeof levelInfo.value.worldName !== 'string') { showAlertInfo('保存するワールド名がありません'); return; }
  try {
    await saveLevelNameTxt(worldPath.value, levelInfo.value.worldName);
    // refresh selection display
    // update selectedWorld name and reload metadata
    selectedWorld.value = { name: levelInfo.value.worldName, path: worldPath.value };
    await loadLevelInfo();
  } catch (e: any) {
    console.error('saveLevelName failed', e);
    showAlertInfo('保存に失敗しました: ' + (e?.message || String(e)), 5000);
  }
}

// Open file dialog to select an image and save as world icon
export async function changeWorldIcon() {
  if (!worldPath.value) { showAlertInfo('ワールドが選択されていません'); return; }
  try {
  // use the plugin-dialog open function (imported as openDialog) to open native file picker
  const sel: any = await openDialog({ multiple: false, filters: [{ name: 'Images', extensions: ['png','jpg','jpeg','webp','gif','bmp','svg'] }], title: 'アイコン画像を選択' });
  if (!sel || Array.isArray(sel)) return;
  const filePath = sel as string;
    // read file as base64 via Tauri
    const res: any = await invoke('read_file_base64', { path: filePath });
  if (!res || !res.base64 || !res.mime) { showAlertInfo('ファイルの読み込みに失敗しました'); return; }
  // call backend to save file into world folder (backend will use world_icon.jpeg)
  await saveWorldIcon(worldPath.value as string, res.base64);
    // reload metadata to pick up new icon
    await loadLevelInfo();
  } catch (e: any) {
    console.error('changeWorldIcon failed', e);
    showAlertInfo('アイコンの変更に失敗しました: ' + (e?.message || String(e)), 5000);
  }
}


export function openSettings() {
  // close mobile sidebar if open (opened via hamburger)
  try { if (window.innerWidth <= 1024 && sidebarOpen.value) closeSidebar(); } catch (e) { /* ignore */ }
  settingsOpen.value = true;
  // attempt to load level.dat info when opening settings
  try { loadLevelInfo().catch(() => {}); } catch { /* ignore */ }
}

// Save level.dat base64 to a .txt file for download (browser/tauri environment)
export async function saveDatToFile() {
  if (!worldPath.value) { showAlertInfo('ワールドが選択されていません'); return; }
  try {
  // Save current level name as editable txt instead of level.dat export
  const name = levelInfo.value && levelInfo.value.worldName ? levelInfo.value.worldName : (selectedWorld.value?.name || 'world');
  const blob = new Blob([name], { type: 'text/plain' });
  const fname = (selectedWorld.value?.name || 'world') + '_levelname.txt';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fname;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  } catch (e: any) {
    console.error('saveDatToFile failed', e);
    showAlertInfo('保存に失敗しました: ' + (e?.message || String(e)), 5000);
  }
}

// Handle uploaded base64 file, parse and detect fields
// onUploadFile removed — upload via levelname.txt is no longer supported; use inline edit and 保存ボタン

export function closeSettings() {
  settingsOpen.value = false;
}

export function saveSettings() {
  settingsOpen.value = false;
}
export function showPackMenu(pack?: Pack) { 
  if (pack) {
    // ensure selectedSubpack key exists and is normalized
    if (!('selectedSubpack' in pack) || pack.selectedSubpack === undefined) pack.selectedSubpack = null;
  // (debug logs removed)
    selectedPack.value = pack;
  }
  modalOpen.value = true;
}

export function closeModal() { modalOpen.value = false; }

export function getPackIcon(type: string) {
  switch (type) {
    case 'resource': return '🎨';
    case 'behavior': return '⚙️';
    default: return '📦';
  }
}

// アイコン画像の解決とエラーハンドリング
const failedIcons = ref<Record<string, boolean>>({});

function normalizePathToFileUrl(p: string | undefined | null) {
  if (!p) return undefined;
  // replace backslashes and ensure proper file:// URL on Windows
  const forward = p.replace(/\\/g, '/');
  if (forward.startsWith('file://')) return encodeURI(forward);
  // Windows absolute path like C:/...
  if (/^[A-Za-z]:\//.test(forward)) return 'file:///' + encodeURI(forward);
  return 'file://' + encodeURI(forward);
}

export function getPackIconUrl(pack: Pack | null): string | undefined {
  if (!pack || !pack.raw) return undefined;
  if (failedIcons.value[pack.id]) return undefined;
  const r: any = pack.raw;

  // よくあるフィールドを順にチェック
  const candidates: Array<string | undefined> = [
    r.icon,
    r.pack_icon,
    r.packIcon,
    r.pack_icon_path,
    r.pack_icon_png,
    r.header && r.header.icon,
    r.header && r.header.pack_icon,
    // Removed duplicate declaration of openSettings
    r.folder,
    r.folderPath,
  ];

  for (const c of candidates) {
    if (!c) continue;
    // if candidate already points to a file ending with .png/.jpg/.jpeg/.webp
    if (/\.(png|jpg|jpeg|webp|svg)$/i.test(String(c))) {
      return normalizePathToFileUrl(String(c));
    }
    // otherwise assume it's a folder and append pack_icon.png
    return normalizePathToFileUrl(String(c).replace(/\\$/, '') + '/pack_icon.png');
  }

  return undefined;
}

export function onIconError(pack: Pack | null) {
  if (!pack) return;
  failedIcons.value[pack.id] = true;
}

export function getPackIconSrc(pack: Pack | null): string | undefined {
  if (!pack) return undefined;
  const cached = iconDataUrls.value[pack.id];
  if (cached) return cached;
  return undefined;
}

function getFsPathCandidate(c: string) {
  if (!c) return undefined;
  let s = String(c);
  // strip file:// prefix
  s = s.replace(/^file:\/+/i, '');
  // decode URI encoded parts
  try { s = decodeURI(s); } catch { /* ignore */ }
  return s;
}

export async function loadPackIcon(pack: Pack) {
  if (!pack || !pack.raw) return;
  if (iconDataUrls.value[pack.id] || failedIcons.value[pack.id] || iconLoading.value[pack.id]) return;
  iconLoading.value[pack.id] = true;
  const r: any = pack.raw;
  const candidates: Array<string | undefined> = [
    r.icon,
    r.pack_icon,
    r.packIcon,
    r.pack_icon_path,
    r.pack_icon_png,
    r.header && r.header.icon,
    r.header && r.header.pack_icon,
    r.path,
    r.folder,
    r.folderPath,
  ];

  for (const c of candidates) {
    if (!c) continue;
    // if it's a folder-like path, append pack_icon.png
    let p = String(c);
    if (!/\.(png|jpg|jpeg|webp|svg)$/i.test(p)) {
      p = p.replace(/\\$/, '').replace(/\/$/, '') + '/pack_icon.png';
    }
    const fsPath = getFsPathCandidate(p);
    if (!fsPath) continue;
    try {
      const res: any = await invoke('read_file_base64', { path: fsPath });
      if (res && res.base64 && res.mime) {
        iconDataUrls.value[pack.id] = `data:${res.mime};base64,${res.base64}`;
        iconLoading.value[pack.id] = false;
        return;
      }
    } catch (e) {
      console.warn('icon load fail invoke', fsPath, e);
    }
  }
  failedIcons.value[pack.id] = true;
  iconLoading.value[pack.id] = false;
}

export function getPackTypeLabel(type: string) {
  switch (type) {
    case 'resource': return 'リソースパック';
    case 'behavior': return 'ビヘイビアパック';
    default: return 'パック';
  }
}

// format dependency entry from manifest to readable string
export function formatDependency(d: any): string {
  if (!d) return '';
  if (typeof d === 'string') return d;
  const id = d.uuid || d.pack_id || d.id || d.name || '';
  let ver = '';
  if (Array.isArray(d.version)) ver = d.version.join('.');
  else if (typeof d.version === 'string') ver = d.version;
  else if (d.version_string) ver = d.version_string;
  if (d._display_version) {
    // If an updated display version was set, prefer that
    // if the id looks like a UUID and there's no module_name, treat as unresolved UUID-only dep
    if (!d.module_name && typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
      return `${d._display_version} (未解決の依存 - UUIDのみ)`;
    }
    return id ? `${id} @ ${d._display_version}` : d._display_version;
  }
  // also support module_name (npm style)
  const mod = d.module_name || id;
  // if module_name is absent and the id is a UUID, present a friendly unresolved label
  if (!d.module_name && typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    return ver ? `未解決の依存 (UUIDのみ) @ ${ver}` : '未解決の依存 (UUIDのみ)';
  }
  return mod ? (ver ? `${mod} @ ${ver}` : mod) : JSON.stringify(d);
}

// parse dependency object into { name, version } for template-friendly rendering
export function parseDependency(d: any): { name: string; version?: string } {
  if (!d) return { name: '' };
  if (typeof d === 'string') return { name: d };
  const rawName = d.module_name || d.name || d.id || d.uuid || d.pack_id;
  // detect UUID-only dependency entries
  const isUuid = typeof rawName === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawName);
  const name = d.module_name || (isUuid ? '未解決の依存 (UUIDのみ)' : (rawName || JSON.stringify(d)));
  let ver: string | undefined = undefined;
  if (d._display_version) ver = d._display_version;
  else if (typeof d.version === 'string') ver = d.version;
  else if (Array.isArray(d.version)) ver = d.version.join('.');
  else if (d.version_string) ver = d.version_string;
  return { name, version: ver };
}

export function dependencyIsDisplayable(d: any): boolean {
  if (!d) return false;
  const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (typeof d === 'string') return !uuidRegex.test(d);
  if (d.module_name) return true; 
  const rawName = d.name || d.id || d.uuid || d.pack_id;
  if (typeof rawName === 'string' && uuidRegex.test(rawName)) return false; 
  return true;
}

// Return an array of displayable dependency entries for a pack.
export function getDisplayableDependencies(pack: Pack | null): any[] {
  if (!pack || !pack.raw) return [];
  const depsRaw = pack.raw.dependencies;
  if (!depsRaw) return [];
  let arr: any[] = [];
  if (Array.isArray(depsRaw)) arr = depsRaw;
  else if (typeof depsRaw === 'object') arr = Object.values(depsRaw);
  else return [];
  return arr.filter(d => dependencyIsDisplayable(d));
}

// Return normalized list of subpacks for a given pack (for template consumption)
export function getAvailableSubpacks(pack: Pack | null): any[] {
  if (!pack) return [];
  if (Array.isArray(pack.manifestSubpacks) && pack.manifestSubpacks.length) return pack.manifestSubpacks;
  const raw = pack.raw as any;
  if (raw && Array.isArray(raw.subpacks) && raw.subpacks.length) return raw.subpacks;
  return [];
}

function prettyNpmVersion(v: string): string {
  if (!v) return v;
  const betaIdx = v.indexOf('-beta');
  if (betaIdx !== -1) return v.slice(0, betaIdx + '-beta'.length);
  const rcIdx = v.indexOf('-rc');
  if (rcIdx !== -1) return v.slice(0, rcIdx + '-rc'.length);
  // otherwise, take first three numeric parts
  const m = v.match(/^(\d+\.\d+\.\d+)/);
  return m ? m[1] : v;
}

async function fetchNpmDistTags(packageName: string): Promise<any> {
  try {
    // encode scope
    const encoded = encodeURIComponent(packageName);
    const url = `https://registry.npmjs.org/${encoded}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`fetch failed ${res.status}`);
    const json = await res.json();
    return json['dist-tags'] || null;
  } catch (e) {
    console.warn('npm fetch error', e);
    return null;
  }
}

// Update dependencies display for a pack using npm dist-tags logic
export async function updateDependencies(pack: Pack) {
  if (!pack || !pack.raw || !pack.raw.dependencies) return;
  const deps = pack.raw.dependencies;
  // gather updates for @minecraft packages
  const updates: Record<string, string> = {};
  for (const d of deps) {
    const moduleName = d.module_name || d.name || d.id;
    if (!moduleName || typeof moduleName !== 'string') continue;
    if (!moduleName.startsWith('@minecraft/')) continue;
    const current = (d.version_string || d.version || (Array.isArray(d.version) ? d.version.join('.') : undefined) || '') as any;
    const dist = await fetchNpmDistTags(moduleName);
    if (!dist) continue;
    const wantsBeta = String(current).toLowerCase().includes('beta');
    const tag = wantsBeta ? 'beta' : 'latest';
    let chosen = dist[tag] || dist['latest'] || null;
    if (!chosen) continue;
    const pretty = prettyNpmVersion(chosen);
    updates[moduleName] = pretty;
    d._display_version = pretty;
  }

  // if we gathered updates, call Tauri to write manifest
  if (Object.keys(updates).length > 0 && pack.raw && pack.raw.path) {
    try {
      // manifest is pack.raw.path + '/manifest.json'
  const manifestPath = pack.raw.path.replace(/\\+$/, '') + '/manifest.json';
  const res: any = await invoke('update_manifest_dependencies', { manifestPath: manifestPath, updates });
      if (res && res.changed) {
        // inform user
        showAlertInfo('依存関係の更新が完了しました');
      } else {
        showAlertInfo('依存関係の更新は行われませんでした');
      }
    } catch (e: any) {
      console.error('manifest update failed', e);
      showAlertInfo('依存関係の更新に失敗しました: ' + (e?.message || String(e)), 5000);
    }
  }

  // trigger Vue reactivity
  packs.value = packs.value.map(p => p.id === pack.id ? ({ ...pack }) : p);
}

export function getFilterLabel(filter: string) {
  switch (filter) {
    case 'resource': return 'リソースパック';
    case 'behavior': return 'ビヘイビアパック';
    case 'enabled': return '有効なパック';
    case 'disabled': return '無効なパック';
    default: return 'すべてのパック';
  }
}

// Note: lifecycle hooks (onMounted) must be used inside component setup.
// Resize handling is performed in App.vue's onMounted to avoid using lifecycle APIs here.

export function requestUninstall(pack: Pack) {
  if (!pack) return;
  uninstallTarget.value = pack;
  uninstallConfirmOpen.value = true;
}

export async function confirmUninstall() {
  if (!worldPath.value) { error.value = '先にワールドを選択してください'; uninstallConfirmOpen.value = false; uninstallTarget.value = null; return; }
  const pack = uninstallTarget.value;
  if (!pack || !pack.raw || !pack.raw.path) { error.value = 'アンインストール対象が不明です'; uninstallConfirmOpen.value = false; uninstallTarget.value = null; return; }
  uninstallConfirmOpen.value = false;
  // close any open pack detail modal and clear selection so UI doesn't show an empty detail
  try { closeModal(); } catch { modalOpen.value = false; }
  selectedPack.value = null;
  try {
    const res: any = await invoke('uninstall_pack', { worldPath: worldPath.value, packPath: pack.raw.path });
    if (res && res.removed) {
      showAlertInfo('パックをアンインストールしました');
      await loadPacks();
    } else {
      showAlertInfo('アンインストールに失敗しました');
    }
  } catch (e: any) {
    console.error('uninstall failed', e);
    showAlertInfo('アンインストールに失敗しました: ' + (e?.message || String(e)), 5000);
  } finally {
    uninstallTarget.value = null;
  }
}

export function cancelUninstall() {
  uninstallConfirmOpen.value = false;
  uninstallTarget.value = null;
}

// Save selected subpack for currently selected pack (resource packs only)
export async function saveSelectedSubpack() {
  if (!selectedPack.value || !worldPath.value) { showAlertInfo('ワールドまたはパックが選択されていません'); return; }
  const pack = selectedPack.value;
  if (pack.type !== 'resource') { showAlertInfo('サブパックはリソースパックのみの機能です'); return; }
  const subpack = pack.selectedSubpack || null;
  try {
    // enable the pack with the selected subpack (this will insert or update the entry)
    const targetId = pack.id;
    await invoke('world_toggle_pack', { path: worldPath.value, kind: 'resource', uuid: pack.raw?.uuid || pack.id, version: prepareVersionForInvoke(pack.raw?.version || pack.version), enable: true, subpack });
    // refresh list
    await loadPacks();
    // restore selectedPack from refreshed list so modal shows updated data
    const restored = packs.value.find(p => p.id === targetId || (p.raw && pack.raw && p.raw?.uuid && p.raw?.uuid === pack.raw?.uuid));
  if (restored) {
      selectedPack.value = restored;
      modalOpen.value = true;
    } else {
      // if not found, clear selection and close modal
      selectedPack.value = null;
      modalOpen.value = false;
    }
  showAlertInfo('サブパックを保存しました');
  } catch (e: any) {
    console.error('saveSelectedSubpack failed', e);
  showAlertInfo('サブパックの保存に失敗しました: ' + (e?.message || String(e)), 5000);
  }
}

