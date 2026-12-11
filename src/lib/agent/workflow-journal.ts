import "server-only";
import { sql } from "@/lib/db";
import { fingerprint, type ExecutionJournal } from "./background";

/** Existing server-only cache table; independent durable records avoid rewriting the whole journal. */
export function workflowJournal(runId:string):ExecutionJournal {
  const keyFor=(step:string)=>"agent-workflow:"+runId+":"+fingerprint(step);
  return {
    get:async(step)=>{
      const [row]=await sql()<{value:{payload:string}}[]>`select value from data_cache where key=${keyFor(step)} and source='agent-workflow-v2'`;
      return row?.value.payload??null;
    },
    put:async(step,payload)=>{
      await sql()`insert into data_cache(key,value,source,expires_at)
        values(${keyFor(step)},${sql().json({payload})},'agent-workflow-v2',now()+interval '7 days')
        on conflict(key) do update set value=excluded.value,fetched_at=now(),expires_at=excluded.expires_at
        where data_cache.source='agent-workflow-v2'`;
    },
  };
}
