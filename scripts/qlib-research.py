"""Read-only Qlib diagnostic using an independently audited, local US provider.
No download, broker, model API, generated code or live execution.
See Microsoft Qlib data documentation for the pinned dump_bin.py workflow.
"""
import argparse
import hashlib
import json
from pathlib import Path

def file_hash(path):
    digest = hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            digest.update(block)
    return digest.hexdigest()

def run(provider, manifest, start, train_end, test_start, test_end):
    import numpy as np
    import pandas as pd
    import qlib
    from qlib.data import D
    from sklearn.linear_model import Ridge

    provider = Path(provider).expanduser().resolve(strict=True)
    m = json.loads(Path(manifest).expanduser().read_text())
    if m.get("verified") is not True or m.get("region") != "us":
        raise ValueError("Independently audited US data manifest required")
    # Hash all listed local files; reject paths escaping the provider root.
    expected = m.get("files", {})
    if not expected:
        raise ValueError("Provider manifest empty")
    actual = {str(p.relative_to(provider)): p for p in provider.rglob("*") if p.is_file()}
    if set(actual) != set(expected):
        raise ValueError("Provider files do not match manifest")
    for key, p in actual.items():
        if not p.resolve().is_relative_to(provider) or file_hash(p) != expected[key]:
            raise ValueError("Provider checksum mismatch")
    membership = pd.DataFrame(m["membership"])
    if set(membership.columns) != {"date", "symbol"} or membership.duplicated().any():
        raise ValueError("Point-in-time membership required")
    membership["date"] = pd.to_datetime(membership["date"])
    if not start < train_end < test_start < test_end:
        raise ValueError("Invalid chronology")
    qlib.init(provider_uri=str(provider), region="us", expression_cache=None, dataset_cache=None, kernels=1)
    fields = ["$close/Ref($close,5)-1", "$close/Ref($close,20)-1", "$close/Mean($close,50)-1", "Std($close/Ref($close,1)-1,20)", "Ref($close,-1)/Ref($open,-1)-1"]
    symbols = sorted(membership.symbol.unique().tolist())
    data = D.features(symbols, fields, start_time=start, end_time=test_end, freq="day")
    data.columns = ["mom5", "mom20", "trend50", "vol20", "label"]
    data = data.reset_index().rename(columns={"datetime": "date", "instrument": "symbol"})
    data["date"] = pd.to_datetime(data["date"])
    data = data.merge(membership, on=["date", "symbol"], how="inner").replace([np.inf,-np.inf], np.nan).dropna()
    # Purge the last training signal because its label requires the next session.
    train = data[data.date < pd.Timestamp(train_end)]
    test = data[(data.date >= pd.Timestamp(test_start)) & (data.date < pd.Timestamp(test_end))]
    if train.date.nunique() < 252 or test.date.nunique() < 60:
        raise ValueError("Insufficient independent chronological coverage")
    features = ["mom5", "mom20", "trend50", "vol20"]
    model = Ridge(alpha=1.0)
    model.fit(train[features], train["label"])
    test = test.copy()
    test["prediction"] = model.predict(test[features])
    # Diagnostic only; no portfolio backtest or performance claim.
    ic = []
    for _, group in test.groupby("date"):
        if len(group) >= 10:
            v = group["prediction"].rank().corr(group["label"].rank())
            if pd.notna(v):
                ic.append(float(v))
    if not ic:
        raise ValueError("No valid cross-sectional rank IC")
    print(json.dumps({"protocol": "benji-qlib-ridge-v1", "classification": "exploratory", "train_sessions": int(train.date.nunique()), "test_sessions": int(test.date.nunique()), "rank_ic_mean": float(np.mean(ic)), "rank_ic_sessions": len(ic), "ai_cost_usd": 0, "promotion_allowed": False, "limitations": "Requires audited point-in-time membership, adjustment and calendar. Rank IC is not portfolio performance."}, allow_nan=False))

if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for name in ("provider", "manifest", "start", "train-end", "test-start", "test-end"):
        parser.add_argument("--" + name, required=True)
    args = parser.parse_args()
    run(args.provider, args.manifest, args.start, args.train_end, args.test_start, args.test_end)
