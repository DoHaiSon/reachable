"""Unit tests for tools/fetch_icons.py. No network.

Run with ``python3 -m unittest discover -s tools/tests``.
"""

import json
import os
import struct
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

import fetch_icons as fi  # noqa: E402


def png_bytes(width, height):
    """Build the first bytes of a PNG file.

    Parameters
    ----------
    width
        Image width in pixels.
    height
        Image height in pixels.

    Returns
    -------
    PNG signature and IHDR chunk.
    """
    return b"\x89PNG\r\n\x1a\n" + struct.pack(">I", 13) + b"IHDR" + struct.pack(">II", width, height) + b"\x08\x06\x00\x00\x00"


def ico_bytes(edges, embedded_png=None):
    """Build a minimal ICO file.

    Parameters
    ----------
    edges
        Edge of each directory entry, 256 is stored as 0.
    embedded_png
        Optional PNG edge stored as the data of the last entry.

    Returns
    -------
    ICO bytes.
    """
    header = b"\x00\x00\x01\x00" + struct.pack("<H", len(edges))
    entries = b""
    data = b""
    offset = 6 + 16 * len(edges)
    for index, edge in enumerate(edges):
        stored = 0 if edge == 256 else edge
        chunk = png_bytes(embedded_png, embedded_png) if embedded_png and index == len(edges) - 1 else b"\x00" * 40
        entries += bytes([stored, stored, 0, 0]) + struct.pack("<HHII", 1, 32, len(chunk), offset + len(data))
        data += chunk
    return header + entries + data


class FakeClient:
    """Stand-in for PoliteClient that serves bytes from a dictionary.

    Parameters
    ----------
    pages
        Mapping from URL to body bytes. Missing URLs raise a 404 FetchError.
    """

    def __init__(self, pages):
        self.pages = pages
        self.calls = []

    def get(self, url, limit, check_robots=True):
        """Return a stored body.

        Parameters
        ----------
        url
            Requested URL.
        limit
            Ignored.
        check_robots
            Ignored.

        Returns
        -------
        Tuple of URL, status, content type and body.
        """
        self.calls.append(url)
        if url not in self.pages:
            raise fi.FetchError("http_404", url)
        return url, 200, "", self.pages[url]


class ParseTests(unittest.TestCase):
    """Parsing of attributes, pages and manifests."""

    def test_parse_sizes(self):
        """Largest edge, any, and empty values."""
        self.assertEqual(fi.parse_sizes("16x16 32x32 180X180"), 180)
        self.assertEqual(fi.parse_sizes("any"), 10_000)
        self.assertEqual(fi.parse_sizes(""), 0)

    def test_candidate_order(self):
        """SVG first, then apple-touch-icon by size, then raster icons and favicon.ico."""
        html = """<html><head><base href="/app/">
        <link rel="icon" href="fav-32.png" sizes="32x32">
        <link rel="apple-touch-icon" href="touch-120.png" sizes="120x120">
        <link rel="apple-touch-icon" href="touch-180.png" sizes="180x180">
        <link rel="mask-icon" href="mask.svg" color="#000">
        <link rel="manifest" href="site.webmanifest">
        <link rel="icon" href="data:image/png;base64,AAAA">
        </head></html>"""
        candidates, manifest = fi.find_candidates(html, "https://example.com/start")
        urls = [c["url"] for c in candidates]
        self.assertEqual(urls, [
            "https://example.com/app/mask.svg",
            "https://example.com/app/touch-180.png",
            "https://example.com/app/touch-120.png",
            "https://example.com/app/fav-32.png",
            "https://example.com/favicon.ico",
        ])
        self.assertEqual(manifest, "https://example.com/app/site.webmanifest")

    def test_svg_icon_by_type(self):
        """An icon link with an SVG type counts as step 1."""
        html = '<link rel="shortcut icon" type="image/svg+xml" href="/i">'
        candidates, _ = fi.find_candidates(html, "https://a.test/")
        self.assertEqual(candidates[0]["step"], 1)

    def test_manifest_candidates(self):
        """Largest first, monochrome skipped, relative paths resolved, bad JSON ignored."""
        text = json.dumps({"icons": [
            {"src": "i-192.png", "sizes": "192x192"},
            {"src": "i-512.png", "sizes": "512x512"},
            {"src": "mono.png", "sizes": "1024x1024", "purpose": "monochrome"},
        ]})
        found = fi.manifest_candidates(text, "https://a.test/m/manifest.json")
        self.assertEqual([f["url"] for f in found], ["https://a.test/m/i-512.png", "https://a.test/m/i-192.png"])
        self.assertEqual(fi.manifest_candidates("not json", "https://a.test/"), [])


