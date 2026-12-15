"""Real-data Qlib exploratory diagnostic, executed in a bounded private cloud worker.
No orders, external model calls, credentials in logs, or claim of independent PIT data.
Input is a checksum-verified private fixed-sector panel. Parquet is a derived private object.
"""
import argparse
import gzip
import hashlib
import json
import os
import tempfile
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.parse import urlsplit
import numpy as np
import pandas as pd
import duckdb

SYMBOLS = ["SPY","XLB","XLC","XLE","XLF","XLI","XLK","XLP","XLRE","XLU","XLV","XLY"]
HOST = "br-cool-bar-am13en6k.storage.c-5.us-east-1.aws.neon.tech"
def checked_url(name):
    url = os.environ[name]
    u = urlsplit(url)
    if u.scheme != "https" or u.hostname != HOST or not u.path.startswith("/benji-research-archive/") or not u.query:
        raise ValueError("Invalid private object URL")
    return url

def fetch_private(name, limit):
    with urlopen(Request(checked_url(name), method="GET"), timeout=25) as r:
        data = r.read(limit + 1)
    if len(data) > limit:
        raise ValueError("Private object exceeds size bound")
    return data

def checksum(data):
    return hashlib.sha256(data).hexdigest()

def stats(values):
    r = np.asarray(values, dtype=float)
    nav = np.cumprod(np.r_[1.0, 1+r])
    dd = 1-nav/np.maximum.accumulate(nav)
    sd = r.std()
    return {"returnPct": float((nav[-1]-1)*100), "drawdownPct": float(dd.max()*100), "sharpe": float(r.mean()/sd*np.sqrt(252)) if sd>0 else None, "sessions": len(r)}

