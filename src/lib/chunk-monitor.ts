// A diagnostic HEAD records the asset and response status in Cloud Run request logs.
// Never forward the original query, page URL, cookies or exception text.
export function chunkPath(value: string, origin: string): string | null {
  try {
    const url = new URL(value, origin);
    return url.origin === origin &&
      /^\/_next\/static\/chunks\/[\w.-]+\.(js|css)$/.test(url.pathname)
      ? url.pathname
      : null;
  } catch {
    return null;
  }
}

export function observeChunks() {
  let checked = false;
  async function check(value: string) {
    if (checked || !navigator.onLine) return;
    const path = chunkPath(value, location.origin);
    if (!path) return;
    checked = true;
    try {
      await fetch(path + '?diagnostic=chunk-load', {
        method: 'HEAD',
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
      });
    } catch {
      // Network failures and blocked storage must never trigger navigation.
    }
  }

  function inspect(error: unknown) {
    if (
      !(error instanceof Error) ||
      !/ChunkLoadError|Loading (CSS )?chunk|dynamically imported module/i.test(
        error.name + ' ' + error.message,
      )
    )
      return;
    const url = error.message.match(/https?:\/\/[^\s)'"<>]+/)?.[0];
    if (url) void check(url);
  }
  window.addEventListener(
    'error',
    (event) => {
      const target = event.target;
      if (target instanceof HTMLScriptElement) void check(target.src);
      else if (target instanceof HTMLLinkElement && target.rel === 'stylesheet')
        void check(target.href);
      else inspect(event.error);
    },
    true,
  );
  window.addEventListener('unhandledrejection', (event) => inspect(event.reason));
}
