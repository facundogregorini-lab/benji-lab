// Read-only diagnostic: only GET requests, fixed paper and market-data hosts.
const key=process.env.ALPACA_API_KEY_ID, secret=process.env.ALPACA_API_SECRET_KEY;
const result={paper_host:"paper-api.alpaca.markets",checks:{},success:false};
async function check(name,host,path,validate){
  try{
    const r=await fetch("https://"+host+path,{method:"GET",redirect:"error",headers:{"APCA-API-KEY-ID":key,"APCA-API-SECRET-KEY":secret,Accept:"application/json"},signal:AbortSignal.timeout(15000)});
    if(!r.ok){result.checks[name]={ok:false,http_status:r.status};return;}
    result.checks[name]=validate(await r.json());
  }catch{result.checks[name]={ok:false,reason:"request_or_validation_failed"};}
}
try{
 if(!key||!secret||process.env.KILL_SWITCH!=="true"||process.env.ALLOW_MOCKS!=="false")throw new Error("unsafe_or_missing_configuration");
 const paper="paper-api.alpaca.markets",data="data.alpaca.markets";
 await check("account",paper,"/v2/account",a=>({ok:a.status==="ACTIVE"&&!a.trading_blocked&&!a.account_blocked&&a.currency==="USD"&&Number(a.cash)>=10000,status:a.status,currency:a.currency,cash_usd:Number(a.cash),equity_usd:Number(a.equity),trading_blocked:a.trading_blocked,account_blocked:a.account_blocked}));
 await check("positions",paper,"/v2/positions",a=>({ok:Array.isArray(a)&&a.length===0,count:a.length}));
 await check("orders",paper,"/v2/orders?status=open&limit=500",a=>({ok:Array.isArray(a)&&a.length===0,count:a.length}));
 await check("clock",paper,"/v2/clock",a=>({ok:Number.isFinite(Date.parse(a.timestamp)),market_open:a.is_open,next_open:a.next_open}));
 await check("asset",paper,"/v2/assets/SPY",a=>({ok:a.tradable===true&&a.status==="active",tradable:a.tradable,fractionable:a.fractionable}));
 const latest=process.env.ALPACA_DATA_FEED_LATEST||"iex";
 const historical=process.env.ALPACA_DATA_FEED_HISTORICAL||"sip";
 if(!["iex","sip","delayed_sip"].includes(latest)||!["iex","sip"].includes(historical))throw new Error("invalid_feed");
 await check("latest_trade",data,"/v2/stocks/trades/latest?symbols=SPY&feed="+latest,a=>({ok:Number.isFinite(a.trades?.SPY?.p)&&a.trades.SPY.p>0&&Number.isFinite(Date.parse(a.trades.SPY.t)),feed:latest,price:a.trades?.SPY?.p,timestamp:a.trades?.SPY?.t}));
 const end=new Date(Date.now()-86400000),start=new Date(end.getTime()-10*86400000);
 const query=new URLSearchParams({symbols:"SPY,AAPL",timeframe:"1Day",start:start.toISOString(),end:end.toISOString(),adjustment:"all",feed:historical,limit:"100"});
 await check("historical_bars",data,"/v2/stocks/bars?"+query,a=>({ok:["SPY","AAPL"].every(s=>Array.isArray(a.bars?.[s])&&a.bars[s].length>=3&&a.bars[s].every(b=>Number.isFinite(b.c)&&b.c>0)),feed:historical,spy_count:a.bars?.SPY?.length||0,aapl_count:a.bars?.AAPL?.length||0,adjustment:"all"}));
 await check("news",data,"/v1beta1/news?symbols=SPY,AAPL&limit=5&include_content=false",a=>({ok:Array.isArray(a.news),count:a.news?.length||0}));
 result.success=Object.values(result.checks).every(c=>c.ok);
}catch{result.reason="unsafe_or_missing_configuration";}
console.log("BENJI_ALPACA_SMOKE "+JSON.stringify(result));
if(!result.success)process.exitCode=1;
