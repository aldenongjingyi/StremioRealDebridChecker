export default {
  async fetch(request, env) {
    // RD_TOKEN is stored as a Cloudflare Worker Secret, never in source code.
    // Set it via: wrangler secret put RD_TOKEN
    // Or in the Cloudflare dashboard: Worker → Settings → Variables → Secret

    const allowedOrigins = [
      "https://aldenongjingyi.github.io",
    ];

    const origin = request.headers.get("Origin");
    const corsOrigin = allowedOrigins.includes(origin) ? origin : allowedOrigins[0];

    const corsHeaders = {
      "Access-Control-Allow-Origin": corsOrigin,
      "Access-Control-Allow-Methods": "GET",
      "Content-Type": "application/json",
    };

    // Handle CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    if (!env.RD_TOKEN) {
      return new Response(
        JSON.stringify({ error: "RD_TOKEN secret not configured" }),
        { status: 500, headers: corsHeaders }
      );
    }

    try {
      const rd = await fetch("https://api.real-debrid.com/rest/1.0/downloads", {
        headers: { Authorization: `Bearer ${env.RD_TOKEN}` },
      });

      if (!rd.ok) {
        return new Response(
          JSON.stringify({ error: `Real-Debrid API error: ${rd.status}` }),
          { status: 502, headers: corsHeaders }
        );
      }

      const data = await rd.json();

      return new Response(
        JSON.stringify({ active: data.length > 0 }),
        { headers: corsHeaders }
      );
    } catch (err) {
      return new Response(
        JSON.stringify({ error: "Failed to reach Real-Debrid" }),
        { status: 500, headers: corsHeaders }
      );
    }
  },
};
