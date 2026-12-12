// Cloudflare Pages. Keep both secrets exclusively in server bindings.
export async function onRequest({request, env}) {
  const reply = (status, error) => Response.json({error}, {
    status, headers: {"Cache-Control":"no-store", "X-Campaign-Route":"v5"}
  });
  if (request.method !== "POST") return reply(405, "POST required");
  const token = env.CAMPAIGN_TOKEN ?? env.Campaign_Token;
  if (!token || token.length < 32 || !env.OPENROUTER_API_KEY)
    return reply(503, "Campaign unavailable");
  if (request.headers.get("Authorization") !== "Bearer " + token)
    return reply(401, "Unauthorized");
  if (Number(request.headers.get("Content-Length")) > 8000000)
    return reply(413, "Request too large");
  if (request.headers.get("X-Campaign-Check") === "auth")
    return Response.json({authenticated:true}, {headers:{"Cache-Control":"no-store"}});
  const body = await request.json().catch(() => null);
  const messages = body?.messages;
  if (!Array.isArray(messages) || messages.length !== 2 ||
      messages[0]?.role !== "system" || messages[1]?.role !== "user" ||
      typeof messages[0].content !== "string" || !Array.isArray(messages[1].content))
    return reply(400, "Invalid campaign messages");
  const routing = env.CAMPAIGN_MODEL ? {model:env.CAMPAIGN_MODEL} : {
    models:["google/gemma-4-31b-it:free","nvidia/nemotron-3.5-super-vl:free","openrouter/free"]
  };
  let result;
  try {
    result = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method:"POST", redirect:"manual",
      headers: {Authorization:"Bearer " + env.OPENROUTER_API_KEY.trim(), "Content-Type":"application/json"},
      body: JSON.stringify({...routing, messages, response_format:{type:"json_object"}, max_tokens:5000})
    });
  } catch {
    return reply(502, "OpenRouter connection failed before response");
  }
  if (result.status >= 300 && result.status < 400)
    return reply(502, "OpenRouter redirect blocked");
  try {
    const data = await result.json().catch(() => null);
    if (!result.ok || data?.error) {
      const status = result.ok ? Number(data.error.code) : result.status;
      const reason = {
        400:"Request rejected",401:"API key rejected",402:"Credit or spending limit",
        403:"Access denied",404:"No matching endpoint",408:"Timeout",413:"Request too large",
        422:"Invalid input",429:"Rate limited",502:"Provider failure",503:"No available provider",
        504:"Provider timeout"
      }[status] || "Upstream error";
      return reply(status === 429 ? 429 : 502, "OpenRouter " + (Number.isInteger(status) ? status : "error") + " - " + reason);
    }
    if (!data?.choices?.[0]?.message?.content) return reply(502,"OpenRouter returned no content");
    return Response.json(data,{headers:{"Cache-Control":"no-store"}});
  } catch {
    return reply(502, "OpenRouter response processing failed");
  }
}
