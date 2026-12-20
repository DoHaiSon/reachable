"""Build ``public/registry/registry.json`` from ``registry/services.yaml``.

Checks the source and stops with a list of every problem it finds, so a broken
registry never reaches the site.

Usage::

    python3 tools/build_registry.py            # write public/registry/registry.json
    python3 tools/build_registry.py --check    # fail if the committed file is out of date

Needs PyYAML.
"""

import argparse
import functools
import json
import os
import re
import sys
import time
from urllib.parse import urlsplit

import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SOURCE = os.path.join(ROOT, "registry", "services.yaml")
OUTPUT = os.path.join(ROOT, "public", "registry", "registry.json")
ICONS_DIR = os.path.join(ROOT, "public", "icons")
ICON_EXTENSIONS = ("svg", "png", "webp", "ico", "jpg")

# Fixed by the phase 1 contracts, in plan section 17 order.
CATEGORY_IDS = [
    "social", "messaging", "ai", "video", "shopping", "games", "finance", "crypto", "news", "search",
    "office", "storage", "dev", "academic", "music", "meetings", "remote", "vn_public",
]
PLANES = ("web", "auth", "api", "data", "realtime")
PROTOCOLS = ("https", "ws", "stun")
ROLES = ("primary", "cdn", "api")
DEFAULT_ROLE = {"web": "primary", "auth": "primary", "realtime": "primary", "api": "api", "data": "cdn"}
PROBE_STEP_TYPES = ("https", "ws")
STEP_TYPES = PROBE_STEP_TYPES + ("manual_unknown",)
NEEDS = ("all", "any")
FORMULA_WORDS = ("AND", "OR")

SERVICE_KEYS = {"id", "name", "category", "owner", "popularity_rank", "homepage", "geo_restricted",
                "blocked_regions", "needs_udp", "needs_alt_ports", "hosts"}
HOST_KEYS = {"host", "plane", "role", "sample_ok", "path", "note", "port", "subprotocol", "protocol"}
CAPABILITY_KEYS = {"id", "service", "steps", "formula"}
STEP_KEYS = {"id", "type", "hosts", "need", "context", "plane", "unverified"}

ID_RE = re.compile(r"^[a-z0-9]+(?:[-_][a-z0-9]+)*$")
HOST_RE = re.compile(r"^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$")
COUNTRY_RE = re.compile(r"^[A-Z]{2}$")


class RegistryError(Exception):
    """The source has problems.

    Parameters
    ----------
    problems
        One message per problem.
    """

    def __init__(self, problems):
        super().__init__(f"{len(problems)} problem(s) in the registry source")
        self.problems = problems


def _unknown_keys(item, allowed, where, problems):
    """Report keys that are not allowed, which usually are typos.

    Parameters
    ----------
    item
        Mapping read from the source.
    allowed
        Key names that are allowed.
    where
        Label for the messages.
    problems
        List the messages are added to.
    """
    for key in sorted(set(item) - allowed):
        problems.append(f"{where}: unknown field '{key}'")


def _check_homepage(url, where, problems):
    """Check that a homepage is a plain https URL.

    Parameters
    ----------
    url
        The value read from the source.
    where
        Label for the messages.
    problems
        List the messages are added to.
    """
    if not isinstance(url, str):
        problems.append(f"{where}: homepage missing")
        return
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname or parts.username or parts.port:
        problems.append(f"{where}: homepage must be a plain https URL, got '{url}'")
    elif not HOST_RE.match(parts.hostname):
        problems.append(f"{where}: homepage host '{parts.hostname}' is not a valid host name")


