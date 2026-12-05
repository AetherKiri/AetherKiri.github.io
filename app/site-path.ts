/// <reference types="vite/client" />

export function sitePath(path: string) {
  const base = import.meta.env.BASE_URL ?? "/";
  return path.startsWith("/") ? base + path.slice(1) : path;
}
