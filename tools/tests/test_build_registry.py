"""Tests for tools/build_registry.py. Run: python3 -m pytest tools/tests"""

import copy
import json
import os
import sys

import pytest
import yaml

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import build_registry as br  # noqa: E402

NOW = "2026-12-17T00:00:00Z"


def minimal_source():
    """A small valid source: one service per category, plus one capability.

    Returns
    -------
    Source mapping as read from YAML.
    """
    services = []
    for cid in br.CATEGORY_IDS:
        services.append({"id": f"s-{cid.replace('_', '-')}", "name": cid.title(), "category": cid,
                         "popularity_rank": 1, "homepage": f"https://www.{cid.replace('_', '')}.example/",
                         "hosts": [{"host": f"www.{cid.replace('_', '')}.example", "plane": "web"}]})
    services[-1]["geo_restricted"] = "VN"
    services[-1]["hosts"].append({"host": "login.vnpublic.example", "plane": "auth"})
    return {
        "version": 1,
        "categories": list(br.CATEGORY_IDS),
        "services": services,
        "capabilities": [{"id": "login", "service": "s-vn-public",
                          "steps": [{"id": "auth", "type": "https", "hosts": ["login.vnpublic.example"]}],
                          "formula": "auth"}],
    }


def problems_of(source):
    """Build a source that must fail and return its problems.

    Parameters
    ----------
    source
        Source mapping.

    Returns
    -------
    The problem messages, joined into one string.
    """
    with pytest.raises(br.RegistryError) as info:
        br.build(source, NOW)
    return "\n".join(info.value.problems)


def test_minimal_source_builds_in_contract_shape():
    reg = br.build(minimal_source(), NOW)
    assert set(reg) == {"version", "generated_at", "categories", "services", "hosts", "capabilities"}
    assert [c["id"] for c in reg["categories"]] == br.CATEGORY_IDS
    assert [c["order"] for c in reg["categories"]] == list(range(1, 19))
    service = reg["services"][0]
    assert set(service) == {"id", "name", "category", "owner", "popularity_rank", "homepage",
                            "geo_restricted", "blocked_regions", "needs_udp", "needs_alt_ports", "icon"}
    assert service["owner"] == service["id"]
    assert service["geo_restricted"] is None
    assert service["blocked_regions"] == []
    assert service["needs_udp"] is False
    assert service["needs_alt_ports"] is False
    assert service["icon"] == {"source": "monogram"}
    host = reg["hosts"][0]
    assert host == {"host": "www.social.example", "service": "s-social", "plane": "web",
                    "role": "primary", "sample_ok": False, "path": None}
    assert reg["services"][-1]["geo_restricted"] == "VN"


def test_role_defaults_follow_the_plane():
    src = minimal_source()
    src["services"][0]["hosts"] += [{"host": "api.social.example", "plane": "api"},
                                    {"host": "cdn.social.example", "plane": "data"},
                                    {"host": "x.social.example", "plane": "data", "role": "primary"}]
    roles = {h["host"]: h["role"] for h in br.build(src, NOW)["hosts"]}
    assert roles["api.social.example"] == "api"
    assert roles["cdn.social.example"] == "cdn"
    assert roles["x.social.example"] == "primary"


def test_category_list_must_match_contract():
    src = minimal_source()
    src["categories"] = list(reversed(br.CATEGORY_IDS))
    assert "categories must be exactly" in problems_of(src)


def test_every_category_needs_a_service():
    src = minimal_source()
    src["services"].pop(0)
    assert "category social: has no service" in problems_of(src)


@pytest.mark.parametrize("bad_id", ["Upper", "has space", "", "a--b", None])
def test_bad_service_ids_fail(bad_id):
    src = minimal_source()
    src["services"][0]["id"] = bad_id
    assert "id must be" in problems_of(src)


def test_duplicate_service_id_fails():
    src = minimal_source()
    src["services"][1]["id"] = src["services"][0]["id"]
    assert "duplicate id" in problems_of(src)


def test_unknown_category_fails():
    src = minimal_source()
    src["services"][0]["category"] = "sports"
    assert "unknown category 'sports'" in problems_of(src)


def test_duplicate_host_fails_even_across_services():
    src = minimal_source()
    src["services"][1]["hosts"].append({"host": "www.social.example", "plane": "web"})
    assert "already listed by service s-social" in problems_of(src)


