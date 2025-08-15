import { invoke } from '@tauri-apps/api/core';

// New API: read simple world metadata (uses levelname.txt and optional world_icon)
export async function readWorldMetadata(path: string): Promise<any> {
  if (!path) throw new Error('path is required');
  try {
    const res: any = await invoke('read_world_metadata', { path });
    return res;
  } catch (e: any) {
    throw new Error(e?.message || String(e));
  }
}

export async function saveLevelNameTxt(path: string, name: string): Promise<any> {
  if (!path) throw new Error('path is required');
  try {
    const res: any = await invoke('save_level_name_txt', { path, name });
    return res;
  } catch (e: any) {
    throw new Error(e?.message || String(e));
  }
}

export async function saveWorldIcon(path: string, base64Data: string): Promise<any> {
  if (!path) throw new Error('path is required');
  try {
  // include both snake_case and camelCase keys to tolerate backend mismatch until it's rebuilt
  const res: any = await invoke('save_world_icon', { path, base64_data: base64Data, base64Data });
    return res;
  } catch (e: any) {
    throw new Error(e?.message || String(e));
  }
}

