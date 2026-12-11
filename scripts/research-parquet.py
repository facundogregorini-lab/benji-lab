"""Convert verified local research archives to queryable Parquet, without network access.
Install DuckDB in a local virtualenv. Run with an explicit directory outside Git.
The source archives and their sidecars remain immutable; partial data stays partial.
"""
import argparse
import gzip
import hashlib
import json
import os
from pathlib import Path
import tempfile

def sql_literal(value):
    return "'" + str(value).replace("'", "''") + "'"

def convert(root, output, dataset):
    import duckdb
    root, output = Path(root).expanduser(), Path(output).expanduser()
    output.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect(":memory:")
    con.execute("SET memory_limit='2GB'")
    con.execute("SET threads=2")
    count = 0
    expected = {"sp500_daily_10y_v2":352,"sp500_ohlcvw_10y_v1":352,"sp500_sec_pit_10y_v1":809}
    converted = []
    for sidecar in sorted(root.glob("*.meta.json")):
        m = json.loads(sidecar.read_text())
        if m["dataset"] != dataset:
            continue
        stem = hashlib.sha256((m["dataset"]+"\0"+m["chunk_key"]).encode()).hexdigest()
        if sidecar.name != stem+".meta.json" or m["file"] != stem+".json.gz":
            raise ValueError("Invalid archive identity")
        raw = gzip.decompress((root/m["file"]).read_bytes())
        if hashlib.sha256(raw).hexdigest()!=m["sha256"] or len(raw)!=int(m["bytes"]):
            raise ValueError("Archive checksum mismatch: "+m["chunk_key"])
        p = json.loads(raw)
        if dataset == "sp500_daily_10y_v2":
            rows = [dict(r,adjustment=adjustment) for key,adjustment in (("adjusted","all"),("raw","raw")) for r in p[key]]
        elif dataset == "sp500_ohlcvw_10y_v1":
            rows = [dict(r,adjustment="all") for r in p["bars"]]
        elif dataset == "sp500_sec_pit_10y_v1":
            rows = [dict(f,cik=p["cik"]) for f in p["frames"]]
        else:
            raise ValueError("Unsupported conversion dataset")
        if len(rows)!=int(m["observations"]):
            raise ValueError("Observation count mismatch: "+m["chunk_key"])
        if not rows:
            converted.append({"chunk_key":m["chunk_key"],"rows":0,"sha256":m["sha256"]})
            continue
        if dataset.startswith("sp500_daily") or dataset.startswith("sp500_ohlcvw"):
            cols = "{symbol:'VARCHAR', date:'DATE', open:'DOUBLE', high:'DOUBLE', low:'DOUBLE', close:'DOUBLE', volume:'DOUBLE', vwap:'DOUBLE', adjustment:'VARCHAR'}"
        else:
            cols = "{cik:'VARCHAR', signalDate:'DATE', latestFiled:'DATE', latestPeriodEnd:'DATE', derived:'JSON', ttm:'JSON', balance:'JSON'}"
        target = output/(stem+".parquet")
        with tempfile.TemporaryDirectory(dir=output) as tmp:
            ndjson = Path(tmp)/"rows.jsonl"
            stage = Path(tmp)/"rows.parquet"
            with ndjson.open("w",encoding="utf-8") as stream:
                for r in rows:
                    stream.write(json.dumps(r,allow_nan=False,separators=(",",":"))+"\n")
            query = "SELECT *, "+sql_literal(m["dataset"])+" AS dataset, "+sql_literal(m["chunk_key"])+" AS chunk_key, "+sql_literal(m["source"])+" AS source FROM read_json("+sql_literal(ndjson)+",format='newline_delimited',columns="+cols+")"
            con.execute("COPY ("+query+") TO "+sql_literal(stage)+" (FORMAT PARQUET, COMPRESSION ZSTD)")
            actual = con.execute("SELECT count(*) FROM read_parquet("+sql_literal(stage)+")").fetchone()[0]
            if actual != len(rows):
                raise ValueError("Parquet row count mismatch")
            os.replace(stage,target)
        count+=len(rows)
        converted.append({"chunk_key":m["chunk_key"],"rows":len(rows),"sha256":m["sha256"],"parquet":target.name})
    if not converted:
        raise ValueError("No matching verified archives")
    manifest={"dataset":dataset,"chunks":converted,"rows":count,"expected_chunks":expected[dataset],"complete":len(converted)==expected[dataset],"limitations":"Source reconstruction limitations persist. Completeness counts downloaded chunks, not full coverage of all issuers. Nulls are preserved."}
    (output/(dataset+".manifest.json")).write_text(json.dumps(manifest,indent=2))
    print(json.dumps({k:v for k,v in manifest.items() if k!="chunks"},indent=2))
    con.close()

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--input",default="~/benji-research")
    parser.add_argument("--output",default="~/benji-research/parquet")
    parser.add_argument("--dataset",required=True,choices=["sp500_daily_10y_v2","sp500_ohlcvw_10y_v1","sp500_sec_pit_10y_v1"])
    args=parser.parse_args()
    convert(args.input,args.output,args.dataset)
