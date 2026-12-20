"""Find and download the official icon of each service from its homepage.

Prototype for plan section 11.5 (spike S12). Standard library only.

Order of candidates:
1. SVG ``<link rel="icon" type="image/svg+xml">`` or ``<link rel="mask-icon">``
2. ``apple-touch-icon``, largest first
3. largest icon in the web app manifest
4. other ``<link rel="icon">`` raster icons and ``/favicon.ico``, largest first

An icon is usable when it is SVG or at least ``MIN_SIZE`` pixels wide.

Usage::

    python3 tools/fetch_icons.py services.csv --report report.json [--save DIR]

The CSV needs the columns ``id``, ``name``, ``category``, ``homepage``.
"""

import argparse
import concurrent.futures
import csv
import json
import os
import re
import socket
import struct
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import urllib.robotparser
from html.parser import HTMLParser

USER_AGENT = "ReachableIconBot/0.1 (+https://github.com/DoHaiSon/reachable)"
MIN_SIZE = 64
FALLBACK_MIN_SIZE = 32
MAX_PAGE_BYTES = 1_500_000
MAX_ICON_BYTES = 2_000_000
MAX_SAVE_BYTES = 150_000
TIMEOUT = 15
HOST_DELAY = 1.0
ALLOWED_FORMATS = {"svg", "png", "ico", "webp", "jpeg"}
ICON_EXTENSIONS = ("svg", "png", "webp", "ico", "jpg")


class FetchError(Exception):
    """A download that failed with a known reason.

    Parameters
    ----------
    reason
        Short machine-readable reason, such as ``http_403`` or ``timeout``.
    detail
        Free text for the report.
    """

    def __init__(self, reason, detail=""):
        super().__init__(f"{reason}: {detail}")
        self.reason = reason
        self.detail = detail


class HeadLinkParser(HTMLParser):
    """Collect ``<link>`` tags and the ``<base href>`` of an HTML page.

    Attributes
    ----------
    links
        List of attribute dictionaries, one per ``<link>`` tag.
    base
        Value of ``<base href>``, or None.
    """

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links = []
        self.base = None

    def handle_starttag(self, tag, attrs):
        """Store link and base tags.

        Parameters
        ----------
        tag
            Lower-case tag name.
        attrs
            Attribute name and value pairs.
        """
        attributes = {name.lower(): (value or "") for name, value in attrs}
        if tag == "link":
            self.links.append(attributes)
        elif tag == "base" and self.base is None and attributes.get("href"):
            self.base = attributes["href"]


def parse_sizes(value):
    """Return the largest edge in a ``sizes`` attribute.

    Parameters
    ----------
    value
        Text such as ``"180x180"``, ``"16x16 32x32"`` or ``"any"``.

    Returns
    -------
    Largest edge in pixels, a very large number for ``any``, or 0 when unknown.
    """
    if not value:
        return 0
    if "any" in value.lower().split():
        return 10_000
    best = 0
    for width, height in re.findall(r"(\d+)\s*[xX]\s*(\d+)", value):
        best = max(best, min(int(width), int(height)))
    return best


def is_svg_reference(href, mime):
    """Tell whether a link points to an SVG file.

    Parameters
    ----------
    href
        Link target.
    mime
        Value of the ``type`` attribute.

    Returns
    -------
    True when the type or the path says SVG.
    """
    path = urllib.parse.urlsplit(href).path.lower()
    return "svg" in mime.lower() or path.endswith(".svg")


