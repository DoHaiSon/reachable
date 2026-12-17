"""Write test/fixtures/beta-quantiles.json with scipy reference values.

Run once locally (python3 tools/gen_beta_fixtures.py) and commit the JSON.
CI does not run scipy. The cases cover the Beta(1 + k, 1 + n - k) posteriors
the sampler meets, plus a few non-integer and skewed shapes.
"""

import json
import pathlib

from scipy import special, stats

OUT = pathlib.Path(__file__).resolve().parent.parent / "test" / "fixtures" / "beta-quantiles.json"
PROBABILITIES = [0.001, 0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95, 0.999]
EXTRA_SHAPES = [(0.5, 0.5), (0.7, 3.2), (2.5, 2.5), (30, 2), (2, 30), (120, 80)]


def shapes():
    """List the (a, b) pairs to tabulate.

    Returns
    -------
    Posterior shapes for n up to 40 tested clusters, then the extra shapes.
    """
    pairs = []
    for n in range(0, 41):
        for k in range(0, n + 1):
            if n <= 12 or k in (0, 1, n // 2, n - 1, n):
                pairs.append((1 + k, 1 + n - k))
    return sorted(set(pairs)) + EXTRA_SHAPES


def main():
    """Compute the quantiles and CDF values and write the JSON file.

    Returns
    -------
    None. Prints the number of cases written.
    """
    cases = []
    for a, b in shapes():
        quantiles = [float(stats.beta.ppf(p, a, b)) for p in PROBABILITIES]
        cdf = [[x, float(special.betainc(a, b, x))] for x in (0.01, 0.2, 0.5, 0.8, 0.99)]
        cases.append({"a": a, "b": b, "quantiles": quantiles, "cdf": cdf})
    data = {"probabilities": PROBABILITIES, "cases": cases}
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, indent=1) + "\n")
    print(f"wrote {len(cases)} cases to {OUT}")


if __name__ == "__main__":
    main()