def _build_hosts(service, problems, seen_hosts):
    """Turn the hosts of one service into registry rows.

    Parameters
    ----------
    service
        Service mapping read from the source.
    problems
        List the messages are added to.
    seen_hosts
        Mapping of host name to (service_id, seen_combos), updated here.

    Returns
    -------
    List of host rows in the contract shape.
    """
    rows = []
    sid = service.get("id")
    hosts = service.get("hosts")
    if not isinstance(hosts, list) or not hosts:
        problems.append(f"service {sid}: needs at least one host")
        return rows
    for entry in hosts:
        if not isinstance(entry, dict):
            problems.append(f"service {sid}: host entry must be a mapping")
            continue
        name = entry.get("host")
        where = f"service {sid} host {name}"
        _unknown_keys(entry, HOST_KEYS, where, problems)
        if not isinstance(name, str) or not HOST_RE.match(name):
            problems.append(f"{where}: not a valid lower-case host name")
            continue
        if name in seen_hosts and seen_hosts[name][0] != sid:
            problems.append(f"{where}: host already listed by service {seen_hosts[name][0]}")
            continue
        plane = entry.get("plane")
        if plane not in PLANES:
            problems.append(f"{where}: plane must be one of {', '.join(PLANES)}")
            continue
        role = entry.get("role", DEFAULT_ROLE[plane])
        if role not in ROLES:
            problems.append(f"{where}: role must be one of {', '.join(ROLES)}")
        sample_ok = entry.get("sample_ok", False)
        if not isinstance(sample_ok, bool):
            problems.append(f"{where}: sample_ok must be true or false")
        path = entry.get("path")
        if path is not None and (not isinstance(path, str) or not path.startswith("/")):
            problems.append(f"{where}: path must start with /")
        port = entry.get("port")
        if port is not None and (not isinstance(port, int) or isinstance(port, bool) or not 1 <= port <= 65535):
            problems.append(f"{where}: port must be an integer between 1 and 65535")
        subprotocol = entry.get("subprotocol")
        if subprotocol is not None and (not isinstance(subprotocol, str) or not subprotocol.strip()):
            problems.append(f"{where}: subprotocol must be a non-empty string")
        protocol = entry.get("protocol")
        if protocol is not None and protocol not in PROTOCOLS:
            problems.append(f"{where}: protocol must be one of {', '.join(PROTOCOLS)}")
        eff_protocol = protocol if protocol in PROTOCOLS else ("ws" if plane == "realtime" else "https")
        combo = (plane, eff_protocol, port if isinstance(port, int) and not isinstance(port, bool) else None)
        if name in seen_hosts:
            if combo in seen_hosts[name][1]:
                problems.append(f"{where}: duplicate host entry for ({plane}, {eff_protocol}, {combo[2]})")
                continue
            seen_hosts[name][1].add(combo)
        else:
            seen_hosts[name] = (sid, {combo})
        row = {"host": name, "service": sid, "plane": plane, "role": role,
               "sample_ok": sample_ok, "path": path}
        if port is not None:
            row["port"] = port
        if subprotocol is not None:
            row["subprotocol"] = subprotocol
        if protocol is not None:
            row["protocol"] = protocol
        rows.append(row)
    return rows


def _check_formula(formula, step_ids, where, problems):
    """Check that a formula only uses deciding step ids, AND, OR and brackets.

    Parameters
    ----------
    formula
        Formula text read from the source.
    step_ids
        Ids of the capability's deciding steps (context steps left out).
    where
        Label for the messages.
    problems
        List the messages are added to.
    """
    if not isinstance(formula, str) or not formula.strip():
        problems.append(f"{where}: formula missing")
        return
    tokens = re.findall(r"\(|\)|[^\s()]+", formula)
    depth = 0
    for token in tokens:
        if token == "(":
            depth += 1
        elif token == ")":
            depth -= 1
            if depth < 0:
                break
        elif token not in FORMULA_WORDS and token not in step_ids:
            problems.append(f"{where}: formula uses unknown or context step '{token}'")
    if depth != 0:
        problems.append(f"{where}: formula brackets do not match")


