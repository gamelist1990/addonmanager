<script setup lang="ts">
import { onMounted } from 'vue';
import {
  selectedWorld,
  loading,
  error,
  selectedPack,
  modalOpen,
  searchQuery,
  activeFilter,
  sidebarOpen,
  totalPacks,
  resourcePacks,
  behaviorPacks,
  enabledPacks,
  disabledPacks,
  filteredPacks,
  triggerDirPick,
  resetWorld,
  togglePack,
  showPackMenu,
  closeModal,
  updateDependencies,
  getPackIcon,
  getPackIconSrc,
  onIconError,
  parseDependency,
  getDisplayableDependencies,
  getPackTypeLabel,
  selectPack,
  setFilter,
  clearFilter,
  toggleSidebar,
  closeSidebar,
  getAvailableSubpacks,
  importPack,
  installModalOpen,
  installInProgress,
  installElapsedMs,
  installResult,
  closeInstallModal,
  formatElapsed,
  openPriority,
  priorityModalOpen,
  priorityList,
  movePriorityUp,
  movePriorityDown,
  closePriorityModal,
  requestUninstall,
  uninstallConfirmOpen,
  uninstallTarget,
  confirmUninstall,
  cancelUninstall,
  refreshPacks,
  openSettings,
  settingsOpen,
  closeSettings,
  getFilterLabel,
  levelInfo,
  saveLevelNameAndRefresh, changeWorldIcon, saveSelectedSubpack,
  alertInfo, alertModalState, alertModalChoose
} from './scripts/main';


onMounted(() => {
  const handleResize = () => { if (window.innerWidth > 1024) sidebarOpen.value = false; };
  window.addEventListener('resize', handleResize);
});
</script>

