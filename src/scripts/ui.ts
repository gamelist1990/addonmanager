// ui.ts — テンプレートで使うエクスポートをまとめるラッパー
import * as main from './main';

export const refs = {
  selectedWorld: main.selectedWorld,
  selectedPack: main.selectedPack,
  packs: main.packs,
  modalOpen: main.modalOpen,
};

export const actions = {
  triggerDirPick: main.triggerDirPick,
  resetWorld: main.resetWorld,
  togglePack: main.togglePack,
  showPackMenu: main.showPackMenu,
  closeModal: main.closeModal,
  updateDependencies: main.updateDependencies,
};

export const helpers = {
  getPackIcon: main.getPackIcon,
  getPackIconUrl: main.getPackIconUrl,
  getPackIconSrc: main.getPackIconSrc,
  formatDependency: main.formatDependency,
  getPackTypeLabel: main.getPackTypeLabel,
};

export const computed = {
  totalPacks: main.totalPacks,
  resourcePacks: main.resourcePacks,
  behaviorPacks: main.behaviorPacks,
  filteredPacks: main.filteredPacks,
};
