"""Rendered-page checks in headless Chrome: the dashboard builds without script errors
and shows no NaN / undefined / Infinity anywhere."""
import os
import pathlib
import re
import subprocess

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[1]
CHROME = os.environ.get("CHROME", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
pytestmark = pytest.mark.skipif(not pathlib.Path(CHROME).exists(), reason="Chrome not available")


@pytest.fixture(scope="module")
def dom():
    r = subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--window-size=1440,900", "--dump-dom",
                        "file://" + str(ROOT / "index.html")], capture_output=True, text=True, timeout=120)
    return r.stdout


def text(dom):
    t = re.sub(r"<script.*?</script>", " ", dom, flags=re.S)
    return re.sub(r"<[^>]+>", " ", t)


def test_renders_all_ranked_markets(dom):
    assert len(re.findall(r'class="cb-row"', dom)) == 43          # 44 markets minus the US home market
    assert "Top 8 cut-off" in dom


def test_no_broken_values(dom):
    t = text(dom)
    for bad in ("NaN", "undefined", "Infinity", "null%"):
        assert bad not in t, bad


def test_key_panels_filled(dom):
    assert 'id="cb-finding-h" class="cb-headline">The largest consumer markets' in dom
    assert "Incremental contribution" in dom
    assert "Change in contribution" in dom
    assert "Investigate <strong>India</strong>" in dom
    assert "Hypothetical" in dom
    assert "Not affiliated" in dom
