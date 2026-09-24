/** Talks to the studio's dev-server middleware (server/studioFs.ts). */

const HEADERS = { 'x-anim-studio': '1' };

export async function readContent<T>(path: string): Promise<T | null> {
  const res = await fetch(`/__studio/file?path=${encodeURIComponent(path)}`, { headers: HEADERS });
  const body = (await res.json()) as { data?: T | null; error?: string };
  if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
  return body.data ?? null;
}

export async function saveContent(path: string, data: unknown): Promise<void> {
  const res = await fetch('/__studio/save', {
    method: 'POST',
    headers: { ...HEADERS, 'content-type': 'application/json' },
    body: JSON.stringify({ path, data }),
  });
  if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error ?? `HTTP ${res.status}`);
}

/** Every .json of content/anim/<dir>, by id (the file name). */
export async function readDir<T>(dir: 'emotes' | 'styles'): Promise<Record<string, T>> {
  const res = await fetch(`/__studio/dir?path=${dir}`, { headers: HEADERS });
  const body = (await res.json()) as { files?: Record<string, T>; error?: string };
  if (!res.ok || !body.files) throw new Error(body.error ?? `HTTP ${res.status}`);
  return Object.fromEntries(Object.entries(body.files).map(([name, v]) => [name.replace(/\.json$/, ''), v]));
}

export async function removeContent(path: string): Promise<void> {
  const res = await fetch('/__studio/delete', {
    method: 'POST',
    headers: { ...HEADERS, 'content-type': 'application/json' },
    body: JSON.stringify({ path }),
  });
  if (!res.ok) throw new Error(((await res.json()) as { error?: string }).error ?? `HTTP ${res.status}`);
}