def test_host_port_subprotocol_protocol_and_same_service_multi_plane():
    src = minimal_source()
    src["services"][0]["hosts"] = [
        {"host": "www.social.example", "plane": "web"},
        {"host": "www.social.example", "plane": "realtime", "path": "/ws/chat", "subprotocol": "binary"},
        {"host": "stream.social.example", "plane": "realtime", "port": 9443, "path": "/ws"},
        {"host": "stun.social.example", "plane": "realtime", "protocol": "stun", "port": 3478},
    ]
    hosts = br.build(src, NOW)["hosts"]
    assert hosts[0] == {"host": "www.social.example", "service": "s-social", "plane": "web",
                        "role": "primary", "sample_ok": False, "path": None}
    assert hosts[1]["plane"] == "realtime" and hosts[1]["subprotocol"] == "binary"
    assert "port" not in hosts[1] and "protocol" not in hosts[1]
    assert hosts[2]["port"] == 9443 and hosts[2]["path"] == "/ws"
    assert hosts[3]["protocol"] == "stun" and hosts[3]["port"] == 3478

    # Same service cannot duplicate the same (host, plane, protocol, port).
    dup = copy.deepcopy(src)
    dup["services"][0]["hosts"].append({"host": "www.social.example", "plane": "web", "protocol": "https"})
    assert "duplicate host entry" in problems_of(dup)

    # Another service still cannot reuse the hostname on a different plane.
    cross = copy.deepcopy(src)
    cross["services"][1]["hosts"].append({"host": "www.social.example", "plane": "realtime"})
    assert "already listed by service s-social" in problems_of(cross)

    # Invalid port, subprotocol and protocol values fail validation.
    bad = minimal_source()
    bad["services"][0]["hosts"] = [
        {"host": "a.social.example", "plane": "realtime", "port": 0},
        {"host": "b.social.example", "plane": "realtime", "port": 70000},
        {"host": "c.social.example", "plane": "realtime", "port": True},
        {"host": "d.social.example", "plane": "realtime", "subprotocol": "  "},
        {"host": "e.social.example", "plane": "realtime", "protocol": "quic"},
    ]
    text = problems_of(bad)
    assert text.count("port must be an integer between 1 and 65535") == 3
    assert "subprotocol must be a non-empty string" in text
    assert "protocol must be one of https, ws, stun" in text


@pytest.mark.parametrize("host", ["WWW.EXAMPLE.COM", "https://a.example", "a.example/", "nodot", "a..example"])
def test_bad_host_names_fail(host):
    src = minimal_source()
    src["services"][0]["hosts"][0]["host"] = host
    assert "not a valid lower-case host name" in problems_of(src)


@pytest.mark.parametrize("url", ["http://www.x.example/", "www.x.example", "https://u@www.x.example/",
                                 "https://www.x.example:8443/", None])
def test_homepage_must_be_plain_https(url):
    src = minimal_source()
    src["services"][0]["homepage"] = url
    assert "homepage" in problems_of(src)


def test_ranks_must_follow_listing_order():
    src = minimal_source()
    extra = copy.deepcopy(src["services"][0])
    extra.update(id="s-social-two", popularity_rank=3,
                 hosts=[{"host": "two.social.example", "plane": "web"}])
    src["services"].insert(1, extra)
    assert "popularity_rank must be 2" in problems_of(src)


def test_bad_plane_role_sample_ok_and_path_fail():
    src = minimal_source()
    src["services"][0]["hosts"] = [
        {"host": "a.social.example", "plane": "voice"},
        {"host": "b.social.example", "plane": "web", "role": "edge"},
        {"host": "c.social.example", "plane": "web", "sample_ok": "yes"},
        {"host": "d.social.example", "plane": "web", "path": "status"},
    ]
    text = problems_of(src)
    for message in ("plane must be", "role must be", "sample_ok must be", "path must start"):
        assert message in text


def test_unknown_fields_are_reported():
    src = minimal_source()
    src["services"][0]["homepge"] = "https://typo.example/"
    src["services"][0]["hosts"][0]["plain"] = "web"
    text = problems_of(src)
    assert "unknown field 'homepge'" in text
    assert "unknown field 'plain'" in text


def test_geo_restricted_must_be_a_country_code():
    src = minimal_source()
    src["services"][0]["geo_restricted"] = "Vietnam"
    assert "geo_restricted" in problems_of(src)


def test_blocked_regions_validation():
    src = minimal_source()
    src["services"][0]["blocked_regions"] = ["CN", "HK"]
    reg = br.build(src, NOW)
    assert reg["services"][0]["blocked_regions"] == ["CN", "HK"]

    src["services"][0]["blocked_regions"] = []
    assert br.build(src, NOW)["services"][0]["blocked_regions"] == []

    src["services"][0]["blocked_regions"] = "CN"
    assert "blocked_regions must be a list" in problems_of(src)

    src["services"][0]["blocked_regions"] = ["cn"]
    assert "2-letter uppercase country code" in problems_of(src)

    src["services"][0]["blocked_regions"] = ["CN", "CN"]
    assert "contains duplicate 'CN'" in problems_of(src)


