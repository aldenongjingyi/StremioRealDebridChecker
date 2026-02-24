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
      "Access-Control-Allow-Methods": "GET, POST",
      "Access-Control-Allow-Headers": "Content-Type",
      "Content-Type": "application/json",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    // POST /  →  manually mark as free by clearing the stream timer.
    // We keep last_download_id so the next poll doesn't mistake the same
    // download link for a new stream and immediately flip back to IN USE.
    if (request.method === "POST" && env.RD_KV) {
      await Promise.all([
        env.RD_KV.delete("stream_started_at"),
        env.RD_KV.delete("last_download_generated"),
      ]);
      return new Response(JSON.stringify({ cleared: true }), { headers: corsHeaders });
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

      // Fetch downloads and active torrents in parallel
      const [dlRes, torrentRes] = await Promise.all([
        fetch(`${base}/downloads`, { headers }),
        fetch(`${base}/torrents`, { headers }),
      ]);

      // --- Signal 1: New download link detected ---
      // When Stremio starts a stream, RD generates a download link.
      // We store the latest link ID in KV. If a new one appears, record the time.
      // Show IN USE for 4 hours from when we first detected the stream.
      // This means the clock resets each time a new episode/file is opened.
      let downloadActive = false;

      if (dlRes.ok && env.RD_KV) {
        const downloads = await dlRes.json();
        const latest = downloads[0];

        if (latest) {
          const [storedId, storedGenerated, streamStartedAt] = await Promise.all([
            env.RD_KV.get("last_download_id"),
            env.RD_KV.get("last_download_generated"),
            env.RD_KV.get("stream_started_at"),
          ]);

          const latestGenerated = String(latest.generated);
          const isNewLink = latest.id !== storedId;
          const isReOpened = latest.id === storedId && latestGenerated !== storedGenerated;

          if (isNewLink || isReOpened) {
            // New link or same link re-opened (RD reused the ID but updated timestamp)
            await Promise.all([
              env.RD_KV.put("last_download_id", String(latest.id)),
              env.RD_KV.put("last_download_generated", latestGenerated),
              env.RD_KV.put("stream_started_at", String(Date.now())),
            ]);
            downloadActive = true;
          } else if (streamStartedAt) {
            // Same link, same timestamp — check if within 4-hour window
            const elapsed = Date.now() - parseInt(streamStartedAt);
            downloadActive = elapsed < 4 * 60 * 60 * 1000;
          }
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

      const url = new URL(request.url);
      if (url.searchParams.has("debug")) {
        const [storedId, streamStartedAt] = await Promise.all([
          env.RD_KV?.get("last_download_id"),
          env.RD_KV?.get("stream_started_at"),
        ]);
        const elapsed = streamStartedAt
          ? Math.round((Date.now() - parseInt(streamStartedAt)) / 1000 / 60)
          : null;
        return new Response(
          JSON.stringify({
            active: downloadActive || torrentActive,
            downloadActive,
            torrentActive,
            kvBound: !!env.RD_KV,
            lastDownloadId: storedId ?? "not set",
            streamStartedMinutesAgo: elapsed ?? "not set",
          }, null, 2),
          { headers: corsHeaders }
        );
      }

      return new Response(
        JSON.stringify({ active: downloadActive || torrentActive }),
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
