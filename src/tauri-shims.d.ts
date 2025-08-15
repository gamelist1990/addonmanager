

declare module '@tauri-apps/api/dialog' {
  export interface OpenDialogOptions { directory?: boolean; multiple?: boolean; title?: string }
  export function open(options?: OpenDialogOptions): Promise<string | string[] | null>;
}

declare module '@tauri-apps/api/fs' {
  export function exists(path: string): Promise<boolean>;
  export function readTextFile(path: string): Promise<string>;
}