def find_candidates(html, page_url):
    """List icon candidates of a page in plan order.

    Parameters
    ----------
    html
        Page source as text.
    page_url
        Final URL of the page, used to resolve relative links.

    Returns
    -------
    Tuple of a candidate list and the manifest URL or None. Each candidate is a dictionary
    with ``url``, ``step`` (1, 2 or 4) and ``declared`` (declared edge in pixels).
    """
    parser = HeadLinkParser()
    try:
        parser.feed(html)
    except Exception:
        pass
    base = urllib.parse.urljoin(page_url, parser.base) if parser.base else page_url
    svg, touch, raster = [], [], []
    manifest = None
    for link in parser.links:
        rels = link.get("rel", "").lower().split()
        href = link.get("href", "").strip()
        if not href or href.startswith("data:"):
            continue
        url = urllib.parse.urljoin(base, href)
        declared = parse_sizes(link.get("sizes", ""))
        mime = link.get("type", "")
        if "manifest" in rels and manifest is None:
            manifest = url
        elif "mask-icon" in rels or ("icon" in rels and is_svg_reference(href, mime)):
            svg.append({"url": url, "step": 1, "declared": 10_000})
        elif "apple-touch-icon" in rels or "apple-touch-icon-precomposed" in rels:
            touch.append({"url": url, "step": 2, "declared": declared or 180})
        elif "icon" in rels:
            raster.append({"url": url, "step": 4, "declared": declared})
    origin = "{0.scheme}://{0.netloc}".format(urllib.parse.urlsplit(page_url))
    raster.append({"url": origin + "/favicon.ico", "step": 4, "declared": 0})
    touch.sort(key=lambda item: -item["declared"])
    raster.sort(key=lambda item: -item["declared"])
    ordered = []
    seen = set()
    for item in svg + touch + raster:
        if item["url"] not in seen:
            seen.add(item["url"])
            ordered.append(item)
    return ordered, manifest


def manifest_candidates(text, manifest_url):
    """List manifest icons, largest first.

    Parameters
    ----------
    text
        Manifest JSON as text.
    manifest_url
        URL of the manifest, used to resolve relative icon paths.

    Returns
    -------
    List of candidate dictionaries with ``step`` 3. Empty when the manifest is not valid.
    """
    try:
        data = json.loads(text)
    except ValueError:
        return []
    icons = data.get("icons") if isinstance(data, dict) else None
    if not isinstance(icons, list):
        return []
    found = []
    for icon in icons:
        if not isinstance(icon, dict) or not icon.get("src"):
            continue
        if "monochrome" in str(icon.get("purpose", "")):
            continue
        url = urllib.parse.urljoin(manifest_url, icon["src"])
        declared = parse_sizes(str(icon.get("sizes", "")))
        if is_svg_reference(icon["src"], str(icon.get("type", ""))):
            declared = 10_000
        found.append({"url": url, "step": 3, "declared": declared})
    found.sort(key=lambda item: -item["declared"])
    return found


def image_info(data):
    """Detect the format and the smaller edge of an image.

    Parameters
    ----------
    data
        Raw file bytes.

    Returns
    -------
    Tuple of format name (``png``, ``ico``, ``jpeg``, ``gif``, ``webp``, ``svg``) and edge in
    pixels. SVG has edge None because it scales. Unknown data gives ``(None, 0)``.
    """
    if data.startswith(b"\x89PNG\r\n\x1a\n") and len(data) >= 24:
        width, height = struct.unpack(">II", data[16:24])
        return "png", min(width, height)
    if data[:4] == b"\x00\x00\x01\x00" and len(data) >= 6:
        return "ico", ico_edge(data)
    if data[:3] == b"\xff\xd8\xff":
        return "jpeg", jpeg_edge(data)
    if data[:6] in (b"GIF87a", b"GIF89a") and len(data) >= 10:
        width, height = struct.unpack("<HH", data[6:10])
        return "gif", min(width, height)
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp", webp_edge(data)
    head = data[:4096].lstrip().lower()
    if head.startswith(b"\xef\xbb\xbf"):
        head = head[3:]
    if b"<svg" in head and (head.startswith(b"<svg") or head.startswith(b"<?xml") or head.startswith(b"<!--") or head.startswith(b"<!doctype svg")):
        return "svg", None
    return None, 0


def ico_edge(data):
    """Return the largest edge stored in an ICO file.

    Parameters
    ----------
    data
        Raw ICO bytes.

    Returns
    -------
    Largest edge in pixels, reading embedded PNG headers when present.
    """
    count = struct.unpack("<H", data[4:6])[0]
    best = 0
    for index in range(count):
        offset = 6 + index * 16
        if offset + 16 > len(data):
            break
        width, height = data[offset], data[offset + 1]
        width, height = width or 256, height or 256
        size, start = struct.unpack("<II", data[offset + 8:offset + 16])
        edge = min(width, height)
        chunk = data[start:start + 24]
        if chunk.startswith(b"\x89PNG") and len(chunk) >= 24:
            png_w, png_h = struct.unpack(">II", chunk[16:24])
            edge = min(png_w, png_h)
        best = max(best, edge)
    return best