def _build_capabilities(source, services, host_rows, problems):
    """Check and copy the capabilities.

    Parameters
    ----------
    source
        Whole source mapping.
    services
        Built service rows, by id.
    host_rows
        Built host rows.
    problems
        List the messages are added to.

    Returns
    -------
    List of capabilities in the contract shape.
    """
    owner_of_host = {row["host"]: row["service"] for row in host_rows}
    out = []
    seen = set()
    for cap in source.get("capabilities") or []:
        if not isinstance(cap, dict):
            problems.append("capability entry must be a mapping")
            continue
        cid = cap.get("id")
        where = f"capability {cid}"
        _unknown_keys(cap, CAPABILITY_KEYS, where, problems)
        if not isinstance(cid, str) or not ID_RE.match(cid):
            problems.append(f"{where}: id must be lower-case letters, digits, - or _")
        elif cid in seen:
            problems.append(f"{where}: duplicate id")
        seen.add(cid)
        sid = cap.get("service")
        if sid not in services:
            problems.append(f"{where}: unknown service '{sid}'")
        steps = cap.get("steps")
        if not isinstance(steps, list) or not steps:
            problems.append(f"{where}: needs at least one step")
            steps = []
        step_ids = []
        deciding = []
        built_steps = []
        for step in steps:
            if not isinstance(step, dict):
                problems.append(f"{where}: step must be a mapping")
                continue
            _unknown_keys(step, STEP_KEYS, f"{where} step {step.get('id')}", problems)
            stid = step.get("id")
            if not isinstance(stid, str) or not ID_RE.match(stid) or stid in FORMULA_WORDS:
                problems.append(f"{where}: bad step id '{stid}'")
            elif stid in step_ids:
                problems.append(f"{where}: duplicate step id '{stid}'")
            step_ids.append(stid)
            stype = step.get("type")
            if stype not in STEP_TYPES:
                problems.append(f"{where} step {stid}: type must be one of {', '.join(STEP_TYPES)}")
            hosts = step.get("hosts", [])
            if stype in PROBE_STEP_TYPES and (not isinstance(hosts, list) or not hosts):
                problems.append(f"{where} step {stid}: needs at least one host")
            if not isinstance(hosts, list):
                hosts = []
            for host in hosts:
                if owner_of_host.get(host) != sid:
                    problems.append(f"{where} step {stid}: host '{host}' is not a host of service {sid}")
            built = {"id": stid, "type": stype, "hosts": list(hosts)}
            if "need" in step:
                if step["need"] not in NEEDS:
                    problems.append(f"{where} step {stid}: need must be all or any")
                built["need"] = step["need"]
            if "plane" in step:
                if step["plane"] not in PLANES:
                    problems.append(f"{where} step {stid}: plane must be one of {', '.join(PLANES)}")
                built["plane"] = step["plane"]
            context = step.get("context", False)
            if not isinstance(context, bool):
                problems.append(f"{where} step {stid}: context must be true or false")
            if context is True:
                built["context"] = True
            else:
                deciding.append(stid)
            unverified = step.get("unverified", False)
            if not isinstance(unverified, bool):
                problems.append(f"{where} step {stid}: unverified must be true or false")
            if unverified is True:
                built["unverified"] = True
            built_steps.append(built)
        if not deciding:
            problems.append(f"{where}: needs a step that is not context")
        _check_formula(cap.get("formula"), deciding, where, problems)
        out.append({"id": cid, "service": sid, "steps": built_steps, "formula": cap.get("formula")})
    return out


def _resolve_icon(sid, icons_dir):
    """Return the icon metadata for a service based on local icon files.

    Parameters
    ----------
    sid
        Service identifier.
    icons_dir
        Directory containing local icon files, or None.

    Returns
    -------
    Dictionary ``{"source": "local", "path": "icons/<id>.<ext>"}`` when a
    non-empty matching icon exists, otherwise ``{"source": "monogram"}``.
    """
    if icons_dir:
        for ext in ICON_EXTENSIONS:
            filename = f"{sid}.{ext}"
            path = os.path.join(icons_dir, filename)
            if os.path.isfile(path) and os.path.getsize(path) > 0:
                return {"source": "local", "path": f"icons/{filename}"}
    return {"source": "monogram"}


