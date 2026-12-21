// Everything the screens ask of the Rust side.
import { invoke, convertFileSrc } from '@tauri-apps/api/core';

export type Summary = { id: string; name: string; done: number; total: number; updated: number; size: number; problems?: number; left?: number };
export type MediaInfo = { id: string; name: string; mime: string; size: number };
export type Progress = { name: string; done: number; total: number; problems?: number; left?: number };
export type LogEntry = { at: number; who: string; event: string; item: string; detail: string };
export type Opened = { id: string; name?: string; json: string; media: MediaInfo[] };
export type Hit = { id: string; name: string; item: string; num: string; path: string; field: string; text: string };
export type Folder = { id: string; name: string; parent: string | null };
/** `f` the folders, `m` checklist id > folder id. */
export type Folders = { f: Folder[]; m: Record<string, string> };
export type Backup = { path: string; at: number; size: number };
export type SavesInfo = { path: string; kind: 'test' | 'custom' | 'portable' | 'default'; default: string };

export const api = {
  list: () => invoke<Summary[]>('list_checklists'),
  create: (json: string, progress: Progress, folder: string | null = null) =>
    invoke<Summary>('create_checklist', { json, progress, folder }),
  open: (id: string) => invoke<Opened>('open_checklist', { id }),
  save: (json: string, progress: Progress) => invoke<void>('save_checklist', { json, progress }),
  close: (keep?: string[]) => invoke<void>('close_checklist', { keep: keep ?? null }),
  rename: (id: string, name: string) => invoke<Summary>('rename_checklist', { id, name }),
  /** `fresh`: the copy is for a new job, so it starts with an empty activity log. */
  duplicate: (id: string, name: string, fresh = false) => invoke<Summary>('duplicate_checklist', { id, name, fresh }),
  remove: (id: string) => invoke<void>('delete_checklist', { id }),

  folders: () => invoke<Folders>('folders_get'),
  setFolders: (folders: Folders) => invoke<Folders>('folders_set', { folders }),

  backups: (id: string) => invoke<Backup[]>('backups_list', { id }),
  backupNow: (id: string) => invoke<Backup>('backup_now', { id }),
  restore: (path: string) => invoke<Summary>('backup_restore', { path }),

  /** A copy of a checklist at `dest`. `id` for one that is not open; `json`/`keep` for a blank copy of the open one. */
  savePdf: (path: string, a4: boolean) => invoke<void>('save_pdf', { path, a4 }),
  exportCopy: (a: { id?: string; dest: string; json?: string; progress?: Progress; keep?: string[]; clearLog?: boolean }) =>
    invoke<void>('export_copy', {
      id: a.id ?? null, dest: a.dest, json: a.json ?? null, progress: a.progress ?? null, keep: a.keep ?? null, clearLog: !!a.clearLog,
    }),
  importFile: (path: string, folder: string | null = null) => invoke<Summary>('import_checklist_file', { path, folder }),

  addDemoMedia: () => invoke<MediaInfo[]>('add_demo_media'),
  addMedia: (paths: string[], shrink = localStorage.getItem('btb.shrink') !== '0') =>
    invoke<MediaInfo[]>('add_media_files', { paths, shrink }),
  addPhotos: (paths: string[]) => invoke<{ id: string; tid: string; name: string }[]>('add_photos', { paths }),
  mediaBytes: (id: string) => invoke<ArrayBuffer>('media_bytes', { id }),
  mediaSave: (id: string, dest: string) => invoke<void>('media_save', { id, dest }),
  fileSize: (path: string) => invoke<number>('file_size', { path }),
  checklistSize: (id: string) => invoke<number>('checklist_size', { id }),
  addVideo: (path: string) => invoke<MediaInfo>('add_video', { path }),
  /** Adds bytes made here (a cut clip) to the open checklist. */
  readSheets: (path: string) => invoke<{ name: string; rows: string[][] }[]>('read_sheets', { path }),
  searchAll: (q: string) => invoke<Hit[]>('search_all', { q }),
  addPhotoData: (name: string, data: Uint8Array) =>
    invoke<{ id: string; tid: string; name: string }>('add_photo_data', data, { headers: { 'x-name': encodeURIComponent(name) } }),
  addMediaData: (name: string, mime: string, data: Uint8Array) =>
    invoke<MediaInfo>('add_media_data', data, { headers: { 'x-name': encodeURIComponent(name), 'x-mime': mime } }),
  writeFile: (dest: string, data: Uint8Array) => invoke<void>('write_file', data, { headers: { 'x-dest': encodeURIComponent(dest) } }),
  pdfText: (pdf: string) => invoke<string[]>('pdf_text_get', { pdf }),
  setPdfText: (pdf: string, pages: string[]) => invoke<void>('pdf_text_set', { pdf, pages }),

  logAdd: (entries: LogEntry[]) => invoke<void>('log_add', { entries }),
  logList: (id?: string) => invoke<LogEntry[]>('log_list', { id: id ?? null }),
  readText: (path: string) => invoke<string>('read_text_file', { path }),
  openSaves: () => invoke<void>('open_saves_folder'),
  openPath: (path: string) => invoke<void>('open_path', { path }),
  saves: () => invoke<SavesInfo>('saves_info'),
  setSaves: (path: string | null, copy: boolean) => invoke<SavesInfo>('set_saves_dir', { path, copy }),
};

/** URL that shows a picture of the open checklist (served by the `media` protocol). */
export const mediaUrl = (id: string) => convertFileSrc(id, 'media');
/** A small preview of a picture (made once, kept in the file): for strips and grids. */
export const thumbUrl = (id: string) => `${mediaUrl(id)}?t`;
/** URL that plays a linked video from the disk (served a piece at a time by the `vfile` protocol). */
export const fileUrl = (path: string) => convertFileSrc(path, 'vfile');
