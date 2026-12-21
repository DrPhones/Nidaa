const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Plain HTTP is redirected to HTTPS before the app runs, so a login code or a
 * session cookie never travels unencrypted (HSTS then keeps browsers on HTTPS).
 * Local previews over http://localhost are left alone. 308 keeps the method and
 * body, so a form posted over HTTP is not silently turned into a GET.
 */
export function httpsRedirect(request: Request): Response | null {
  const url = new URL(request.url);
  if (url.protocol !== "http:" || LOCAL_HOSTS.has(url.hostname)) return null;
  url.protocol = "https:";
  return Response.redirect(url.toString(), 308);
}