<template>
  <div id="app">
    <!-- ワールド選択画面 -->
    <div v-if="!selectedWorld" class="world-selector-container">
      <div class="world-selector">
        <span class="icon-world mb-4">🌍</span>
        <h1>Minecraft Pack Manager</h1>
        <p>管理したいワールドを選択してください</p>
        <button class="btn btn-primary btn-lg" @click="triggerDirPick">
          <span class="icon-folder">📁</span>
          ワールドを選択
        </button>
      </div>
    </div>

    <!-- メインパック管理画面 -->
    <div v-else class="pack-manager">
      <header class="app-header">
        <div class="header-content">
          <div class="header-left">
            <div class="hamburger-menu mobile-only" @click="toggleSidebar" :class="{ active: sidebarOpen }">
              <div class="hamburger-line"></div>
              <div class="hamburger-line"></div>
              <div class="hamburger-line"></div>
            </div>
            <h1 class="app-title">Pack Manager</h1>
          </div>

          <div class="header-center">
            <div class="search-box">
              <span class="search-icon icon-search">🔍</span>
              <input type="text" v-model="searchQuery" placeholder="パックを検索..." class="search-input input" />
            </div>
          </div>

          <div class="header-right">
            <div class="world-info">
              <span class="world-name">
                <template v-if="levelInfo && (levelInfo.iconDataUrl || levelInfo.iconPath)">
                  <img v-if="levelInfo.iconDataUrl" :src="levelInfo.iconDataUrl" alt="world icon" class="world-icon-small-img" />
                </template>
                <template v-else>
                  <span class="world-icon-small icon-world">🌍</span>
                </template>
                {{ selectedWorld.name }}
              </span>
              <button class="btn btn-ghost btn-icon" @click="resetWorld" title="ワールドを変更">
                <span class="icon-settings">⚙️</span>
              </button>
            </div>
          </div>
        </div>
      </header>

      <!-- サイドバーオーバーレイ -->
      <div class="sidebar-overlay" :class="{ show: sidebarOpen }" @click="closeSidebar"></div>

      <!-- サイドバー -->
      <aside class="app-sidebar" :class="{ open: sidebarOpen }">
        <nav class="sidebar-nav">
          <div class="nav-section">
            <div class="nav-section-title">パックタイプ</div>
            <a href="#" class="nav-item" :class="{ active: activeFilter === 'all' }" @click="setFilter('all')">
              <span class="nav-item-icon">📦</span>
              <span class="nav-item-text">すべて</span>
              <span class="nav-item-badge">{{ totalPacks }}</span>
            </a>
            <a href="#" class="nav-item" :class="{ active: activeFilter === 'resource' }"
              @click="setFilter('resource')">
              <span class="nav-item-icon">🎨</span>
              <span class="nav-item-text">リソースパック</span>
              <span class="nav-item-badge">{{ resourcePacks.length }}</span>
            </a>
            <a href="#" class="nav-item" :class="{ active: activeFilter === 'behavior' }"
              @click="setFilter('behavior')">
              <span class="nav-item-icon">⚙️</span>
              <span class="nav-item-text">ビヘイビアパック</span>
              <span class="nav-item-badge">{{ behaviorPacks.length }}</span>
            </a>
          </div>

          <div class="nav-section">
            <div class="nav-section-title">状態</div>
            <a href="#" class="nav-item" :class="{ active: activeFilter === 'enabled' }" @click="setFilter('enabled')">
              <span class="nav-item-icon toggle-icon enabled">🟢</span>
              <span class="nav-item-text">有効</span>
              <span class="nav-item-badge">{{ enabledPacks.length }}</span>
            </a>
            <a href="#" class="nav-item" :class="{ active: activeFilter === 'disabled' }"
              @click="setFilter('disabled')">
              <span class="nav-item-icon toggle-icon disabled">🔴</span>
              <span class="nav-item-text">無効</span>
              <span class="nav-item-badge">{{ disabledPacks.length }}</span>
            </a>
          </div>

          <div class="nav-section">
            <div class="nav-section-title">アクション</div>
            <a href="#" class="nav-item" @click="importPack">
              <span class="nav-item-icon icon-upload">📤</span>
              <span class="nav-item-text">パックを追加</span>
            </a>
            <a href="#" class="nav-item" @click.prevent="openPriority('behavior')">
              <span class="nav-item-icon">⬆️</span>
              <span class="nav-item-text">パック優先順位 (ビヘイビア)</span>
            </a>
            <a href="#" class="nav-item" @click.prevent="openPriority('resource')">
              <span class="nav-item-icon">⬆️</span>
              <span class="nav-item-text">パック優先順位 (リソース)</span>
            </a>
            <a href="#" class="nav-item" @click="refreshPacks">
              <span class="nav-item-icon">🔄</span>
              <span class="nav-item-text">更新</span>
            </a>
            <a href="#" class="nav-item" @click="openSettings">
              <span class="nav-item-icon icon-settings">⚙️</span>
              <span class="nav-item-text">設定</span>
            </a>
          </div>
        </nav>
      </aside>

      <!-- メインコンテンツ -->
      <main class="app-main">
        <div v-if="selectedPack" class="pack-detail mb-6">
          <div class="pack-detail-header">
            <div class="pack-detail-icon">
              <template v-if="getPackIconSrc(selectedPack)">
                <img :src="getPackIconSrc(selectedPack)" alt="pack icon" class="pack-detail-icon-img"
                  @error="onIconError(selectedPack)" />
              </template>
              <template v-else>
                <span>{{ getPackIcon(selectedPack.type) }}</span>
              </template>
            </div>
            <div class="pack-detail-info">
              <h2 class="pack-detail-title">{{ selectedPack.name }}</h2>
              <div class="pack-detail-subtitle">
                <span class="pack-type">{{ getPackTypeLabel(selectedPack.type) }}</span>
                <span class="pack-version">{{ selectedPack.version || 'v1.0.0' }}</span>
                <span class="pack-size">{{ selectedPack.size || '2.5MB' }}</span>
              </div>
            </div>
            <div class="pack-detail-actions">
              <button class="btn" :class="selectedPack.enabled ? 'btn-warning' : 'btn-success'"
                @click="togglePack(selectedPack)">
                <span class="toggle-icon" :class="selectedPack.enabled ? 'enabled' : 'disabled'">
                  {{ selectedPack.enabled ? '🔴' : '🟢' }}
                </span>
                {{ selectedPack.enabled ? '無効化' : '有効化' }}
              </button>
              <button class="btn btn-danger" @click="selectedPack && requestUninstall(selectedPack)">
                <span class="icon-trash">🗑️</span>
                アンインストール
              </button>
              <button class="btn btn-ghost" @click="selectedPack = null">
                <span class="icon-close">❌</span>
                閉じる
              </button>
            </div>
          </div>

          <div class="pack-detail-body">
            <div class="detail-section">
              <h4>説明</h4>
              <p>{{ selectedPack.description || 'パックの説明はありません。' }}</p>
            </div>

            <div class="detail-section" v-if="selectedPack.features">
              <h4>機能</h4>
              <ul>
                <li v-for="feature in selectedPack.features" :key="feature">{{ feature }}</li>
              </ul>
            </div>
          </div>
        </div>

        <!-- フィルター情報 -->
        <div class="filter-info mb-4" v-if="activeFilter !== 'all'">
          <span class="badge badge-primary">
            {{ getFilterLabel(activeFilter) }}: {{ filteredPacks.length }}個のパック
          </span>
          <button class="btn btn-ghost btn-sm ml-2" @click="clearFilter">
            <span class="icon-close">❌</span>
            フィルターをクリア
          </button>
        </div>

        <!-- ローディング状態 -->
        <div v-if="loading" class="loading-state">
          <span class="loading-spinner">⏳</span>
          <div class="loading-text">パックを読み込み中...</div>
        </div>

        <!-- エラーメッセージ -->
        <div v-if="error" class="error-message">
          <span class="error-icon icon-warning">⚠️</span>
          <div>
            <strong>エラーが発生しました</strong>
            <p>{{ error }}</p>
          </div>
        </div>

        <!-- パックグリッド -->
        <div v-if="!loading && !error" class="packs-grid">
          <div v-for="pack in filteredPacks" :key="pack.id" class="pack-card" :class="{
            enabled: pack.enabled,
            disabled: !pack.enabled,
            selected: selectedPack?.id === pack.id
          }" @click="selectPack(pack)">
            <div class="pack-thumbnail">
              <template v-if="getPackIconSrc(pack)">
                <img :src="getPackIconSrc(pack)" alt="pack icon" class="pack-icon-img"
                  @error="onIconError(pack)" />
              </template>
              <template v-else>
                <span>{{ getPackIcon(pack.type) }}</span>
              </template>
            </div>

            <div class="pack-info">
              <div class="pack-header">
                <div>
                  <h3 class="pack-title">{{ pack.name }}</h3>
                  <span class="pack-version">{{ pack.version || 'v1.0.0' }}</span>
                </div>
              </div>

              <p class="pack-description">
                {{ pack.description || 'パックの説明はありません。' }}
              </p>

              <div class="pack-meta">
                <div class="pack-type">
                  <span>{{ getPackIcon(pack.type) }}</span>
                  {{ getPackTypeLabel(pack.type) }}
                </div>
                <div class="pack-size">{{ pack.size || '2.5MB' }}</div>
              </div>

              <div class="pack-actions">
                <button class="btn pack-toggle" :class="pack.enabled ? 'btn-warning' : 'btn-success'"
                  @click.stop="togglePack(pack)">
                  <span class="toggle-icon" :class="pack.enabled ? 'enabled' : 'disabled'">
                    {{ pack.enabled ? '🔴' : '🟢' }}
                  </span>
                  {{ pack.enabled ? '無効' : '有効' }}
                </button>

                <div class="pack-menu">
                  <button class="btn btn-ghost btn-icon" @click.stop="showPackMenu(pack)" title="メニュー">
                    <span>⋮</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- パック詳細モーダル -->
        <div v-if="modalOpen" class="modal-overlay" @click.self="closeModal">
          <div class="modal">
            <div class="modal-header">
              <h3>{{ selectedPack?.name || 'パック詳細' }}</h3>
            </div>
            <div class="modal-body">
              <div class="modal-icon">
                <img v-if="getPackIconSrc(selectedPack)" :src="getPackIconSrc(selectedPack)" alt="icon"
                  class="pack-detail-icon-img" />
                <div v-else class="modal-emoji">{{ getPackIcon(selectedPack?.type || '') }}</div>
              </div>
              <p>{{ selectedPack?.description || '説明がありません' }}</p>
                <div v-if="selectedPack && getDisplayableDependencies(selectedPack).length">
                <div style="display:flex; align-items:center; justify-content:space-between;">
                  <h4 style="margin:0">依存関係</h4>
                  <button class="btn btn-sm btn-secondary" @click="updateDependencies(selectedPack)">依存関係を更新</button>
                </div>
                <div class="detail-deps">
                  <ul>
                    <li v-for="(d, idx) in getDisplayableDependencies(selectedPack)" :key="idx">
                      <div class="dep-item">
                        <span class="dep-name">{{ parseDependency(d).name }}</span>
                        <span class="dep-version">{{ parseDependency(d).version || 'unknown' }}</span>
                      </div>
                    </li>
                  </ul>
                </div>
              </div>

                <div v-if="selectedPack && selectedPack.type === 'resource' && ((selectedPack.manifestSubpacks && selectedPack.manifestSubpacks.length) || (selectedPack.raw && selectedPack.raw.subpacks && Array.isArray(selectedPack.raw.subpacks)))" style="margin-top:12px;">
                  <h4>サブパックの選択</h4>
                  <div class="subpack-selector" style="display:flex; gap:8px; align-items:center; margin-top:6px;">
                    <select v-model="selectedPack.selectedSubpack">
                      <option :value="null">(デフォルト)</option>
                      <option v-for="sp in getAvailableSubpacks(selectedPack)" :key="sp.folder_name" :value="sp.folder_name">{{ sp.name || sp.folder_name }}</option>
                    </select>
                    <button class="btn btn-primary" @click="saveSelectedSubpack">保存</button>
                  </div>
                </div>
              </div>
            <div class="modal-footer">
              <button class="btn btn-danger" @click="selectedPack && requestUninstall(selectedPack)">アンインストール</button>
              <button class="btn btn-ghost" @click="closeModal">閉じる</button>
            </div>
          </div>
        </div>

        <div v-if="!loading && !error && filteredPacks.length === 0" class="empty-state">
          <div class="empty-state-icon">📦</div>
          <h3>パックが見つかりません</h3>
          <p v-if="searchQuery">
            "{{ searchQuery }}" に一致するパックはありません。
          </p>
          <p v-else-if="activeFilter !== 'all'">
            {{ getFilterLabel(activeFilter) }}のパックはありません。
          </p>
          <p v-else>
            パックを追加してください。
          </p>
          <button class="btn btn-primary" @click="importPack">
            <span class="icon-upload">📤</span>
            パックを追加
          </button>
        </div>
      </main>
    </div>
  </div>

  <!-- Global alert info / toast -->
  <transition name="toast">
    <div v-if="alertInfo.visible" class="global-toast" role="status" aria-live="polite">
      {{ alertInfo.message }}
    </div>
  </transition>

  <!-- Global alert modal -->
  <transition name="modal">
    <div v-if="alertModalState.visible" class="modal-overlay" @click.self="alertModalChoose(null)">
      <div class="modal">
        <div class="modal-header"><h3>{{ alertModalState.title || 'メッセージ' }}</h3></div>
        <div class="modal-body"><p v-html="alertModalState.message"></p></div>
        <div class="modal-footer">
          <button v-for="b in alertModalState.buttons" :key="b.id" class="btn" @click="alertModalChoose(b.id)">{{ b.label }}</button>
        </div>
      </div>
    </div>
  </transition>



  <!-- Uninstall confirmation modal -->
  <transition name="modal">
    <div v-if="uninstallConfirmOpen" class="modal-overlay" @click.self="cancelUninstall">
      <div class="modal no-select-modal">
        <div class="modal-header">
          <h3>アンインストールの確認</h3>
        </div>
        <div class="modal-body">
          <p>本当に次のパックをアンインストールしますか？</p>
          <p class="modal-target-name">{{ uninstallTarget ? uninstallTarget.name : '' }}</p>
        </div>
        <div class="modal-footer">
          <button class="btn btn-secondary" @click="cancelUninstall">キャンセル</button>
          <button class="btn btn-danger" @click="confirmUninstall">アンインストール</button>
        </div>
      </div>
    </div>
  </transition>

  <!-- Priority modal -->
  <transition name="modal">
    <div v-if="priorityModalOpen" class="modal-overlay" @click.self="closePriorityModal">
      <div class="modal priority-modal no-select-modal">
        <div class="modal-header">
          <h3>パック優先順位の並べ替え</h3>
        </div>
        <div class="modal-body">
          <p>パックの優先順位を変更すると、即時保存されます。</p>
          <ul class="priority-list">
            <li v-for="(p, idx) in priorityList" :key="p.id" :class="['priority-item']">
              <div class="priority-item-inner">
                <div class="priority-icon">
                  <img v-if="getPackIconSrc(p)" draggable="false" :src="getPackIconSrc(p)" alt="icon"
                    @error="onIconError(p)" />
                  <span v-else>{{ getPackIcon(p.type) }}</span>
                </div>
                <div class="priority-name">{{ p.name }}</div>
                <div class="priority-actions">
                  <button class="btn btn-sm" :disabled="idx===0" @click="movePriorityUp(p.id)">⬆️</button>
                  <button class="btn btn-sm" :disabled="idx===priorityList.length-1" @click="movePriorityDown(p.id)">⬇️</button>
                </div>
              </div>
            </li>
          </ul>
        </div>
        <div class="modal-footer">
          <button class="btn btn-ghost" @click="closePriorityModal">閉じる</button>
        </div>
      </div>
    </div>
  </transition>



  <!-- Install modal -->
  <transition name="modal">
    <div v-if="installModalOpen" class="modal-overlay"
      @click.self="() => { if (!installInProgress) closeInstallModal(); }">
      <div class="modal no-select-modal">
        <div class="modal-header">
          <h3>パックをインストール中</h3>
        </div>
        <div class="modal-body">
          <div v-if="installInProgress" class="install-spinner-area">
            <div class="spinner" role="status" aria-label="インストール中"></div>
            <p>インストール中… 経過: {{ formatElapsed(installElapsedMs) }}</p>
          </div>
          <div v-else>
            <div v-if="installResult && installResult.error">
              <p class="error">エラー: {{ installResult.error }}</p>
            </div>
            <div v-else-if="installResult && installResult.installed === true">
              <p>インストールが完了しました。</p>
            </div>
            <div v-else-if="installResult && Array.isArray(installResult.installed)">
              <p>複数のパックをインストールしました。</p>
            </div>
            <div v-else>
              <p>インストール結果: {{ installResult ? JSON.stringify(installResult) : 'なし' }}</p>
            </div>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-ghost" v-if="!installInProgress" @click="closeInstallModal">閉じる</button>
        </div>
      </div>
    </div>
  </transition>

  <!-- Settings modal (work-in-progress) -->
  <transition name="modal">
    <div v-if="settingsOpen" class="modal-overlay" @click.self="closeSettings">
      <div class="modal no-select-modal">
        <div class="modal-header">
          <h3>設定</h3>
        </div>
        <div class="modal-body settings-modal-body">
          <p>制作中 — 設定画面は現在開発中です。</p>
            <div class="setting-section">
              <h4>ワールド情報</h4>
              <div v-if="levelInfo">
                <div v-if="levelInfo.error" class="error">読み取りエラー: {{ levelInfo.error }}</div>
                <div v-else>
                  <div><strong>ワールド名:</strong>
                    <input v-model="levelInfo.worldName" style="margin-left:8px; padding:4px;" />
                  </div>
                  <div style="margin-top:8px;">
                    <strong>アイコン:</strong>
                    <template v-if="levelInfo && (levelInfo.iconDataUrl || levelInfo.iconPath)">
                      <img v-if="levelInfo.iconDataUrl" :src="levelInfo.iconDataUrl" alt="icon" style="max-height:80px; margin-left:8px;" />
                    </template>
                    <template v-else>
                      <span style="margin-left:8px;">(未設定)</span>
                    </template>
                  </div>
                </div>
              </div>
              <div v-else>
                <div>ワールド情報が読み込まれていません。</div>
              </div>
              <div class="mt-3">
                <button class="btn btn-ghost ml-2" :disabled="!selectedWorld" @click="changeWorldIcon">アイコン変更</button>
              </div>
            </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-ghost" @click="closeSettings">閉じる</button>
          <button class="btn btn-primary" :disabled="!selectedWorld" @click="(async ()=>{ await saveLevelNameAndRefresh(); closeSettings(); })()">保存</button>
        </div>
      </div>
    </div>
  </transition>
</template>
<style>
@import url("./style/main.css");
</style>