class ImageTests(unittest.TestCase):
    """Format detection and size checks."""

    def test_png(self):
        """PNG edge is the smaller side."""
        self.assertEqual(fi.image_info(png_bytes(180, 160)), ("png", 160))

    def test_ico_largest_entry(self):
        """ICO uses the largest entry and reads embedded PNG headers."""
        self.assertEqual(fi.image_info(ico_bytes([16, 32, 48])), ("ico", 48))
        self.assertEqual(fi.image_info(ico_bytes([16, 256])), ("ico", 256))
        self.assertEqual(fi.image_info(ico_bytes([16, 256], embedded_png=128)), ("ico", 128))

    def test_gif_webp_jpeg(self):
        """GIF, WebP (VP8X) and JPEG headers."""
        self.assertEqual(fi.image_info(b"GIF89a" + struct.pack("<HH", 64, 70)), ("gif", 64))
        vp8x = b"RIFF" + b"\x00" * 4 + b"WEBP" + b"VP8X" + b"\x00" * 8 + (199).to_bytes(3, "little") + (99).to_bytes(3, "little")
        self.assertEqual(fi.image_info(vp8x), ("webp", 100))
        jpeg = b"\xff\xd8\xff\xe0" + struct.pack(">H", 4) + b"\x00\x00" + b"\xff\xc0" + struct.pack(">HBHH", 11, 8, 96, 128) + b"\x00" * 6
        self.assertEqual(fi.image_info(jpeg), ("jpeg", 96))

    def test_svg_and_unknown(self):
        """SVG is scalable, HTML is not an image."""
        self.assertEqual(fi.image_info(b'<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"/>'), ("svg", None))
        self.assertEqual(fi.image_info(b"<!doctype html><html>"), (None, 0))

    def test_usable(self):
        """SVG always, raster from 64 px."""
        self.assertTrue(fi.is_usable("svg", None))
        self.assertTrue(fi.is_usable("png", 64))
        self.assertFalse(fi.is_usable("ico", 48))
        self.assertFalse(fi.is_usable(None, 0))

    def test_svg_safety(self):
        """Scripts, handlers and external references need clean-up."""
        self.assertTrue(fi.svg_is_safe(b'<svg><use href="#a"/></svg>'))
        self.assertFalse(fi.svg_is_safe(b"<svg><script>x()</script></svg>"))
        self.assertFalse(fi.svg_is_safe(b'<svg onload="x()"></svg>'))
        self.assertFalse(fi.svg_is_safe(b'<svg><image href="https://evil.test/a.png"/></svg>'))

    def test_challenge(self):
        """Bot checks need a blocking status and a marker."""
        self.assertTrue(fi.looks_like_challenge(403, b"<div id=cf-chl-widget>"))
        self.assertFalse(fi.looks_like_challenge(200, b"cf-chl"))
        self.assertFalse(fi.looks_like_challenge(403, b"Forbidden"))