def test_needs_udp_validation():
    src = minimal_source()
    src["services"][0]["needs_udp"] = True
    assert br.build(src, NOW)["services"][0]["needs_udp"] is True

    src["services"][0]["needs_udp"] = "yes"
    assert "needs_udp must be true or false" in problems_of(src)

    src["services"][0]["needs_udp"] = None
    assert "needs_udp must be true or false" in problems_of(src)


def test_needs_alt_ports_validation():
    src = minimal_source()
    src["services"][0]["needs_alt_ports"] = True
    assert br.build(src, NOW)["services"][0]["needs_alt_ports"] is True

    src["services"][0]["needs_alt_ports"] = "yes"
    assert "needs_alt_ports must be true or false" in problems_of(src)

    src["services"][0]["needs_alt_ports"] = None
    assert "needs_alt_ports must be true or false" in problems_of(src)


def test_capability_hosts_must_belong_to_its_service():
    src = minimal_source()
    src["capabilities"][0]["steps"][0]["hosts"] = ["www.social.example"]
    assert "is not a host of service s-vn-public" in problems_of(src)


def test_capability_formula_must_use_known_steps():
    src = minimal_source()
    src["capabilities"][0]["formula"] = "auth AND web"
    assert "unknown or context step 'web'" in problems_of(src)
    src["capabilities"][0]["formula"] = "(auth"
    assert "brackets do not match" in problems_of(src)


def test_capability_context_need_plane_and_manual_steps():
    src = minimal_source()
    src["services"][-1]["hosts"].append({"host": "alt.vnpublic.example", "plane": "auth"})
    src["capabilities"][0]["steps"] = [
        {"id": "web", "type": "https", "hosts": ["www.vnpublic.example"], "context": True},
        {"id": "auth", "type": "https", "plane": "auth", "need": "any",
         "hosts": ["login.vnpublic.example", "alt.vnpublic.example"]},
        {"id": "account", "type": "manual_unknown"},
    ]
    src["capabilities"][0]["formula"] = "auth AND account"
    steps = br.build(src, NOW)["capabilities"][0]["steps"]
    assert steps[0] == {"id": "web", "type": "https", "hosts": ["www.vnpublic.example"], "context": True}
    assert steps[1]["need"] == "any" and steps[1]["plane"] == "auth"
    assert steps[2] == {"id": "account", "type": "manual_unknown", "hosts": []}


def test_capability_formula_cannot_use_a_context_step_or_not():
    src = minimal_source()
    src["capabilities"][0]["steps"].append({"id": "web", "type": "https", "hosts": ["www.vnpublic.example"],
                                            "context": True})
    src["capabilities"][0]["formula"] = "auth AND web"
    assert "unknown or context step 'web'" in problems_of(src)
    src["capabilities"][0]["formula"] = "NOT auth"
    assert "unknown or context step 'NOT'" in problems_of(src)


def test_capability_bad_step_fields_fail():
    src = minimal_source()
    step = src["capabilities"][0]["steps"][0]
    step.update(need="most", plane="voice", type="ping")
    text = problems_of(src)
    for message in ("need must be all or any", "plane must be one of", "type must be one of"):
        assert message in text
    src = minimal_source()
    src["capabilities"][0]["steps"][0]["context"] = True
    assert "needs a step that is not context" in problems_of(src)


def test_capability_unknown_service_fails():
    src = minimal_source()
    src["capabilities"][0]["service"] = "nobody"
    assert "unknown service 'nobody'" in problems_of(src)


def test_all_problems_are_listed_at_once():
    src = minimal_source()
    src["services"][0]["homepage"] = "http://x.example/"
    src["services"][1]["category"] = "sports"
    with pytest.raises(br.RegistryError) as info:
        br.build(src, NOW)
    assert len(info.value.problems) >= 2


