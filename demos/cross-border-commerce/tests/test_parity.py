"""Parity: the browser implementation (js/model.js, js/ranking.js) must agree with the
independent Python reference (pipeline/model.py) and the pipeline's own ranking.

Needs Google Chrome; skipped if it is not installed (set CHROME to its path).
"""
import html
import json
import os
import pathlib
import random
import re
import subprocess
import sys

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "pipeline"))
import build  # noqa: E402
from model import DEFAULTS, compute  # noqa: E402

CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
pytestmark = pytest.mark.skipif(not pathlib.Path(CHROME).exists(), reason="Chrome not available")


def vectors():
    rng = random.Random(7)
    vs = [dict(DEFAULTS)]
    scen = json.loads((ROOT / "pipeline" / "curated" / "scenarios.json").read_text())["scenarios"]
    vs += [dict(s["inputs"]) for s in scen]
    for _ in range(300):
        v = dict(DEFAULTS)
        v.update(
            attempts=rng.choice([0, 50, 1000, 40000, 250000]), aov=rng.uniform(1, 5000),
            vat=rng.choice([0, 0.05, 0.11, 0.15, 0.2, 0.27]), margin=rng.uniform(0, 1),
            refund=rng.uniform(0, 0.2), convA=rng.uniform(0.05, 1), convB=rng.uniform(0.05, 1),
            apprA=rng.uniform(0.3, 1), apprB=rng.uniform(0.3, 1),
            procA=rng.uniform(0, 0.06), procB=rng.uniform(0, 0.06), procFixA=rng.uniform(0, 0.5), procFixB=rng.uniform(0, 0.5),
            fxA=rng.uniform(0, 0.04), fxB=rng.uniform(0, 0.04), fee=rng.uniform(0, 0.15),
            feeIncludesProcessing=rng.random() < 0.3, cbA=rng.uniform(0, 0.03), cbB=rng.uniform(0, 0.03),
            cbFee=rng.uniform(0, 40), providerAbsorbsChargebacks=rng.random() < 0.3,
            whtA=rng.choice([0, 0.05, 0.15, 0.315]), whtB=rng.choice([0, 0.03]),
            fixedA=rng.uniform(0, 20000), saving=rng.uniform(0, 1), implementation=rng.uniform(0, 100000))
        vs.append(v)
    return vs


@pytest.fixture(scope="module")
def js():
    vs = vectors()
    (ROOT / "tests" / "vectors.js").write_text("window.CB_VECTORS = " + json.dumps(vs) + ";\n")
    dom = subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--dump-dom",
                          "file://" + str(ROOT / "tests" / "parity.html")],
                         capture_output=True, text=True, timeout=120).stdout
    m = re.search(r'<pre id="out">(.*?)</pre>', dom, re.S)
    out = json.loads(html.unescape(m.group(1)))
    assert "error" not in out, out.get("error")
    return vs, out


def close(a, b):
    if a is None or b is None:
        return a is None and b is None
    return abs(a - b) <= 1e-6 * max(1.0, abs(a), abs(b))


def test_model_matches_python_reference(js):
    vs, out = js
    assert len(out["model"]) == len(vs)
    for v, j in zip(vs, out["model"]):
        p = compute(v)
        assert j["ok"]
        assert close(j["A"], p["A"]["contribution"]) and close(j["B"], p["B"]["contribution"])
        assert close(j["delta"], p["delta"])
        assert j["status"] == p["breakEvenStatus"]
        assert close(j["be"], p["breakEvenApproval"])
        assert close(j["maxFee"], p["maxFee"]) and close(j["maxFee12"], p["maxFee12"])
        assert close(j["payback"], p["paybackMonths"])


def test_bridge_sums_to_delta(js):
    _, out = js
    for j in out["model"]:
        assert close(j["bridgeSum"], j["delta"])


def test_invalid_inputs_are_rejected(js):
    _, out = js
    assert out["invalid"] == [False, False, False, False, False]


def test_js_ranking_matches_pipeline(js):
    _, out = js
    payload = json.loads((ROOT / "data" / "markets.json").read_text())
    sens = json.loads((ROOT / "data" / "sensitivity.json").read_text())["schemes_by_home"]
    for home, schemes in out["ranking"].items():
        for name, rows in schemes.items():
            ranks = {iso: rk for iso, rk, _ in rows}
            assert ranks == sens[home][name], (home, name)
    # default scheme scores identical to the pipeline's
    js_default = {iso: sc for iso, _, sc in out["ranking"]["USA"][next(iter(build.SCHEMES))]}
    for m in payload["markets"]:
        if m["by_home"]["USA"]:
            assert js_default[m["iso3"]] == pytest.approx(m["by_home"]["USA"]["score"], abs=1e-9)