def execute(root, panel, content_hash):
    import qlib
    from qlib.data import D
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler
    from sklearn.linear_model import Ridge

    if panel.get("protocol") != "fixed-sector-etf-panel-v1" or panel.get("symbols") != SYMBOLS or panel.get("classification") != "exploratory":
        raise ValueError("Unexpected panel protocol")
    dates = panel["dates"]
    if len(dates) != 1997 or dates != sorted(set(dates)) or dates[0] != "2019-01-02" or dates[-1] != "2026-12-10":
        raise ValueError("Invalid calendar")
    frames = []
    provider = root / "provider"
    for directory in ("calendars","instruments","features"):
        (provider/directory).mkdir(parents=True)
    (provider/"calendars/day.txt").write_text("\n".join(dates)+"\n")
    (provider/"instruments/all.txt").write_text("".join(f"{s}\t{dates[0]}\t{dates[-1]}\n" for s in SYMBOLS))
    for s in SYMBOLS:
        frame = pd.DataFrame(panel["series"][s])
        cols = ["open","high","low","close","volume"]
        if frame.date.tolist() != dates or not np.isfinite(frame[cols].values).all() or (frame[cols]<=0).any().any():
            raise ValueError("Incomplete or invalid price data")
        frame["symbol"] = s
        frames.append(frame)
        folder = provider/"features"/s.lower()
        folder.mkdir()
        for f in cols:
            np.concatenate(([0], frame[f].values)).astype("<f4").tofile(folder/f"{f}.day.bin")
    parquet = root/"panel.parquet"
    full = pd.concat(frames, ignore_index=True)
    full.to_parquet(parquet, index=False, compression="zstd")
    with duckdb.connect(":memory:") as con:
        count, names, days = con.execute("select count(*), count(distinct symbol), count(distinct date) from read_parquet(?)", [str(parquet)]).fetchone()
    if (count,names,days) != (len(SYMBOLS)*len(dates),len(SYMBOLS),len(dates)):
        raise ValueError("Parquet validation failed")
    qlib.init(provider_uri=str(provider), region="us", expression_cache=None, dataset_cache=None, kernels=1)
    features = ["mom5","mom20","trend50","vol20","volratio"]
    expressions = ["$close/Ref($close,5)-1","$close/Ref($close,20)-1","$close/Mean($close,50)-1","Std($close/Ref($close,1)-1,20)","$volume/Mean($volume,20)-1","Ref($close,-1)/Ref($open,-1)-1"]
    df = D.features(SYMBOLS[1:], expressions, start_time=dates[0], end_time=dates[-1], freq="day")
    df.columns=features+["label"]
    df=df.reset_index().rename(columns={"datetime":"date","instrument":"symbol"})
    df["date"]=pd.to_datetime(df["date"]).dt.strftime("%Y-%m-%d")
    df=df.replace([np.inf,-np.inf],np.nan).dropna()
    counts=df.groupby("date").symbol.nunique()
    eligible_dates=set(counts[counts==11].index)
    calendar=dates[:-1] # last signal cannot have a next-session realized label
    first=next(i for i,d in enumerate(calendar) if d>="2023-01-01")
    market=full[full.symbol=="SPY"].set_index("date")
    records=[]
    folds=0
    # Fixed rolling training; one signal purge so a training label cannot cross into test.
    for i in range(first,len(calendar),63):
        train_dates=calendar[i-505:i-1]
        test_dates=calendar[i:min(i+63,len(calendar))]
        if len(test_dates)<20:
            break
        if any(d not in eligible_dates for d in train_dates+test_dates):
            raise ValueError("Missing cross-sectional coverage")
        train=df[df.date.isin(train_dates)]
        test=df[df.date.isin(test_dates)].copy()
        model=make_pipeline(StandardScaler(),Ridge(alpha=1.0))
        model.fit(train[features],train["label"])
        test["score"]=model.predict(test[features])
        for date,g in test.groupby("date",sort=True):
            if len(g)!=11:
                raise ValueError("Invalid cross section")
            ordered=g.sort_values(["score","symbol"],ascending=[False,True])
            realized=dates[dates.index(date)+1]
            spy=float(market.loc[realized,"close"]/market.loc[realized,"open"]-1)
            rankic=g.score.rank().corr(g.label.rank())
            records.append((date,realized,float(ordered.head(3).label.mean()),float(g.label.mean()),spy,float(rankic) if pd.notna(rankic) else None))
        folds+=1
    if len(records)<252 or len(set(r[0] for r in records))!=len(records):
        raise ValueError("Insufficient evaluation")
    def net(ret,bps):
        c=bps/10000
        return (1+ret)*(1-c)/(1+c)-1
    def scenario(bps):
        return {k:stats([net(r[j],bps) for r in records]) for j,k in [(2,"ridgeTop3"),(3,"equalSector"),(4,"spyIntraday")]}
    ic=[r[5] for r in records if r[5] is not None]
    data=parquet.read_bytes()
    if len(data)>2_000_000:
        raise ValueError("Parquet size exceeds bound")
    # The URLs are operation-specific, short-lived and never printed or persisted.
    put=Request(checked_url("BENJI_PARQUET_PUT"),data=data,method="PUT",headers={"Content-Type":"application/octet-stream"})
    with urlopen(put,timeout=25) as r:
        if r.status not in (200,201,204):
            raise ValueError("Parquet upload failed")
    back=fetch_private("BENJI_PARQUET_GET",2_000_000)
    if checksum(back)!=checksum(data):
        raise ValueError("Parquet read-back failed")
    return {"protocol":"benji-qlib-sector-ridge-walkforward-v1","classification":"exploratory","panelId":panel["id"],"sourceContentSha256":content_hash,"parquetSha256":checksum(data),"parquetBytes":len(data),"observations":count,"symbols":names,"folds":folds,"firstSignal":records[0][0],"lastRealized":records[-1][1],"meanRankIC":float(np.mean(ic)) if ic else None,"rankICSessions":len(ic),"base10bpsPerSide":scenario(10),"stress25bpsPerSide":scenario(25),"aiCostUsd":0,"promotionAllowed":False,"limitations":["Fixed surviving sector ETFs, not PIT SP500 membership","Same-provider adjusted data, no independent historical data audit","Intraday open-to-close, long equal weights, illustrative costs; no realistic bid/ask or fill","Historical walk-forward is exploratory and cannot establish future alpha"]}

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--panel-id",required=True)
    parser.add_argument("--content-sha256",required=True)
    a=parser.parse_args()
    blob=fetch_private("BENJI_PANEL_GET",1_000_000)
    if checksum(blob)!=a.content_sha256:
        raise ValueError("Source checksum mismatch")
    with gzip.GzipFile(fileobj=__import__("io").BytesIO(blob)) as stream:
        data=stream.read(10_000_001)
    if len(data)>10_000_000:
        raise ValueError("Expanded panel too large")
    panel=json.loads(data)
    if panel.get("id")!=a.panel_id:
        raise ValueError("Panel identity mismatch")
    with tempfile.TemporaryDirectory() as tmp:
        result=execute(Path(tmp),panel,a.content_sha256)
    print(json.dumps(result,allow_nan=False,separators=(",",":")))

if __name__=="__main__":
    try:
        main()
    except Exception as exc:
        # Do not leak presigned URLs or payloads through tracebacks.
        print(json.dumps({"status":"blocked","errorType":type(exc).__name__}))
        raise SystemExit(1)
