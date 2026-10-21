export function validateSiteUrl(value) {
  const message =
    "Set PUBLIC_SITE_URL to the confirmed production HTTPS origin (no path, query or test domain). Use npm run build:local for a local preview.";
  if (!value) throw new Error(message);
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(message);
  }
  const host = url.hostname;
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !host.includes(".") ||
    /^[\d.]+$/.test(host) ||
    host.includes(":") ||
    /(^|\.)(localhost|local|test|invalid|example|internal)$/.test(host) ||
    /(^|\.)example\.(com|org|net)$/.test(host) ||
    /(^|\.)(trycloudflare\.com|ngrok(-free)?\.(app|io))$/.test(host)
  ) {
    throw new Error(message);
  }
  return url.origin;
}