class FlowTests(unittest.TestCase):
    """End-to-end flow with a fake client."""

    def test_falls_through_to_manifest(self):
        """A small apple-touch-icon is skipped, the manifest icon wins before favicon.ico."""
        pages = {
            "https://s.test/": b'<link rel="apple-touch-icon" href="/t.png"><link rel="manifest" href="/m.json">',
            "https://s.test/t.png": png_bytes(57, 57),
            "https://s.test/m.json": json.dumps({"icons": [{"src": "/big.png", "sizes": "512x512"}]}).encode(),
            "https://s.test/big.png": png_bytes(512, 512),
            "https://s.test/favicon.ico": ico_bytes([16]),
        }
        client = FakeClient(pages)
        result = fi.fetch_service_icon(client, "https://s.test/")
        self.assertEqual((result["status"], result["step"], result["edge"]), ("ok", 3, 512))
        self.assertNotIn("https://s.test/favicon.ico", client.calls)

    def test_too_small_and_no_icon(self):
        """Only a tiny favicon gives too_small, nothing gives no_icon, a dead page keeps its reason."""
        small = FakeClient({"https://s.test/": b"<html></html>", "https://s.test/favicon.ico": ico_bytes([32])})
        self.assertEqual(fi.fetch_service_icon(small, "https://s.test/")["status"], "too_small")
        empty = FakeClient({"https://s.test/": b"<html></html>"})
        self.assertEqual(fi.fetch_service_icon(empty, "https://s.test/")["status"], "no_icon")
        dead = FakeClient({})
        self.assertEqual(fi.fetch_service_icon(dead, "https://s.test/")["status"], "http_404")

    def test_summary(self):
        """Shares and counts by status, step and category."""
        services = [
            {"status": "ok", "step": 2, "category": "a"},
            {"status": "ok", "step": 1, "category": "a"},
            {"status": "too_small", "step": 4, "category": "b"},
            {"status": "bot_check", "step": None, "category": "b"},
        ]
        summary = fi.summarize(services)
        self.assertEqual(summary["usable_share"], 0.5)
        self.assertEqual(summary["by_step"], {"2": 1, "1": 1})
        self.assertEqual(summary["by_category"]["b"], {"total": 2, "ok": 0})

    def test_fallback_google_and_duckduckgo(self):
        """Blocked or missing pages fall back to Google 64px PNG and then DuckDuckGo >= 32px."""
        blocked = FakeClient({
            "https://www.google.com/s2/favicons?domain=blocked.test&sz=64": png_bytes(64, 64),
        })
        res = fi.fetch_service_icon(blocked, "https://blocked.test/", fallback=True)
        self.assertEqual((res["status"], res["step"], res["format"], res["edge"]),
                         ("ok", "fallback_google", "png", 64))

        ddg_only = FakeClient({
            "https://www.google.com/s2/favicons?domain=smallg.test&sz=64": png_bytes(16, 16),
            "https://icons.duckduckgo.com/ip3/smallg.test.ico": ico_bytes([32]),
        })
        res2 = fi.fetch_service_icon(ddg_only, "https://smallg.test/", fallback=True)
        self.assertEqual((res2["status"], res2["step"], res2["format"], res2["edge"]),
                         ("ok", "fallback_ddg", "ico", 32))

        parent_fb = FakeClient({
            "https://www.google.com/s2/favicons?domain=sub.example.test&sz=64": png_bytes(16, 16),
            "https://www.google.com/s2/favicons?domain=example.test&sz=64": png_bytes(64, 64),
        })
        res3 = fi.fetch_service_icon(parent_fb, "https://sub.example.test/", fallback=True)
        self.assertEqual((res3["status"], res3["step"], res3["edge"]), ("ok", "fallback_google", 64))
        self.assertEqual(list(fi._fallback_hosts("dichvucong.gov.vn")), ["dichvucong.gov.vn"])
        self.assertEqual(list(fi._fallback_hosts("thuedientu.gdt.gov.vn")), ["thuedientu.gdt.gov.vn", "gdt.gov.vn"])

    def test_rejects_unsafe_svg_and_oversized_raster(self):
        """Unsafe SVGs and >max_save_bytes icons are skipped in favor of smaller/fallback icons."""
        pages = {
            "https://s.test/": (
                b'<link rel="icon" type="image/svg+xml" href="/bad.svg">'
                b'<link rel="apple-touch-icon" href="/huge.png">'
                b'<link rel="icon" href="/good.png">'
            ),
            "https://s.test/bad.svg": b'<svg onload="alert(1)"></svg>',
            "https://s.test/huge.png": png_bytes(512, 512) + b"\x00" * 160_000,
            "https://s.test/good.png": png_bytes(64, 64),
        }
        res = fi.fetch_service_icon(FakeClient(pages), "https://s.test/", fallback=True)
        self.assertEqual((res["status"], res["step"], res["icon_url"]),
                         ("ok", 4, "https://s.test/good.png"))

    def test_concurrent_run_saves_icons(self):
        """run() with workers > 1 saves icons and preserves service order."""
        import io
        import tempfile
        pages = {
            "https://a.test/": b'<link rel="icon" type="image/svg+xml" href="/a.svg">',
            "https://a.test/a.svg": b'<svg xmlns="http://www.w3.org/2000/svg"/>',
            "https://www.google.com/s2/favicons?domain=b.test&sz=64": png_bytes(64, 64),
        }
        rows = [
            {"id": "svc-a", "name": "A", "category": "dev", "homepage": "https://a.test/"},
            {"id": "svc-b", "name": "B", "category": "dev", "homepage": "https://b.test/"},
        ]
        with tempfile.TemporaryDirectory() as tmp:
            report = fi.run(rows, FakeClient(pages), save_dir=tmp, log=io.StringIO(), workers=2, fallback=True)
            self.assertEqual([s["id"] for s in report["services"]], ["svc-a", "svc-b"])
            self.assertEqual(report["summary"]["usable"], 2)
            self.assertTrue(os.path.isfile(os.path.join(tmp, "svc-a.svg")))
            self.assertTrue(os.path.isfile(os.path.join(tmp, "svc-b.png")))

    def test_load_services_csv_and_yaml(self):
        """load_services reads both CSV and YAML registries."""
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            csv_path = os.path.join(tmp, "s.csv")
            with open(csv_path, "w", encoding="utf-8") as handle:
                handle.write("id,name,category,homepage\nfb,Facebook,social,https://facebook.com/\n")
            self.assertEqual(fi.load_services(csv_path)[0]["id"], "fb")
            try:
                import yaml  # noqa: F401
            except ImportError:
                return
            yaml_path = os.path.join(tmp, "s.yaml")
            with open(yaml_path, "w", encoding="utf-8") as handle:
                handle.write("services:\n  - {id: fb, name: Facebook, category: social, homepage: 'https://facebook.com/'}\n")
            self.assertEqual(fi.load_services(yaml_path)[0]["id"], "fb")


class PoliteClientTests(unittest.TestCase):
    """Robots handling without network."""

    def test_robots_disallow(self):
        """A disallowed path raises a robots FetchError before any page request."""
        client = fi.PoliteClient(delay=0)
        rules = fi.urllib.robotparser.RobotFileParser()
        rules.parse(["User-agent: *", "Disallow: /"])
        client.robots["https://r.test"] = rules
        with self.assertRaises(fi.FetchError) as caught:
            client.get("https://r.test/page", 100)
        self.assertEqual(caught.exception.reason, "robots")

    def test_bad_scheme(self):
        """Only http and https are fetched."""
        with self.assertRaises(fi.FetchError):
            fi.PoliteClient(delay=0).get("file:///etc/passwd", 100)


if __name__ == "__main__":
    unittest.main()
