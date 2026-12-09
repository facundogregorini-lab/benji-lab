// One-off deployment smoke test, no market data, no portfolio context, no orders.
import OpenAI from "openai";
const model = "gpt-6.2-astra";
const ceiling = 0.06;
const maxOutput = 512;
const key = process.env.OPENAI_API_KEY;
const result = { model, ceiling_usd: ceiling, model_access: false, count_endpoint: false, function_call: false, structured_output: false, input_tokens: 0, output_tokens: 0, estimated_usd: 0 };
let step = "configuration";
try {
  if (!key) throw new Error("missing_key");
  if (process.env.KILL_SWITCH !== "true" || process.env.ALLOW_MOCKS !== "false") throw new Error("unsafe_environment");
  const api = new OpenAI({ apiKey: key, maxRetries: 0, timeout: 45000 });
  step = "model_access";
  const m = await api.models.retrieve(model);
  result.model_access = m.id === model;
  if (!result.model_access) throw new Error("unexpected_model");
  const tools = [{type:"function", name:"smoke_check",description:"Return a fixed diagnostic marker. No external access.",parameters:{type:"object",properties:{},required:[],additionalProperties:false},strict:true}];
  const text = {format:{type:"json_schema",name:"smoke_result",schema:{type:"object",properties:{status:{type:"string",enum:["ok"]}},required:["status"],additionalProperties:false},strict:true}};
  const base = {model,instructions:"Call smoke_check once when requested. After its result, output status ok in the specified JSON format.",tools,text,reasoning:{effort:"low"},max_output_tokens:maxOutput,store:true,parallel_tool_calls:false};
  const input = [{role:"user",content:"Run the harmless connectivity check."}];
  const checkBudget = async (input, previous_response_id) => {
    step = "count_tokens";
    const c = await api.responses.inputTokens.count({model,instructions:base.instructions,tools,text,input,...(previous_response_id?{previous_response_id}:{})});
    result.count_endpoint = Number.isInteger(c.input_tokens);
    if (!result.count_endpoint || result.estimated_usd + (c.input_tokens*18+maxOutput*40)/1e6 > ceiling) throw new Error("budget_guard");
  };
  const record = (r) => {
    const u=r.usage;
    if (!u) throw new Error("missing_usage");
    const i=u.input_tokens||0,o=u.output_tokens||0,cache=u.input_tokens_details?.cached_tokens||0,write=u.input_tokens_details?.cache_write_tokens||0;
    result.input_tokens+=i; result.output_tokens+=o;
    result.estimated_usd+=((i-cache)*8+cache*0.4+write*10+o*40)/1e6;
    result.model_resolved=r.model;
    if (result.estimated_usd>ceiling) throw new Error("budget_guard");
  };
  await checkBudget(input);
  step="function_call";
  const first=await api.responses.create({...base,input,tool_choice:{type:"function",name:"smoke_check"}});
  record(first);
  const call=first.output.find(x=>x.type==="function_call"&&x.name==="smoke_check");
  if (!call || first.status!=="completed") throw new Error("missing_function");
  result.function_call=true;
  const outputs=[{type:"function_call_output",call_id:call.call_id,output:JSON.stringify({status:"ok"})}];
  await checkBudget(outputs,first.id);
  step="structured_output";
  const second=await api.responses.create({...base,input:outputs,previous_response_id:first.id,tool_choice:"none"});
  record(second);
  result.structured_output=second.status==="completed"&&JSON.parse(second.output_text).status==="ok";
  if (!result.structured_output) throw new Error("invalid_output");
  console.log("BENJI_OPENAI_SMOKE "+JSON.stringify({...result,success:true}));
} catch(e) {
  // Never print error body, stack, request headers, or credentials.
  console.log("BENJI_OPENAI_SMOKE "+JSON.stringify({...result,success:false,step,http_status:typeof e?.status==="number"?e.status:null,error_code:typeof e?.code==="string"&&/^[a-z_0-9-]+$/.test(e.code)?e.code:null}));
  process.exitCode=1;
}