def jpeg_edge(data):
    """Return the smaller edge of a JPEG image.

    Parameters
    ----------
    data
        Raw JPEG bytes.

    Returns
    -------
    Edge in pixels, or 0 when no frame header is found.
    """
    index = 2
    while index + 9 < len(data):
        if data[index] != 0xFF:
            index += 1
            continue
        marker = data[index + 1]
        if marker in (0xC0, 0xC1, 0xC2, 0xC3):
            height, width = struct.unpack(">HH", data[index + 5:index + 9])
            return min(width, height)
        length = struct.unpack(">H", data[index + 2:index + 4])[0]
        index += 2 + length
    return 0


def webp_edge(data):
    """Return the smaller edge of a WebP image.

    Parameters
    ----------
    data
        Raw WebP bytes.

    Returns
    -------
    Edge in pixels, or 0 when the chunk is not recognised.
    """
    chunk = data[12:16]
    if chunk == b"VP8 " and len(data) >= 30:
        width, height = struct.unpack("<HH", data[26:30])
        return min(width & 0x3FFF, height & 0x3FFF)
    if chunk == b"VP8L" and len(data) >= 25:
        bits = struct.unpack("<I", data[21:25])[0]
        return min((bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1)
    if chunk == b"VP8X" and len(data) >= 30:
        width = int.from_bytes(data[24:27], "little") + 1
        height = int.from_bytes(data[27:30], "little") + 1
        return min(width, height)
    return 0


def svg_is_safe(data):
    """Tell whether an SVG has no script and no external reference.

    Parameters
    ----------
    data
        Raw SVG bytes.

    Returns
    -------
    True when the file can be kept after the plan's clean-up step without losing the image.
    The prototype only checks; the build step will strip these parts.
    """
    text = data.decode("utf-8", "replace").lower()
    if ("<script" in text or "<foreignobject" in text or "javascript:" in text
            or re.search(r"\son[a-z]+\s*=", text)):
        return False
    for ref in re.findall(r"(?:xlink:)?href\s*=\s*[\"']([^\"']+)", text):
        if not ref.startswith("#") and not ref.startswith("data:"):
            return False
    return True


def is_usable(fmt, edge):
    """Tell whether an icon meets the plan's minimum.

    Parameters
    ----------
    fmt
        Format name from ``image_info``.
    edge
        Edge in pixels, None for SVG.

    Returns
    -------
    True for SVG and for raster icons of at least ``MIN_SIZE`` pixels.
    """
    if fmt == "svg":
        return True
    return fmt is not None and edge >= MIN_SIZE


def looks_like_challenge(status, body):
    """Tell whether a response is a bot check rather than the real page.

    Parameters
    ----------
    status
        HTTP status code.
    body
        Start of the response body as bytes.

    Returns
    -------
    True when the page carries a common bot-check marker.
    """
    text = body[:20000].lower()
    markers = (b"cf-chl", b"challenge-platform", b"captcha", b"are you a robot", b"verify you are human",
               b"px-captcha", b"_incapsula_", b"akamai bot")
    return status in (403, 429, 503) and any(marker in text for marker in markers)


class PoliteClient:
    """HTTP client that waits between requests to one host and honours robots.txt.

    Parameters
    ----------
    delay
        Seconds to wait between two requests to the same host.
    opener
        Optional ``urllib`` opener, used by tests.
    """

    def __init__(self, delay=HOST_DELAY, opener=None):
        self.delay = delay
        self.opener = opener or urllib.request.build_opener()
        self.last_hit = {}
        self.robots = {}
        self._lock = threading.Lock()
        self._host_locks = {}

    def _get_host_lock(self, key):
        with self._lock:
            lock = self._host_locks.get(key)
            if lock is None:
                lock = threading.Lock()
                self._host_locks[key] = lock
            return lock

    def _wait(self, host):
        """Sleep until the host may be asked again.

        Parameters
        ----------
        host
            Host name.
        """
        with self._get_host_lock(host):
            last = self.last_hit.get(host)
            if last is not None:
                pause = self.delay - (time.monotonic() - last)
                if pause > 0:
                    time.sleep(pause)
            self.last_hit[host] = time.monotonic()

    def get(self, url, limit, check_robots=True):
        """Download a URL.

        Parameters
        ----------
        url
            Absolute http or https URL.
        limit
            Maximum number of bytes to read.
        check_robots
            When true, refuse URLs that robots.txt disallows for this user agent.

        Returns
        -------
        Tuple of final URL, status, content type and body bytes.

        Raises
        ------
        FetchError
            On robots refusal, HTTP errors, timeouts and network failures.
        """
        parts = urllib.parse.urlsplit(url)
        if parts.scheme not in ("http", "https"):
            raise FetchError("bad_url", url)
        if check_robots and not self.allowed(url):
            raise FetchError("robots", url)
        self._wait(parts.netloc)
        request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
        try:
            with self.opener.open(request, timeout=TIMEOUT) as response:
                body = response.read(limit + 1)
                if len(body) > limit:
                    raise FetchError("too_large", url)
                return response.geturl(), response.status, response.headers.get("Content-Type", ""), body
        except urllib.error.HTTPError as error:
            body = error.read(20000) if hasattr(error, "read") else b""
            if looks_like_challenge(error.code, body):
                raise FetchError("bot_check", f"{error.code} {url}")
            raise FetchError(f"http_{error.code}", url)
        except urllib.error.URLError as error:
            text = str(error.reason)
            if "Tunnel connection failed" in text:
                raise FetchError("egress_blocked", text)
            if isinstance(error.reason, socket.timeout) or "timed out" in text:
                raise FetchError("timeout", url)
            if "CERTIFICATE" in text.upper() or "SSL" in text.upper():
                raise FetchError("tls", text)
            raise FetchError("network", text)
        except (socket.timeout, TimeoutError):
            raise FetchError("timeout", url)
        except (ConnectionError, OSError) as error:
            raise FetchError("network", str(error))

    def allowed(self, url):
        """Check robots.txt for a URL, once per host.

        Parameters
        ----------
        url
            Absolute URL.

        Returns
        -------
        True unless robots.txt disallows the URL. A missing or unreadable robots.txt allows all.
        """
        parts = urllib.parse.urlsplit(url)
        key = f"{parts.scheme}://{parts.netloc}"
        with self._get_host_lock(f"robots:{key}"):
            if key not in self.robots:
                rules = urllib.robotparser.RobotFileParser()
                try:
                    _, _, _, body = self.get(key + "/robots.txt", 500_000, check_robots=False)
                    rules.parse(body.decode("utf-8", "replace").splitlines())
                except FetchError as error:
                    if error.reason in ("egress_blocked",):
                        raise
                    rules.parse([])
                self.robots[key] = rules
            rules = self.robots[key]
        return rules.can_fetch(USER_AGENT, url)


def _fallback_hosts(host):
    """Yield ``host`` and, when it is a subdomain, its immediate parent domain."""
    yield host
    parts = host.split(".")
    if len(parts) >= 3:
        parent_parts = parts[1:]
        if len(parent_parts) >= 3 or parent_parts[0] not in ("co", "com", "org", "net", "edu", "gov", "ac", "mil"):
            yield ".".join(parent_parts)


def fetch_fallback_icon(client, homepage, max_save_bytes=MAX_SAVE_BYTES):
    """Fetch a fallback icon from public favicon services for a homepage host.

    Tries Google's favicon service first (64px) and falls back to DuckDuckGo's
    icon service, accepting SVGs or rasters of at least ``FALLBACK_MIN_SIZE`` px.

    Parameters
    ----------
    client
        A ``PoliteClient``.
    homepage
        Homepage URL whose hostname is queried.
    max_save_bytes
        Maximum accepted byte size for the icon file.

    Returns
    -------
    Candidate result dictionary when a valid fallback icon is found, else None.
    """
    host = urllib.parse.urlsplit(homepage).hostname
    if not host:
        return None
    for target_host in _fallback_hosts(host):
        encoded_host = urllib.parse.quote(target_host, safe="")
        sources = (
            ("fallback_google", f"https://www.google.com/s2/favicons?domain={encoded_host}&sz=64"),
            ("fallback_ddg", f"https://icons.duckduckgo.com/ip3/{encoded_host}.ico"),
        )
        for step_name, url in sources:
            try:
                _, _, _, data = client.get(url, MAX_ICON_BYTES, check_robots=False)
            except FetchError:
                continue
            if len(data) > max_save_bytes:
                continue
            fmt, edge = image_info(data)
            if fmt not in ALLOWED_FORMATS:
                continue
            if fmt == "svg" and not svg_is_safe(data):
                continue
            if fmt == "svg" or (edge is not None and edge >= FALLBACK_MIN_SIZE):
                return {"step": step_name, "format": fmt, "edge": edge, "icon_url": url, "data": data}
    return None


def fetch_service_icon(client, homepage, fallback=False, max_save_bytes=MAX_SAVE_BYTES):
    """Find the best official icon for one homepage.

    Parameters
    ----------
    client
        A ``PoliteClient``.
    homepage
        Homepage URL.
    fallback
        When true, fall back to Google/DuckDuckGo favicon services on failure or
        accept a >=32px fallback when the primary icon is missing or blocked.
    max_save_bytes
        Maximum icon size in bytes to accept.

    Returns
    -------
    Dictionary with ``final_url``, ``status`` (``ok`` or a failure reason), ``step``, ``format``,
    ``edge``, ``icon_url``, ``data`` (bytes or None) and ``tried`` (candidate count).
    """
    result = {"final_url": None, "status": None, "step": None, "format": None, "edge": None,
              "icon_url": None, "data": None, "tried": 0, "notes": []}
    best = None
    try:
        final_url, _, ctype, body = client.get(homepage, MAX_PAGE_BYTES)
        result["final_url"] = final_url
        if looks_like_challenge(403, body) and b"<link" not in body[:50000].lower():
            result["status"] = "bot_check"
        else:
            html = body.decode("utf-8", "replace")
            candidates, manifest = find_candidates(html, final_url)
            if manifest:
                try:
                    _, _, _, text = client.get(manifest, 500_000)
                    extra = manifest_candidates(text.decode("utf-8", "replace"), manifest)
                    position = next((i for i, c in enumerate(candidates) if c["step"] == 4), len(candidates))
                    candidates[position:position] = extra
                except FetchError as error:
                    result["notes"].append(f"manifest {error.reason}")
            for candidate in candidates:
                result["tried"] += 1
                try:
                    _, _, _, data = client.get(candidate["url"], MAX_ICON_BYTES)
                except FetchError as error:
                    result["notes"].append(f"step{candidate['step']} {error.reason}")
                    continue
                fmt, edge = image_info(data)
                if fmt is None:
                    result["notes"].append(f"step{candidate['step']} not_an_image")
                    continue
                if fmt not in ALLOWED_FORMATS:
                    result["notes"].append(f"step{candidate['step']} unsupported_format_{fmt}")
                    continue
                if fmt == "svg" and not svg_is_safe(data):
                    result["notes"].append(f"step{candidate['step']} svg_unsafe")
                    continue
                if len(data) > max_save_bytes:
                    result["notes"].append(f"step{candidate['step']} too_large_to_bundle")
                    continue
                found = {"step": candidate["step"], "format": fmt, "edge": edge, "icon_url": candidate["url"], "data": data}
                if is_usable(fmt, edge):
                    result.update(found)
                    result["status"] = "ok"
                    return result
                if best is None or (edge or 0) > (best["edge"] or 0):
                    best = found
            if best is not None:
                result.update(best)
                result["status"] = "too_small"
            else:
                result["status"] = "no_icon"
    except FetchError as error:
        result["status"] = error.reason
        result["notes"].append(error.detail)

    if fallback and result["status"] != "ok":
        fb = fetch_fallback_icon(client, homepage, max_save_bytes=max_save_bytes)
        if fb is not None:
            result.update(fb)
            result["status"] = "ok"
            result["notes"].append(f"fallback:{fb['step']}")
            return result
        if best is not None and (best["format"] == "svg" or (best["edge"] or 0) >= FALLBACK_MIN_SIZE):
            result.update(best)
            result["status"] = "ok"
            result["step"] = "fallback_primary"
            result["notes"].append("fallback:primary_small")
            return result
    return result


def load_services(path):
    """Load services from a CSV or YAML registry file.

    Parameters
    ----------
    path
        Path to a ``.csv``, ``.yaml``, or ``.yml`` file.

    Returns
    -------
    List of service dictionaries with ``id``, ``name``, ``category``, ``homepage``.
    """
    if path.lower().endswith((".yaml", ".yml")):
        import yaml
        with open(path, encoding="utf-8") as handle:
            data = yaml.safe_load(handle)
        return [
            {
                "id": svc["id"],
                "name": svc["name"],
                "category": svc["category"],
                "homepage": svc["homepage"],
            }
            for svc in (data.get("services") or [])
        ]
    with open(path, newline="", encoding="utf-8") as handle:
        return list(csv.DictReader(handle))


def _save_icon(save_dir, sid, fmt, data):
    """Write a validated icon to ``save_dir/<id>.<ext>``, replacing prior extensions."""
    os.makedirs(save_dir, exist_ok=True)
    extension = "jpg" if fmt == "jpeg" else fmt
    safe_id = os.path.basename(sid)
    for old_ext in ICON_EXTENSIONS:
        old_path = os.path.join(save_dir, f"{safe_id}.{old_ext}")
        if old_ext != extension and os.path.exists(old_path):
            os.remove(old_path)
    with open(os.path.join(save_dir, f"{safe_id}.{extension}"), "wb") as handle:
        handle.write(data)


def run(rows, client, save_dir=None, log=sys.stderr, workers=1, fallback=False):
    """Fetch icons for many services, optionally concurrently.

    Parameters
    ----------
    rows
        Iterable of dictionaries with ``id``, ``name``, ``category``, ``homepage``.
    client
        A ``PoliteClient``.
    save_dir
        Optional folder where usable icons are written.
    log
        Stream for progress lines.
    workers
        Number of concurrent worker threads.
    fallback
        Whether to fall back to public favicon services when primary fetch fails.

    Returns
    -------
    Report dictionary with ``services`` and ``summary``.
    """
    row_list = list(rows)
    log_lock = threading.Lock()
    save_lock = threading.Lock()

    def process(row):
        outcome = fetch_service_icon(client, row["homepage"], fallback=fallback)
        data = outcome.pop("data")
        should_save = outcome["status"] == "ok" or (not fallback and outcome["status"] == "too_small")
        if save_dir and data and should_save and outcome["format"] in ALLOWED_FORMATS:
            with save_lock:
                _save_icon(save_dir, row["id"], outcome["format"], data)
        outcome.update({"id": row["id"], "name": row["name"], "category": row["category"], "homepage": row["homepage"]})
        with log_lock:
            print(f"{row['id']:<16} {outcome['status']:<15} step={outcome['step']} {outcome['format']} {outcome['edge']}", file=log)
        return outcome

    if workers <= 1:
        services = [process(row) for row in row_list]
    else:
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as executor:
            services = list(executor.map(process, row_list))
    return {"services": services, "summary": summarize(services)}


def summarize(services):
    """Count outcomes.

    Parameters
    ----------
    services
        List of per-service results from ``run``.

    Returns
    -------
    Dictionary with totals, usable share, counts by status, by step and by category.
    """
    total = len(services)
    usable = sum(1 for item in services if item["status"] == "ok")
    by_status, by_step, by_category = {}, {}, {}
    for item in services:
        by_status[item["status"]] = by_status.get(item["status"], 0) + 1
        if item["status"] == "ok":
            by_step[str(item["step"])] = by_step.get(str(item["step"]), 0) + 1
        counts = by_category.setdefault(item["category"], {"total": 0, "ok": 0})
        counts["total"] += 1
        counts["ok"] += item["status"] == "ok"
    return {"total": total, "usable": usable, "usable_share": round(usable / total, 3) if total else 0,
            "by_status": by_status, "by_step": by_step, "by_category": by_category}


def main(argv=None):
    """Command line entry point.

    Parameters
    ----------
    argv
        Argument list, defaults to ``sys.argv[1:]``.

    Returns
    -------
    Process exit code.
    """
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("services", nargs="?", help="CSV or YAML file with services")
    parser.add_argument("--registry", help="YAML or CSV file with services")
    parser.add_argument("--report", help="where to write the JSON report")
    parser.add_argument("--save", help="folder for downloaded icons")
    parser.add_argument("--workers", type=int, default=1, help="number of concurrent workers")
    parser.add_argument("--delay", type=float, default=HOST_DELAY, help="per-host delay in seconds")
    parser.add_argument("--no-fallback", action="store_true", help="disable Google/DuckDuckGo favicon fallback")
    args = parser.parse_args(argv)
    source_path = args.registry or args.services
    if not source_path:
        parser.error("provide a services file or --registry")
    rows = load_services(source_path)
    report = run(rows, PoliteClient(delay=args.delay), args.save, workers=max(1, args.workers),
                 fallback=not args.no_fallback)
    if args.report:
        with open(args.report, "w", encoding="utf-8") as handle:
            json.dump(report, handle, indent=2, ensure_ascii=False)
    summary = report["summary"]
    print(f"usable official icons: {summary['usable']}/{summary['total']} ({summary['usable_share']:.0%})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
