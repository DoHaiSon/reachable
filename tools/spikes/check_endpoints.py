"""Check runtime endpoints for CORS headers and body shape from a server.

Sends one request at a time with an Origin header, the way a browser would, and
prints what a page on that origin could read. Meant to grow into the contract tests.

Usage: python3 tools/spikes/check_endpoints.py [--origin URL] [--only ID ...]
"""

import argparse
import json
import pathlib
import sys
import time
import urllib.error
import urllib.request

USER_AGENT = "Reachable-check/0.1 (+https://github.com/DoHaiSon/reachable)"
ENDPOINTS = pathlib.Path(__file__).with_name("endpoints.json")


def describe_body(text):
    """Summarise a response body.

    Parameters
    ----------
    text
        Raw response body.

    Returns
    -------
    dict
        kind is "json" or "text", keys lists top level JSON keys, sample holds the first 300 characters.
    """
    try:
        value = json.loads(text)
        keys = list(value)[:12] if isinstance(value, dict) else []
        return {"kind": "json", "keys": keys, "sample": text[:300]}
    except ValueError:
        return {"kind": "text", "keys": [], "sample": text[:300]}


def cors_verdict(origin, headers):
    """Decide whether a page on origin may read the response.

    Parameters
    ----------
    origin
        Origin the request claimed, such as https://dohaison.github.io.
    headers
        Response headers with lower case names.

    Returns
    -------
    str
        "readable" when access-control-allow-origin is * or equals origin, otherwise "no-cors".
    """
    allowed = headers.get("access-control-allow-origin", "")
    return "readable" if allowed in ("*", origin) else "no-cors"


def check(probe, origin, timeout=15):
    """Send one probe and collect what a browser on origin would see.

    Parameters
    ----------
    probe
        Entry from endpoints.json.
    origin
        Value for the Origin request header.
    timeout
        Seconds before the request is abandoned.

    Returns
    -------
    dict
        id, url, status, cors verdict, CORS headers seen and body description, or error.
    """
    request_headers = {"User-Agent": USER_AGENT, "Origin": origin}
    request_headers.update(probe.get("headers", {}))
    request = urllib.request.Request(probe["url"], headers=request_headers)
    result = {"id": probe["id"], "url": probe["url"]}
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            status, headers, body = response.status, response.headers, response.read()
    except urllib.error.HTTPError as error:
        status, headers, body = error.code, error.headers, error.read()
    except (urllib.error.URLError, OSError) as error:
        result.update(status=None, cors="network-error", error=str(error))
        return result
    lower = {name.lower(): value for name, value in headers.items()}
    result.update(
        status=status,
        cors=cors_verdict(origin, lower),
        cors_headers={k: v for k, v in lower.items() if k.startswith("access-control-")},
        body=describe_body(body.decode("utf-8", "replace")),
    )
    return result


def main(argv=None):
    """Run the selected probes and print a JSON report.

    Parameters
    ----------
    argv
        Command line arguments, or None to read sys.argv.

    Returns
    -------
    int
        Process exit code, always 0. The report is the output.
    """
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--origin", default="https://dohaison.github.io")
    parser.add_argument("--only", nargs="*", default=None)
    parser.add_argument("--gap", type=float, default=1.0, help="seconds between requests")
    args = parser.parse_args(argv)
    probes = json.loads(ENDPOINTS.read_text())
    if args.only:
        probes = [p for p in probes if p["id"] in args.only]
    results = []
    for probe in probes:
        results.append(check(probe, args.origin))
        print(f'{results[-1]["cors"]:<14}{str(results[-1]["status"]):<5}{probe["id"]}', file=sys.stderr)
        time.sleep(args.gap)
    print(json.dumps(results, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
