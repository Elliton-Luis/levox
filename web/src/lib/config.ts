const RAW_SERVER_URL =
  (
    (import.meta.env.SERVER_URL as string | undefined) ||
    (import.meta.env.VITE_SERVER_URL as string | undefined)
  )
    ?.trim()
    .replace(/\/+$/, '') || '';

export function apiUrl(path: string): string {
  return `${RAW_SERVER_URL}${path}`;
}

export function wsUrl(roomId: string): string {
  if (RAW_SERVER_URL) {
    const u = new URL(RAW_SERVER_URL);
    const wsProto = u.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${wsProto}//${u.host}/ws?roomId=${encodeURIComponent(roomId)}`;
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws?roomId=${encodeURIComponent(roomId)}`;
}
