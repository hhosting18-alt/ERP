// ERP integration: the path prefix Postiz is served under (NEXT_PUBLIC_BASE_PATH,
// "/social-media" for erp.zescorp.com/social-media, empty for a root install).
// Next adds it to <Link>, router.push and redirect() by itself; plain <img>,
// next/image src, <link> tags and window.location need it added by hand.
export const basePath = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '');

export function withBasePath<T extends string | undefined | null>(path: T): T {
  if (
    !basePath ||
    typeof path !== 'string' ||
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path === basePath ||
    path.startsWith(basePath + '/')
  ) {
    return path;
  }
  return (basePath + path) as T;
}
