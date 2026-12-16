"""Bounded offline benchmark for the frozen Benji intraday factor panel.
Input: JSON rows with day index, symbol, six causal features and realized return.
No external connections, LLM or broker. Test split already exploratory, never holdout.
"""
import json, sys, numpy as np
from lightgbm import LGBMRegressor
from xgboost import XGBRegressor
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
def evaluate(rows):
    if any(not 0 <= r["day"] < 107 for r in rows):
        raise ValueError("holdout forbidden")
    train=[r for r in rows if r["day"]<70]
    test=[r for r in rows if r["day"]>=70]
    X=np.array([r["x"] for r in train]); y=np.array([r["y"] for r in train])
    Xt=np.array([r["x"] for r in test])
    assert len(train)==1400 and len(test)==740 and np.isfinite(X).all() and np.isfinite(y).all() and np.isfinite(Xt).all()
    models={"ridge":make_pipeline(StandardScaler(),Ridge(alpha=10.0)),
            "lightgbm":LGBMRegressor(n_estimators=60,max_depth=3,num_leaves=7,learning_rate=.05,min_child_samples=40,random_state=20261215,n_jobs=1,verbosity=-1),
            "xgboost":XGBRegressor(n_estimators=60,max_depth=3,learning_rate=.05,min_child_weight=40,random_state=20261215,n_jobs=1,tree_method="hist")}
    predictions={"momentum":Xt[:,0]}
    for name, model in models.items():
        model.fit(X,y)
        predictions[name]=model.predict(Xt)
    def metrics(p):
        vals={k:np.ones(37) for k in (0,10,25)}; gross=[]
        for i in range(0,len(test),5):
            g=test[i:i+5]
            assert len({(r["day"],r["group"]) for r in g})==1 and len({r["symbol"] for r in g})==5
            order=sorted(range(5),key=lambda j:(-float(p[i+j]),g[j]["symbol"]))
            l,s=g[order[0]],g[order[-1]]
            ret=.5*(l["y"]-s["y"]); gross.append(ret)
            for cost in vals:
                vals[cost][l["day"]-70]*=1+ret-cost/10000*(2+.5*(l["y"]+s["y"]))
        return {"grossBpsPerPair":float(np.mean(gross)*10000),"pairs":len(gross),"returnPctByCost":{str(k):float((np.prod(v)-1)*100) for k,v in vals.items()}}
    return {"protocol":"benji-tree-benchmark-v1","trainRows":len(train),"validationRows":len(test),"metrics":{k:metrics(v) for k,v in predictions.items()},"classification":"exploratory","promotionAllowed":False,"holdoutRead":False,"aiCostUsd":0}
if __name__=="__main__":
    print(json.dumps(evaluate(json.load(sys.stdin)),allow_nan=False))
