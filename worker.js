export default {
  async fetch(request, env) {
    // RD_TOKEN is stored as a Cloudflare Worker Secret, never in source code.
    // Set it via: wrangler secret put RD_TOKEN
    // Or in the Cloudflare dashboard: Worker → Settings → Variables → Secret

    // RD_KV is a Cloudflare KV namespace binding.
    // Set it up in: Worker → Settings → Bindings → KV Namespace → variable name: RD_KV

    const allowedOrigins = [
      "https://aldenongjingyi.github.io",
    ];

    const origin = request.headers.get("Origin");

    if (origin && !allowedOrigins.includes(origin)) {
      return new Response(JSON.stringify({ error: "Forbidden" }), {
        status: 403,
        headers: { "Content-Type": "application/json" },
      });
    }

    const corsHeaders = {
      "Access-Control-Allow-Origin": origin ?? allowedOrigins[0],
      "Access-Control-Allow-Methods": "GET",
      "Content-Type": "application/json",
    };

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
      const headers = { Authorization: `Bearer ${env.RD_TOKEN}` };
      const base = "https://api.real-debrid.com/rest/1.0";

      // Fetch traffic and active torrents in parallel
      const [trafficRes, torrentRes] = await Promise.all([
        fetch(`${base}/traffic`, { headers }),
        fetch(`${base}/torrents`, { headers }),
      ]);

      // --- Signal 1: Traffic delta ---
      // Compare current total bytes transferred against the last stored value.
      // If bytes increased by more than 500 KB in one poll interval, someone is streaming.
      let trafficActive = false;

      if (trafficRes.ok && env.RD_KV) {
        const traffic = await trafficRes.json();

        // Sum bytes across all hosters for today
        const currentBytes = Object.values(traffic).reduce(
          (sum, hoster) => sum + (hoster.bytes ?? 0),
          0
        );

        const stored = await env.RD_KV.get("last_bytes");
        const lastBytes = stored ? parseInt(stored) : null;

        // Always update the stored value for next poll
        await env.RD_KV.put("last_bytes", currentBytes.toString());

        if (lastBytes !== null) {
          const delta = currentBytes - lastBytes;
          trafficActive = delta > 500_000; // 500 KB threshold filters out noise
        }
      }

      // --- Signal 2: Active torrent status ---
      // Catches non-cached content being fetched from the torrent network.
      const activeStatuses = ["downloading", "uploading", "compressing", "queued"];
      let torrentActive = false;

      if (torrentRes.ok) {
        const torrents = await torrentRes.json();
        torrentActive = torrents.some(item => activeStatuses.includes(item.status));
      }

      return new Response(
        JSON.stringify({ active: trafficActive || torrentActive }),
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