def build(source, generated_at, icons_dir=None):
    """Check the source and build the registry.

    Parameters
    ----------
    source
        Mapping read from ``registry/services.yaml``.
    generated_at
        ISO 8601 UTC time written into the registry.
    icons_dir
        Optional directory containing local ``<id>.<ext>`` icons.

    Returns
    -------
    The registry in the contract shape.

    Raises
    ------
    RegistryError
        When anything is wrong. It lists every problem, not only the first.
    """
    problems = []
    if not isinstance(source, dict):
        raise RegistryError(["the source must be a mapping"])
    version = source.get("version")
    if not isinstance(version, int) or isinstance(version, bool) or version < 1:
        problems.append("version must be a positive integer")
    categories = source.get("categories")
    if categories != CATEGORY_IDS:
        problems.append(f"categories must be exactly, in this order: {', '.join(CATEGORY_IDS)}")

    services = {}
    host_rows = []
    seen_hosts = {}
    rank_next = {cid: 1 for cid in CATEGORY_IDS}
    for service in source.get("services") or []:
        if not isinstance(service, dict):
            problems.append("service entry must be a mapping")
            continue
        sid = service.get("id")
        where = f"service {sid}"
        _unknown_keys(service, SERVICE_KEYS, where, problems)
        if not isinstance(sid, str) or not ID_RE.match(sid):
            problems.append(f"{where}: id must be lower-case letters, digits, - or _")
            continue
        if sid in services:
            problems.append(f"{where}: duplicate id")
            continue
        name = service.get("name")
        if not isinstance(name, str) or not name.strip():
            problems.append(f"{where}: name missing")
        category = service.get("category")
        if category not in CATEGORY_IDS:
            problems.append(f"{where}: unknown category '{category}'")
        else:
            rank = service.get("popularity_rank")
            if rank != rank_next[category]:
                problems.append(f"{where}: popularity_rank must be {rank_next[category]} "
                                f"(services are listed in rank order), got {rank}")
            rank_next[category] += 1
        owner = service.get("owner", sid)
        if not isinstance(owner, str) or not ID_RE.match(owner):
            problems.append(f"{where}: owner must be lower-case letters, digits, - or _")
        _check_homepage(service.get("homepage"), where, problems)
        geo = service.get("geo_restricted")
        if geo is not None and (not isinstance(geo, str) or not COUNTRY_RE.match(geo)):
            problems.append(f"{where}: geo_restricted must be a country code such as VN, or left out")
        raw_blocked = service.get("blocked_regions")
        blocked_regions = []
        if raw_blocked is not None:
            if not isinstance(raw_blocked, list):
                problems.append(f"{where}: blocked_regions must be a list of 2-letter country codes")
            else:
                seen_regions = set()
                for code in raw_blocked:
                    if not isinstance(code, str) or not COUNTRY_RE.match(code):
                        problems.append(f"{where}: blocked_regions entry '{code}' must be a 2-letter uppercase country code")
                    elif code in seen_regions:
                        problems.append(f"{where}: blocked_regions contains duplicate '{code}'")
                    else:
                        seen_regions.add(code)
                        blocked_regions.append(code)
        needs_udp = service.get("needs_udp", False)
        if not isinstance(needs_udp, bool):
            problems.append(f"{where}: needs_udp must be true or false")
        needs_alt_ports = service.get("needs_alt_ports", False)
        if not isinstance(needs_alt_ports, bool):
            problems.append(f"{where}: needs_alt_ports must be true or false")
        services[sid] = {
            "id": sid,
            "name": name,
            "category": category,
            "owner": owner,
            "popularity_rank": service.get("popularity_rank"),
            "homepage": service.get("homepage"),
            "geo_restricted": geo,
            "blocked_regions": blocked_regions,
            "needs_udp": needs_udp,
            "needs_alt_ports": needs_alt_ports,
            "icon": _resolve_icon(sid, icons_dir),
        }
        host_rows.extend(_build_hosts(service, problems, seen_hosts))

    for cid in CATEGORY_IDS:
        if rank_next[cid] == 1:
            problems.append(f"category {cid}: has no service")

    capabilities = _build_capabilities(source, services, host_rows, problems)
    if problems:
        raise RegistryError(problems)
    return {
        "version": version,
        "generated_at": generated_at,
        "categories": [{"id": cid, "order": index + 1} for index, cid in enumerate(CATEGORY_IDS)],
        "services": list(services.values()),
        "hosts": host_rows,
        "capabilities": capabilities,
    }


