/**
 * Discover the official Rallies MCP catalog with a bounded Responses API request.
 * This script never approves MCP calls and never sends portfolio or account data.
 * Run manually after supplying an OAuth access token if required by Rallies.
 * Docs: https://developers.openai.com/api/docs/guides/tools-connectors-mcp
 *       https://rallies.ai/rallies-mcp
 */
import OpenAI from "openai";
import { env } from "@/lib/env";

async function main() {
  const e = env();
  if (!e.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY missing");
  const client = new OpenAI({ apiKey: e.OPENAI_API_KEY, maxRetries: 0, timeout: 60_000 });
  const accessToken = process.env.RALLIES_MCP_ACCESS_TOKEN?.trim();
  const response = await client.responses.create({
    model: e.OPENAI_MODEL,
    input: "Inspect the imported Rallies MCP tool catalog only. Never call tools or request private account data. Respond with a brief status.",
    tools: [{
      type: "mcp",
      server_label: "rallies",
      server_url: "https://rallies.ai/mcp",
      require_approval: "always",
      ...(accessToken ? { authorization: accessToken } : {}),
    }],
    max_output_tokens: 1000,
    store: false,
  });
  const catalog = response.output.filter(item => item.type === "mcp_list_tools");
  if (!catalog.length) throw new Error("MCP catalog not imported; check server authentication and availability");
  console.log(JSON.stringify(catalog, null, 2));
  console.log("Discovery only. No approval submitted. Review tool schemas, data timestamps and read-only scope before integration.");
}
main().catch(() => { console.error("Rallies MCP discovery failed. Check OAuth permissions, model availability and provider documentation."); process.exitCode = 1; });
