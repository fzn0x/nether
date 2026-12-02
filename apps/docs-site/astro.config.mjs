// @ts-check
import starlight from "@astrojs/starlight";
import { defineConfig } from "astro/config";

export default defineConfig({
  site: "https://fzn0x.github.io",
  base: "/nether",
  // Pages merged into others, so old links still land.
  redirects: {
    "/folders": "/nether/vaults/",
    "/markdown": "/nether/writing/",
    "/graph": "/nether/links/",
    "/import": "/nether/search/",
    "/export": "/nether/search/",
    "/properties": "/nether/databases/",
    "/queries": "/nether/databases/",
    "/buttons": "/nether/databases/",
    "/keyboard": "/nether/appearance/",
    "/high-availability": "/nether/kubernetes/",
    "/upgrades": "/nether/self-hosting/",
    "/roles": "/nether/admin/",
    "/roadmap": "/nether/introduction/",
  },
  integrations: [
    starlight({
      title: "Nether",
      description:
        "Local-first Markdown notes with databases and collaboration, on a server you control.",
      logo: { src: "./src/assets/mark.svg" },
      favicon: "/favicon.svg",
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/fzn0x/nether" }],
      editLink: { baseUrl: "https://github.com/fzn0x/nether/edit/main/apps/docs-site/" },
      customCss: ["./src/styles/theme.css"],
      sidebar: [
        { label: "Get started", items: ["introduction", "install"] },
        {
          label: "Use Nether",
          items: [
            "vaults",
            "writing",
            "links",
            "search",
            "databases",
            "formulas",
            "templates",
            "canvas",
            "pdfs",
            "ai",
            "appearance",
          ],
        },
        { label: "Share and sync", items: ["servers", "publishing", "integrations", "clipper"] },
        { label: "Run a server", items: ["self-hosting", "kubernetes", "admin"] },
        { label: "Developers", items: ["api", "plugins"] },
      ],
    }),
  ],
});