def to_json(registry):
    """Serialise a registry the way it is committed.

    Parameters
    ----------
    registry
        Built registry.

    Returns
    -------
    JSON text ending with a newline, one list item per line so diffs stay small.
    """
    dump = functools.partial(json.dumps, ensure_ascii=False, separators=(",", ":"))
    lines = []
    for key, value in registry.items():
        if isinstance(value, list):
            items = ",\n".join("  " + dump(item) for item in value)
            lines.append(f" {dump(key)}:[\n{items}\n ]" if value else f" {dump(key)}:[]")
        else:
            lines.append(f" {dump(key)}:{dump(value)}")
    return "{\n" + ",\n".join(lines) + "\n}\n"


def same_content(old, new):
    """Compare two registries, ignoring when they were generated.

    Parameters
    ----------
    old
        Registry mapping, such as the committed file.
    new
        Registry mapping.

    Returns
    -------
    True when everything but ``generated_at`` is equal.
    """
    ignore = {"generated_at"}
    return ({k: v for k, v in old.items() if k not in ignore}
            == {k: v for k, v in new.items() if k not in ignore})


def utc_now():
    """Current time for ``generated_at``, honouring ``SOURCE_DATE_EPOCH``.

    Returns
    -------
    ISO 8601 UTC time to the second, such as ``2026-12-17T10:00:00Z``.
    """
    epoch = int(os.environ.get("SOURCE_DATE_EPOCH", time.time()))
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(epoch))


def main(argv=None):
    """Command line entry point.

    Parameters
    ----------
    argv
        Arguments without the program name, or None for ``sys.argv``.

    Returns
    -------
    Exit code: 0 when the registry was written or is up to date, 1 otherwise.
    """
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--source", default=SOURCE, help="registry YAML")
    parser.add_argument("--output", default=OUTPUT, help="registry JSON to write or check")
    parser.add_argument("--icons-dir", default=ICONS_DIR, help="directory containing local service icons")
    parser.add_argument("--check", action="store_true", help="only check the output is up to date")
    args = parser.parse_args(argv)

    with open(args.source, encoding="utf-8") as handle:
        source = yaml.safe_load(handle)
    try:
        registry = build(source, utc_now(), icons_dir=args.icons_dir)
    except RegistryError as error:
        print(f"build_registry: {error}", file=sys.stderr)
        for problem in error.problems:
            print(f"  - {problem}", file=sys.stderr)
        return 1

    old = None
    if os.path.exists(args.output):
        with open(args.output, encoding="utf-8") as handle:
            old = json.load(handle)
    if args.check:
        if old is None or not same_content(old, registry):
            print(f"build_registry: {args.output} is out of date, run tools/build_registry.py", file=sys.stderr)
            return 1
        return 0
    if old is not None and same_content(old, registry):
        registry["generated_at"] = old.get("generated_at", registry["generated_at"])
    os.makedirs(os.path.dirname(args.output), exist_ok=True)
    with open(args.output, "w", encoding="utf-8") as handle:
        handle.write(to_json(registry))
    counts = (len(registry["services"]), len(registry["hosts"]), len(registry["capabilities"]))
    print("build_registry: %d services, %d hosts, %d capabilities" % counts)
    return 0


if __name__ == "__main__":
    sys.exit(main())
