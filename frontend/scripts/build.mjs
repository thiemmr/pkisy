import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, loadEnv } from "vite";
import { validateSiteUrl } from "./seo-config.mjs";

const frontend = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const root = resolve(frontend, "..");
process.chdir(frontend);
const local = process.argv.includes("--local");
const catalogOnly = process.argv.includes("--catalog-only");
// Only this public setting is used. Never pass the server environment to Vite.
const siteUrl =
  local || catalogOnly
    ? ""
    : validateSiteUrl(
        process.env.PUBLIC_SITE_URL ??
          loadEnv("", root, "PUBLIC_SITE_URL").PUBLIC_SITE_URL,
      );
const python =
  process.env.PYTHON ||
  [
    resolve(root, ".venv/Scripts/python.exe"),
    resolve(root, ".venv/bin/python"),
  ].find(existsSync) ||
  "python3";
const catalog = JSON.parse(
  process.env.PIKSY_CATALOG_FILE
    ? readFileSync(process.env.PIKSY_CATALOG_FILE, "utf8")
    : execFileSync(python, [resolve(root, "scripts/export_game_modes.py")], {
        encoding: "utf8",
        env: { ...process.env, PYTHON_DOTENV_DISABLED: "1" },
      }),
);
if (
  !Array.isArray(catalog.modes) ||
  !catalog.modes.length ||
  new Set(catalog.modes.map((mode) => mode.id)).size !== catalog.modes.length ||
  catalog.modes.some(
    (mode) => !mode.id || !mode.names?.en || !mode.descriptions?.en,
  )
) {
  throw new Error(
    "Public catalog must contain unique modes with English names and descriptions",
  );
}
mkdirSync("src/generated", { recursive: true });
writeFileSync(
  "src/generated/catalog.json",
  JSON.stringify(catalog, null, 2) + "\n",
);
if (!catalogOnly) {
  execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-b"], {
    stdio: "inherit",
  });
  const define = { __PUBLIC_SITE_URL__: JSON.stringify(siteUrl) };
  try {
    await build({ define });
    await build({
      define,
      build: {
        ssr: "src/entry-server.tsx",
        outDir: ".prerender",
        emptyOutDir: true,
      },
    });
    const { renderHome, blogTemplates } = await import(
      pathToFileURL(resolve(".prerender/entry-server.js"))
    );
    const markup = renderHome();
    for (const mode of catalog.modes) {
      if (!markup.includes(`data-mode="${mode.id}"`))
        throw new Error(`Missing rendered mode: ${mode.id}`);
    }
    const template = readFileSync("dist/index.html", "utf8");
    if (!template.includes('<div id="root"></div>'))
      throw new Error("Missing HTML root placeholder");
    const html = template
      .replace(
        "</head>",
        (siteUrl
          ? `<link rel="canonical" href="${siteUrl}/" />\n`
          : '<meta name="robots" content="noindex" />\n') + "</head>",
      )
      .replace(
        '<div id="root"></div>',
        `<div id="root" data-prerendered="home">${markup}</div>`,
      );
    writeFileSync("dist/home.html", html);
    writeFileSync(
      "dist/price.html",
      template.replace(
        '<div id="root"></div>',
        `<div id="root" data-prerendered="price">${renderHome("/price")}</div>`,
      ),
    );
    const defaultTitle = template.match(/<title>(.*?)<\/title>/s)[1];
    const defaultDescription = template.match(
      /name="description"\s+content="([^"]*)"/s,
    )[1];
    // No database or live service at build time. Export component markup once;
    // FastAPI fills escaped public data on each request, without Node at runtime.
    const blog = blogTemplates();
    const blogShell = template
      .replace(/<title>.*?<\/title>/s, "<title>__PIKSY_META_TITLE__</title>")
      .replace(
        /(<meta\s+name="description"\s+content=")[^"]*("\s*\/?>)/s,
        "$1__PIKSY_META_DESCRIPTION__$2",
      )
      .replace("</head>", "__PIKSY_META__</head>")
      .replace(
        '<div id="root"></div>',
        '<div id="root" data-prerendered="blog">__PIKSY_MARKUP__</div><script type="application/json" id="blog-data">__PIKSY_DATA__</script>',
      );
    if (
      !blogShell.includes("__PIKSY_META_DESCRIPTION__") ||
      !blog.index.includes("__PIKSY_CARDS__") ||
      !blog.articles.yellow.includes("__PIKSY_SECTIONS__")
    )
      throw new Error("Invalid blog render templates");
    writeFileSync(
      "dist/blog-templates.json",
      JSON.stringify({
        ...blog,
        shell: blogShell,
        siteUrl,
        defaultTitle,
        defaultDescription,
      }),
    );
    writeFileSync(
      "dist/sitemap.xml",
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
        (siteUrl ? `<url><loc>${siteUrl}/</loc></url>` : "") +
        "</urlset>\n",
    );
    writeFileSync(
      "dist/robots.txt",
      "User-agent: *\nAllow: /\n" +
        (siteUrl ? `Sitemap: ${siteUrl}/sitemap.xml\n` : ""),
    );
    console.log(
      `Prerendered English homepage and SEO files (${siteUrl || "local preview; no canonical"}).`,
    );
  } catch (error) {
    // Never leave a partially built deployment that could silently serve a SPA.
    rmSync("dist", { recursive: true, force: true });
    throw error;
  } finally {
    rmSync(".prerender", { recursive: true, force: true });
  }
}
