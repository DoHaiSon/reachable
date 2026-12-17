/**
 * A small registry in the shape of public/registry/registry.json (contracts,
 * plan section 4.1), for the fake engine and the UI tests. Names, homepages
 * and the order inside each category follow plan section 17. Hosts are only
 * labels here: the fake engine never sends a request.
 */

import { CATEGORY_IDS } from "./categories.js";

export { CATEGORY_IDS };

// [id, name, owner, homepage, planes beyond web, geo_restricted]
const TABLE = {
  social: [
    ["facebook", "Facebook", "meta", "https://www.facebook.com/", "auth"],
    ["instagram", "Instagram", "meta", "https://www.instagram.com/", "api"],
    ["tiktok", "TikTok", "bytedance", "https://www.tiktok.com/", "data"],
    ["linkedin", "LinkedIn", "microsoft", "https://www.linkedin.com/", ""],
    ["x", "X", "x", "https://x.com/", "api"],
    ["discord", "Discord", "discord", "https://discord.com/", "realtime"],
    ["reddit", "Reddit", "reddit", "https://www.reddit.com/", ""],
  ],
  messaging: [
    ["whatsapp", "WhatsApp", "meta", "https://www.whatsapp.com/", "realtime"],
    ["telegram", "Telegram", "telegram", "https://telegram.org/", "realtime"],
    ["viber", "Viber", "rakuten", "https://www.viber.com/", ""],
    ["signal", "Signal", "signal", "https://signal.org/", "realtime"],
    ["zalo", "Zalo", "vng", "https://zalo.me/", "auth"],
  ],
  ai: [
    ["chatgpt", "ChatGPT", "openai", "https://chatgpt.com/", "api"],
    ["claude", "Claude", "anthropic", "https://claude.ai/", "api"],
    ["perplexity", "Perplexity", "perplexity", "https://www.perplexity.ai/", ""],
    ["gemini", "Gemini", "google", "https://gemini.google.com/", "api"],
    ["copilot", "Copilot", "microsoft", "https://copilot.microsoft.com/", ""],
  ],
  video: [
    ["youtube", "YouTube", "google", "https://www.youtube.com/", "data"],
    ["netflix", "Netflix", "netflix", "https://www.netflix.com/", "data"],
    ["twitch", "Twitch", "amazon", "https://www.twitch.tv/", "realtime"],
    ["disney", "Disney Plus", "disney", "https://www.disneyplus.com/", ""],
  ],
  shopping: [
    ["amazon", "Amazon", "amazon", "https://www.amazon.com/", ""],
    ["shopee", "Shopee", "sea", "https://shopee.vn/", "api"],
    ["aliexpress", "AliExpress", "alibaba", "https://www.aliexpress.com/", ""],
    ["lazada", "Lazada", "alibaba", "https://www.lazada.vn/", ""],
  ],
  games: [
    ["roblox", "Roblox", "roblox", "https://www.roblox.com/", "auth"],
    ["playstation", "PlayStation", "sony", "https://www.playstation.com/", "auth"],
    ["xbox", "Xbox", "microsoft", "https://www.xbox.com/", "auth"],
    ["epic", "Epic Games", "epic", "https://www.epicgames.com/", "data"],
    ["steam", "Steam", "valve", "https://store.steampowered.com/", "data"],
    ["garena", "Garena", "sea", "https://www.garena.vn/", ""],
  ],
  finance: [
    ["paypal", "PayPal", "paypal", "https://www.paypal.com/", "auth"],
    ["stripe", "Stripe", "stripe", "https://stripe.com/", "api"],
    ["wise", "Wise", "wise", "https://wise.com/", ""],
  ],
  crypto: [
    ["binance", "Binance", "binance", "https://www.binance.com/", "api"],
    ["coinbase", "Coinbase", "coinbase", "https://www.coinbase.com/", "api"],
    ["okx", "OKX", "okx", "https://www.okx.com/", ""],
  ],
  news: [
    ["bbc", "BBC", "bbc", "https://www.bbc.com/", ""],
    ["cnn", "CNN", "wbd", "https://www.cnn.com/", ""],
    ["vnexpress", "VnExpress", "fpt", "https://vnexpress.net/", ""],
  ],
  search: [
    ["google", "Google Search", "google", "https://www.google.com/", ""],
    ["bing", "Bing", "microsoft", "https://www.bing.com/", ""],
    ["wikipedia", "Wikipedia", "wikimedia", "https://www.wikipedia.org/", ""],
  ],
  office: [
    ["gmail", "Gmail", "google", "https://mail.google.com/", "auth"],
    ["outlook", "Outlook", "microsoft", "https://outlook.live.com/", "auth"],
    ["notion", "Notion", "notion", "https://www.notion.so/", "api"],
  ],
  storage: [
    ["gdrive", "Google Drive", "google", "https://drive.google.com/", "data"],
    ["onedrive", "OneDrive", "microsoft", "https://onedrive.live.com/", "data"],
    ["dropbox", "Dropbox", "dropbox", "https://www.dropbox.com/", "data"],
    ["mega", "MEGA", "mega", "https://mega.io/", "data"],
  ],
  dev: [
    ["aws", "AWS", "amazon", "https://aws.amazon.com/", "api"],
    ["github", "GitHub", "microsoft", "https://github.com/", "api"],
    ["stackoverflow", "Stack Overflow", "stackexchange", "https://stackoverflow.com/", ""],
    ["npm", "npm", "microsoft", "https://www.npmjs.com/", "data"],
    ["pypi", "PyPI", "psf", "https://pypi.org/", "data"],
  ],
  academic: [
    ["scholar", "Google Scholar", "google", "https://scholar.google.com/", ""],
    ["ieee", "IEEE Xplore", "ieee", "https://ieeexplore.ieee.org/", ""],
    ["arxiv", "arXiv", "cornell", "https://arxiv.org/", "data"],
    ["overleaf", "Overleaf", "digital-science", "https://www.overleaf.com/", "realtime"],
  ],
  music: [
    ["spotify", "Spotify", "spotify", "https://open.spotify.com/", "data"],
    ["applemusic", "Apple Music", "apple", "https://music.apple.com/", ""],
    ["soundcloud", "SoundCloud", "soundcloud", "https://soundcloud.com/", "data"],
  ],
  meetings: [
    ["zoom", "Zoom", "zoom", "https://zoom.us/", "realtime"],
    ["meet", "Google Meet", "google", "https://meet.google.com/", "realtime"],
    ["teams", "Microsoft Teams", "microsoft", "https://teams.microsoft.com/", "realtime"],
  ],
  remote: [
    ["teamviewer", "TeamViewer", "teamviewer", "https://www.teamviewer.com/", "realtime"],
    ["anydesk", "AnyDesk", "anydesk", "https://anydesk.com/", "realtime"],
    ["screenconnect", "ScreenConnect", "connectwise", "https://www.screenconnect.com/", "realtime"],
    ["tailscale", "Tailscale", "tailscale", "https://tailscale.com/", "auth"],
  ],
  vn_public: [
    ["vneid", "VNeID", "bca", "https://vneid.gov.vn/", "auth", "VN"],
    ["dvcqg", "Cổng dịch vụ công", "vpcp", "https://dichvucong.gov.vn/", "auth", "VN"],
    ["thue", "Thuế điện tử", "gdt", "https://thuedientu.gdt.gov.vn/", "auth", "VN"],
  ],
};

/**
 * Build the sample registry.
 *
 * Returns
 * -------
 * Object with version, generated_at, categories, services, hosts and
 * capabilities, as the contracts describe.
 */
export function sampleRegistry() {
  const services = [];
  const hosts = [];
  for (const category of CATEGORY_IDS) {
    TABLE[category].forEach(([id, name, owner, homepage, extra, geo], index) => {
      services.push({
        id, name, category, owner, popularity_rank: index + 1, homepage,
        geo_restricted: geo || null, icon: { source: "monogram" },
      });
      const base = new URL(homepage).hostname;
      hosts.push({ host: base, service: id, plane: "web", role: "primary", sample_ok: true, path: "/" });
      if (extra) hosts.push({ host: `${extra}.${base.replace(/^www\./, "")}`, service: id, plane: extra, role: extra === "data" ? "cdn" : "api", sample_ok: true, path: "/" });
    });
  }
  return {
    version: 0,
    generated_at: "2026-12-17T00:00:00Z",
    categories: CATEGORY_IDS.map((id, order) => ({ id, order })),
    services,
    hosts,
    capabilities: [],
  };
}
