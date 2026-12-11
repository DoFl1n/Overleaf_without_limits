import type { PlatformInfo } from '../types/api';

const FALLBACK_PLATFORM: PlatformInfo = {
  os: 'linux',
  isMac: false,
  isWindows: false,
  isLinux: true,
  modKey: 'Ctrl+',
  fileManagerName: 'Файловый менеджер',
  hasInsetTitlebar: false,
};

export function getPlatform(): PlatformInfo {
  return window.api?.platform ?? FALLBACK_PLATFORM;
}

export function shortcutLabel(key: string): string {
  const { modKey } = getPlatform();
  return `${modKey}${key}`;
}
