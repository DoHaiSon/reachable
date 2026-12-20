import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { REGISTRY_URL, clustersOf, loadRegistry, registryProblems, servicesByCategory } from "../../../src/engine/registry.js";

const REAL = JSON.parse(readFileSync(new URL("../../../public/registry/registry.json", import.meta.url), "utf8"));

/**
 * A small valid registry.
 *
 * Returns
 * -------
 * A fresh registry object with two categories, three services and one capability.
 */
function sample() {
  return {
    version: 1,
    generated_at: "2026-12-17T00:00:00Z",
    categories: [{ id: "vn_public", order: 2 }, { id: "social", order: 1 }],
    services: [
      { id: "b", name: "B", category: "social", owner: "meta", popularity_rank: 2, homepage: "https://b.example/", geo_restricted: null, icon: { source: "monogram" } },
      { id: "a", name: "A", category: "social", owner: "meta", popularity_rank: 1, homepage: "https://a.example/", geo_restricted: null, icon: { source: "monogram" } },
      { id: "v", name: "V", category: "vn_public", owner: "v", popularity_rank: 1, homepage: "https://v.example/", geo_restricted: "VN", icon: { source: "monogram" } },
    ],
    hosts: [
      { host: "a.example", service: "a", plane: "web", role: "primary", sample_ok: false, path: null },
      { host: "sso.v.example", service: "v", plane: "auth", role: "primary", sample_ok: false, path: null },
    ],
    capabilities: [{ id: "v_login", service: "v", steps: [{ id: "auth", type: "https", hosts: ["sso.v.example"] }], formula: "auth" }],
  };
}

/**
 * A fake fetch that answers with JSON.
 *
 * Parameters
 * ----------
 * body
 *     Value returned by ``json()``.
 * status
 *     HTTP status.
 *
 * Returns
 * -------
 * A function with the fetch signature that also records the URLs asked for.
 */
function fakeFetch(body, status = 200) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push([url, init]);
    return { ok: status >= 200 && status < 300, status, json: async () => body };
  };
  impl.calls = calls;
  return impl;
}

describe("registryProblems", () => {
  it("accepts a valid registry", () => {
    expect(registryProblems(sample())).toEqual([]);
  });

  it("accepts the committed registry", () => {
    expect(registryProblems(REAL)).toEqual([]);
    expect(REAL.services).toHaveLength(187);
    expect(REAL.categories).toHaveLength(18);
  });

  it("accepts context, need and manual steps, rejects a probe step without hosts", () => {
    const data = sample();
    data.hosts.push({ host: "v.example", service: "v", plane: "web", role: "primary", sample_ok: false, path: null });
    data.capabilities[0].steps.unshift({ id: "web", type: "https", hosts: ["v.example"], context: true });
    data.capabilities[0].steps.push({ id: "account", type: "manual_unknown", hosts: [] });
    data.capabilities[0].steps[1].need = "any";
    expect(registryProblems(data)).toEqual([]);
    data.capabilities[0].steps[1].hosts = [];
    expect(registryProblems(data)).toContain("capability v_login: step auth has no hosts");
  });

  it("rejects things that are not a registry", () => {
    expect(registryProblems(null)).toEqual(["registry is not an object"]);
    expect(registryProblems([])).toEqual(["registry is not an object"]);
    expect(registryProblems({ categories: [] })).toContain("services is not a list");
  });

  it("finds bad services, hosts and capabilities", () => {
    const data = sample();
    data.services[0].category = "sports";
    data.services[1].homepage = "http://a.example/";
    data.services[2].geo_restricted = "Vietnam";
    data.hosts.push({ ...data.hosts[0] });
    data.hosts.push({ host: "x.example", service: "nobody", plane: "voice", role: "edge", sample_ok: "no" });
    data.capabilities[0].steps[0].hosts.push("a.example");
    const text = registryProblems(data).join("\n");
    for (const part of ["unknown category sports", "homepage is not https", "bad geo_restricted", "listed twice",
      "unknown service nobody", "bad plane voice", "bad role edge", "sample_ok", "host a.example is not a host of v"]) {
      expect(text).toContain(part);
    }
  });

  it("allows same-service multi-plane hosts and validates port, subprotocol and protocol", () => {
    const data = sample();
    data.hosts.push(
      { host: "a.example", service: "a", plane: "realtime", role: "primary", sample_ok: true, path: "/ws", port: 8443, subprotocol: "binary" },
      { host: "stun.a.example", service: "a", plane: "realtime", role: "primary", sample_ok: true, path: null, protocol: "stun", port: 3478 },
    );
    expect(registryProblems(data)).toEqual([]);

    data.hosts.push({ host: "a.example", service: "b", plane: "api", role: "api", sample_ok: true, path: null });
    data.hosts.push({ host: "bad.example", service: "a", plane: "realtime", role: "primary", sample_ok: true, port: 0, subprotocol: "", protocol: "udp" });
    const text = registryProblems(data).join("\n");
    for (const part of ["host a.example: listed twice", "bad port 0", "bad subprotocol", "bad protocol udp"]) {
      expect(text).toContain(part);
    }
  });
});

describe("loadRegistry", () => {
  it("fetches the registry relative to the page and returns it", async () => {
    const impl = fakeFetch(sample());
    const reg = await loadRegistry(impl);
    expect(reg.services).toHaveLength(3);
    expect(impl.calls[0][0]).toBe(REGISTRY_URL);
    expect(REGISTRY_URL).toBe("registry/registry.json");
  });

  it("fails on a bad download", async () => {
    await expect(loadRegistry(fakeFetch({}, 404))).rejects.toThrow("download failed (404)");
  });

  it("fails on a bad shape with the problems in the message", async () => {
    const data = sample();
    data.hosts[0].plane = "voice";
    await expect(loadRegistry(fakeFetch(data))).rejects.toThrow("bad plane voice");
  });
});

describe("helpers", () => {
  it("groups services by category in order, most popular first", () => {
    const groups = servicesByCategory(sample());
    expect([...groups.keys()]).toEqual(["social", "vn_public"]);
    expect(groups.get("social").map((s) => s.id)).toEqual(["a", "b"]);
  });

  it("keeps empty categories", () => {
    const data = sample();
    data.services = data.services.filter((s) => s.category !== "vn_public");
    expect(servicesByCategory(data).get("vn_public")).toEqual([]);
  });

  it("puts VNeID first among Vietnamese public services", () => {
    expect(servicesByCategory(REAL).get("vn_public")[0].id).toBe("vneid");
  });

  it("lists clusters of two or more services by owner", () => {
    const clusters = clustersOf(sample());
    expect([...clusters.keys()]).toEqual(["meta"]);
    expect(clusters.get("meta").map((s) => s.id)).toEqual(["b", "a"]);
    expect(clustersOf(REAL).get("google").length).toBeGreaterThan(5);
  });
});