def test_main_writes_checks_and_keeps_generated_at(tmp_path, capsys):
    source = tmp_path / "services.yaml"
    output = tmp_path / "out" / "registry.json"
    source.write_text(yaml.safe_dump(minimal_source()), encoding="utf-8")
    args = ["--source", str(source), "--output", str(output)]
    assert br.main(args) == 0
    first = json.loads(output.read_text(encoding="utf-8"))
    assert br.main(args + ["--check"]) == 0
    assert br.main(args) == 0
    assert json.loads(output.read_text(encoding="utf-8"))["generated_at"] == first["generated_at"]
    data = minimal_source()
    data["services"][0]["name"] = "Changed"
    source.write_text(yaml.safe_dump(data), encoding="utf-8")
    assert br.main(args + ["--check"]) == 1
    data["services"][0]["homepage"] = "http://bad.example/"
    source.write_text(yaml.safe_dump(data), encoding="utf-8")
    assert br.main(args) == 1
    assert "homepage must be a plain https URL" in capsys.readouterr().err


def test_to_json_is_valid_json_with_one_item_per_line():
    reg = br.build(minimal_source(), NOW)
    text = br.to_json(reg)
    assert json.loads(text) == reg
    assert text.count("\n") > len(reg["services"]) + len(reg["hosts"])


def test_repository_registry_is_valid_and_up_to_date():
    with open(br.SOURCE, encoding="utf-8") as handle:
        source = yaml.safe_load(handle)
    reg = br.build(source, NOW, icons_dir=br.ICONS_DIR)
    assert len(reg["services"]) == 187
    by_id = {s["id"]: s for s in reg["services"]}
    assert "douyin" in by_id
    assert "HK" in by_id["openai"]["blocked_regions"]
    assert by_id["screenconnect"]["needs_udp"] is True
    assert by_id["screenconnect"]["needs_alt_ports"] is True
    assert by_id["steam"]["needs_alt_ports"] is True
    assert by_id["riot"]["needs_alt_ports"] is True
    assert by_id["google"]["needs_alt_ports"] is False
    vn = [s for s in reg["services"] if s["category"] == "vn_public"]
    assert vn[0]["id"] == "vneid" and vn[0]["geo_restricted"] == "VN"
    login = next(c for c in reg["capabilities"] if c["id"] == "vneid_login")
    assert login["formula"] == "auth"
    assert [(st["id"], st.get("context", False)) for st in login["steps"]] == [("web", True), ("auth", False)]
    with open(br.OUTPUT, encoding="utf-8") as handle:
        assert br.same_content(json.load(handle), reg), "run python3 tools/build_registry.py"


def test_capability_unverified_step():
    src = minimal_source()
    src["capabilities"][0]["steps"][-1]["unverified"] = True
    steps = br.build(src, NOW)["capabilities"][0]["steps"]
    assert steps[-1]["unverified"] is True
    src["capabilities"][0]["steps"][-1]["unverified"] = "yes"
    assert "unverified must be true or false" in problems_of(src)


def test_local_icon_detection(tmp_path):
    icons = tmp_path / "icons"
    icons.mkdir()
    (icons / "s-social.svg").write_text("<svg/>", encoding="utf-8")
    (icons / "s-messaging.png").write_bytes(b"\x89PNG\r\n\x1a\n")
    (icons / "s-messaging.ico").write_bytes(b"\x00\x00\x01\x00")
    (icons / "s-ai.webp").write_bytes(b"RIFF\x00\x00\x00\x00WEBP")
    (icons / "s-video.ico").write_bytes(b"\x00\x00\x01\x00")
    (icons / "s-shopping.jpg").write_bytes(b"\xff\xd8\xff")
    (icons / "s-games.png").write_bytes(b"")

    reg = br.build(minimal_source(), NOW, icons_dir=str(icons))
    by_id = {s["id"]: s["icon"] for s in reg["services"]}
    assert by_id["s-social"] == {"source": "local", "path": "icons/s-social.svg"}
    assert by_id["s-messaging"] == {"source": "local", "path": "icons/s-messaging.png"}
    assert by_id["s-ai"] == {"source": "local", "path": "icons/s-ai.webp"}
    assert by_id["s-video"] == {"source": "local", "path": "icons/s-video.ico"}
    assert by_id["s-shopping"] == {"source": "local", "path": "icons/s-shopping.jpg"}
    assert by_id["s-games"] == {"source": "monogram"}
    assert by_id["s-finance"] == {"source": "monogram"}

    source = tmp_path / "services.yaml"
    output = tmp_path / "registry.json"
    source.write_text(yaml.safe_dump(minimal_source()), encoding="utf-8")
    assert br.main(["--source", str(source), "--output", str(output), "--icons-dir", str(icons)]) == 0
    written = {s["id"]: s["icon"] for s in json.loads(output.read_text(encoding="utf-8"))["services"]}
    assert written["s-social"] == {"source": "local", "path": "icons/s-social.svg"}
    assert written["s-finance"] == {"source": "monogram"}
