import type { ClientUploadItem } from "./upload-files";

const IGNORED_FILES = new Set([".ds_store", "thumbs.db", "desktop.ini"]);

export const isSystemFile = (name: string) => IGNORED_FILES.has(name.toLowerCase());

/** Everything in a dropped file or folder, with the path it had. */
async function readEntry(entry: FileSystemEntry, prefix = ""): Promise<ClientUploadItem[]> {
  const path = prefix ? `${prefix}/${entry.name}` : entry.name;
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => {
      (entry as FileSystemFileEntry).file(resolve, reject);
    });
    return isSystemFile(file.name) ? [] : [{ file, relativePath: path }];
  }
  if (!entry.isDirectory) return [];
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const children: FileSystemEntry[] = [];
  // Chrome hands these over a hundred at a time, until there are none left.
  while (true) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) break;
    children.push(...batch);
  }
  return (await Promise.all(children.map((child) => readEntry(child, path)))).flat();
}

export function fromFileList(files: FileList | File[] | null): ClientUploadItem[] {
  return Array.from(files ?? []).map((file) => ({
    file,
    relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
  }));
}

export async function readDropped(data: DataTransfer): Promise<ClientUploadItem[]> {
  // The browser empties these lists as soon as the event is over.
  const loose = fromFileList(data.files);
  const entries = Array.from(data.items ?? [])
    .map((item) => item.webkitGetAsEntry?.())
    .filter((entry): entry is FileSystemEntry => Boolean(entry));
  if (entries.length === 0) return loose;
  return (await Promise.all(entries.map((entry) => readEntry(entry)))).flat();
}
