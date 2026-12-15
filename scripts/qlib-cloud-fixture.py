"""Cloud CI fixture only. Creates synthetic binary Qlib data, not market observations."""
import hashlib
import json
import tempfile
from pathlib import Path
import numpy as np
import pandas as pd
from subprocess import run
import sys

with tempfile.TemporaryDirectory() as directory:
    root = Path(directory)
    provider = root / "provider"
    for folder in ("calendars", "instruments", "features"):
        (provider / folder).mkdir(parents=True)
    dates = pd.bdate_range("2020-01-01", periods=650).strftime("%Y-%m-%d").tolist()
    (provider / "calendars/day.txt").write_text("\n".join(dates) + "\n")
    symbols = [f"FIXTURE{i:02d}" for i in range(12)]
    (provider / "instruments/all.txt").write_text("".join(f"{s}\t{dates[0]}\t{dates[-1]}\n" for s in symbols))
    x = np.arange(len(dates), dtype=float)
    for i, symbol in enumerate(symbols):
        folder = provider / "features" / symbol.lower()
        folder.mkdir()
        op = 100 + x * .02 + 3 * np.sin(x / (7 + i) + i)
        cl = op * (1 + .005 * np.cos(x / (3 + i) + i))
        for field, values in (("open", op), ("close", cl)):
            np.concatenate(([0], values)).astype("<f4").tofile(folder / f"{field}.day.bin")
    files = {str(p.relative_to(provider)): hashlib.sha256(p.read_bytes()).hexdigest() for p in provider.rglob("*") if p.is_file()}
    manifest = root / "manifest.json"
    manifest.write_text(json.dumps({"verified": True, "region": "us", "files": files, "membership": [{"date": d, "symbol": s} for d in dates for s in symbols], "classification": "synthetic fixture only"}))
    result = run([sys.executable, str(Path(__file__).with_name("qlib-research.py")), "--provider", str(provider), "--manifest", str(manifest), "--start", dates[0], "--train-end", dates[399], "--test-start", dates[400], "--test-end", dates[-1]], check=False, capture_output=True, text=True)
    if result.returncode:
        print(result.stderr[-12000:], file=sys.stderr)
        raise SystemExit(result.returncode)
    output = json.loads(result.stdout.strip().splitlines()[-1])
    assert output["promotion_allowed"] is False and output["test_sessions"] >= 60
    print(json.dumps({"fixture": "synthetic; not market performance", "qlib_execution": "passed", "train_sessions": output["train_sessions"], "test_sessions": output["test_sessions"], "rank_ic_sessions": output["rank_ic_sessions"]}))
