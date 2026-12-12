// Cloudflare Pages. Keep both secrets exclusively in server bindings.
export async function onRequest({request, env}) {
  const reply = (status, error) => Response.json({error}, {
    status, headers: {"Cache-Control":"no-store", "X-Campaign-Route":"v2"}
  });
  if (request.method !== "POST") return reply(405, "POST required");
  const token = env.CAMPAIGN_TOKEN ?? env.Campaign_Token;
  if (!token || token.length < 32 || !env.OPENROUTER_API_KEY)
    return reply(503, "Campaign unavailable");
  if (request.headers.get("Authorization") !== "Bearer " + token)
    return reply(401, "Unauthorized");
  if (Number(request.headers.get("Content-Length")) > 8000000)
    return reply(413, "Request too large");
  const body = await request.json().catch(() => null);
  const messages = body?.messages;
  if (!Array.isArray(messages) || messages.length !== 2 ||
      messages[0]?.role !== "system" || messages[1]?.role !== "user" ||
      typeof messages[0].content !== "string" || !Array.isArray(messages[1].content))
    return reply(400, "Invalid campaign messages");
  try {
    const result = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method:"POST", redirect:"error",
      headers: {Authorization:"Bearer " + env.OPENROUTER_API_KEY, "Content-Type":"application/json"},
      body: JSON.stringify({model:env.CAMPAIGN_MODEL || "openrouter/free",
        messages, response_format:{type:"json_object"}, max_tokens:5000})
    });
    if (!result.ok) return reply(result.status === 429 ? 429 : 502, "Model unavailable");
    return new Response(result.body, {headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
  } catch {
    return reply(502, "Model unavailable");
  }
}
