import { useEffect, useState } from 'react';
import { apiUrl } from '../lib/config';

interface LinkMeta {
  title: string | null;
  hostname: string;
}

const clientCache = new Map<string, LinkMeta>();
const inflight = new Map<string, Promise<LinkMeta>>();

function getFallbackMeta(url: string): LinkMeta {
  try {
    const parsed = new URL(url);
    return { title: null, hostname: parsed.hostname.replace(/^www\./, '') };
  } catch {
    return { title: null, hostname: url };
  }
}

function loadLinkMeta(url: string): Promise<LinkMeta> {
  const existing = clientCache.get(url);
  if (existing) return Promise.resolve(existing);

  const pending = inflight.get(url);
  if (pending) return pending;

  const promise = fetch(apiUrl(`/api/link-preview?url=${encodeURIComponent(url)}`))
    .then(async (res) => {
      if (!res.ok) return getFallbackMeta(url);
      const data = (await res.json()) as Partial<LinkMeta>;
      const meta: LinkMeta = {
        title: typeof data.title === 'string' && data.title.trim() ? data.title.trim() : null,
        hostname:
          typeof data.hostname === 'string' && data.hostname.trim()
            ? data.hostname.trim()
            : getFallbackMeta(url).hostname,
      };
      clientCache.set(url, meta);
      return meta;
    })
    .catch(() => getFallbackMeta(url))
    .finally(() => {
      inflight.delete(url);
    });

  inflight.set(url, promise);
  return promise;
}

export function ChatLink({ url }: { url: string }) {
  const [meta, setMeta] = useState<LinkMeta>(() => clientCache.get(url) ?? getFallbackMeta(url));

  useEffect(() => {
    let active = true;
    if (clientCache.has(url)) {
      setMeta(clientCache.get(url)!);
      return;
    }
    loadLinkMeta(url).then((result) => {
      if (active) setMeta(result);
    });
    return () => {
      active = false;
    };
  }, [url]);

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="chat-link-card"
      title={url}
    >
      <span className="chat-link-title">
        <i className="bi bi-link-45deg" />
        <span>{meta.title || meta.hostname}</span>
      </span>
      <span className="chat-link-url">{url}</span>
    </a>
  );
}
