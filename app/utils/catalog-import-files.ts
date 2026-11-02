/** The files the admin chose for a catalog import, sorted into the catalog document and the image files it may name. */
export interface SelectedFile {
  file: File;
  /** Relative to the catalog file's folder, with `/` separators: the name the JSON uses to refer to it. */
  path: string;
}

export interface CatalogSelection {
  catalog: SelectedFile | null;
  images: SelectedFile[];
  problem: "noCatalog" | "manyJson" | null;
}

const fullPath = (file: File) => (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;

/**
 * Finds the catalog among the chosen files: a file named `catalog.json`, or the only `.json` file. Everything else in
 * the catalog's folder is an image candidate, named by its path relative to that folder (hidden files are skipped).
 */
export function selectCatalog(files: readonly File[]): CatalogSelection {
  const candidates = files.filter((file) => !file.name.startsWith("."));
  const json = candidates.filter((file) => /\.json$/i.test(file.name));
  const named = json.filter((file) => file.name.toLowerCase() === "catalog.json");
  const chosen = named.length === 1 ? named[0]! : named.length === 0 && json.length === 1 ? json[0]! : null;
  if (!chosen) return { catalog: null, images: [], problem: json.length > 1 || named.length > 1 ? "manyJson" : "noCatalog" };
  const catalogPath = fullPath(chosen);
  const folder = catalogPath.includes("/") ? catalogPath.slice(0, catalogPath.lastIndexOf("/") + 1) : "";
  const images = candidates
    .filter((file) => file !== chosen && !/\.json$/i.test(file.name) && fullPath(file).startsWith(folder))
    .map((file) => ({ file, path: fullPath(file).slice(folder.length) }));
  return { catalog: { file: chosen, path: catalogPath.slice(folder.length) }, images, problem: null };
}

export function formatBytes(bytes: number, locale: string): string {
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits: value < 10 && unit > 0 ? 1 : 0 }).format(value)} ${units[unit]}`;
}
