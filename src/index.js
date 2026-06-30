/**
 * Cloudflare Worker for Polarsteps RSS Feed
 */

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    // Support both /trip/:id and /trips/:id, query parameter ?tripid=...,
    // or direct /:id if it looks like a number
    const pathParts = url.pathname.split('/').filter(Boolean);
    let tripid = url.searchParams.get('tripid') || url.searchParams.get('tripId');
    const secret = url.searchParams.get('s') || url.searchParams.get('secret') || '';

    if (!tripid) {
      if (pathParts.length === 2 && (pathParts[0] === 'trip' || pathParts[0] === 'trips')) {
        tripid = pathParts[1];
      } else if (pathParts.length === 1 && /^\d+$/.test(pathParts[0])) {
        tripid = pathParts[0];
      }
    }

    // If no tripid is provided, return a Bad Request error
    if (!tripid) {
      return new Response(JSON.stringify({
        error: "Missing tripid. Use GET /trip/<tripid>?s=<secret> or GET /<tripid>?s=<secret> or query param ?tripid=<tripid>"
      }), {
        status: 400,
        headers: { 
          "Content-Type": "application/json",
          "Access-Control-Allow-Origin": "*"
        }
      });
    }

    try {
      // Fetch trip data from Polarsteps API
      const apiUrl = `https://api.polarsteps.com/trips/${tripid}` + (secret ? `?s=${secret}` : '');
      const response = await fetch(apiUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          'Accept': 'application/json'
        }
      });

      if (!response.ok) {
        if (response.status === 404) {
          return new Response(JSON.stringify({
            error: `Trip not found. If this is a private trip, make sure you provide the secret 's' parameter.`
          }), {
            status: 404,
            headers: { "Content-Type": "application/json" }
          });
        }
        return new Response(JSON.stringify({
          error: `Failed to fetch trip data from Polarsteps (Status: ${response.status})`
        }), {
          status: response.status,
          headers: { "Content-Type": "application/json" }
        });
      }

      const tripData = await response.json();
      const rssXml = generateRss(tripData, tripid, secret);

      return new Response(rssXml, {
        headers: {
          "Content-Type": "application/xml; charset=utf-8",
          "Cache-Control": "public, max-age=600"
        }
      });

    } catch (error) {
      return new Response(JSON.stringify({
        error: `Internal server error: ${error.message}`
      }), {
        status: 500,
        headers: { "Content-Type": "application/json" }
      });
    }
  }
};

/**
 * Escapes special characters for XML.
 */
function escapeXml(unsafe) {
  if (unsafe === null || unsafe === undefined) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Formats a Unix timestamp or ISO string into a pubDate string.
 */
function formatPubDate(timeVal) {
  try {
    if (!timeVal) return new Date().toUTCString();
    const num = Number(timeVal);
    if (!isNaN(num)) {
      // If the number is in seconds (e.g. less than 100,000,000,000)
      const ms = num < 1e11 ? num * 1000 : num;
      return new Date(ms).toUTCString();
    }
    return new Date(timeVal).toUTCString();
  } catch (e) {
    return new Date().toUTCString();
  }
}

/**
 * Generate RSS feed from Polarsteps trip data.
 */
export function generateRss(trip, tripid, secret) {
  const tripName = escapeXml(trip.name || `Polarsteps Trip ${tripid}`);
  const tripDesc = escapeXml(trip.summary || trip.description || '');
  
  let tripLink = `https://www.polarsteps.com/trips/${tripid}`;
  if (trip.user && trip.user.username && trip.slug) {
    tripLink = `https://www.polarsteps.com/${trip.user.username}/${trip.slug}`;
  }
  if (secret) {
    tripLink += `?s=${secret}`;
  }

  let itemsXml = '';
  const steps = trip.all_steps || [];
  
  // Filter steps: only keep steps with a description or media items
  const validSteps = steps.filter(step => {
    const hasDescription = step.description && step.description.trim().length > 0;
    const hasMedia = step.media && step.media.length > 0;
    return hasDescription || hasMedia;
  });

  // Sort steps: newer steps first (often descending order of time)
  // Check the timestamps of first/last items to confirm, but usually RSS is chronological or reverse-chronological.
  // We sort in descending order (newest first) for standard RSS news feed reader experience.
  validSteps.sort((a, b) => {
    const timeA = a.start_time || a.creation_time || 0;
    const timeB = b.start_time || b.creation_time || 0;
    return timeB - timeA;
  });

  for (const step of validSteps) {
    const stepId = step.id;
    const stepTitle = escapeXml(step.name || step.display_name || (step.location && step.location.name) || `Step ${stepId}`);
    const stepDescRaw = step.description || '';
    const stepTime = step.start_time || step.creation_time;
    const pubDate = formatPubDate(stepTime);
    
    // Construct link to specific step
    let stepLink = `${tripLink}#step-${stepId}`;
    if (trip.user && trip.user.username && trip.slug) {
      stepLink = `https://www.polarsteps.com/${trip.user.username}/${trip.slug}/${stepId}`;
      if (secret) {
        stepLink += `?s=${secret}`;
      }
    }

    // Extract photos/media details
    let mediaHtml = '';
    let enclosureXml = '';
    
    if (step.media && step.media.length > 0) {
      // Use the first media item as enclosure
      const firstMedia = step.media[0];
      const enclosureUrl = firstMedia.path || firstMedia.cdn_path || '';
      
      if (enclosureUrl) {
        let mimeType = 'image/jpeg';
        if (firstMedia.type === 1 || enclosureUrl.endsWith('.mp4') || enclosureUrl.endsWith('.mov')) {
          mimeType = 'video/mp4';
        }
        enclosureXml = `<enclosure url="${escapeXml(enclosureUrl)}" type="${mimeType}" length="0" />`;
      }

      // Format all media elements for feed body
      for (const m of step.media) {
        const mUrl = m.path || m.cdn_path;
        if (!mUrl) continue;

        if (m.type === 1 || mUrl.endsWith('.mp4') || mUrl.endsWith('.mov') || m.duration) {
          const posterAttr = m.large_thumbnail_path ? ` poster="${escapeXml(m.large_thumbnail_path)}"` : '';
          mediaHtml += `<p><video src="${escapeXml(mUrl)}"${posterAttr} controls style="max-width:100%; border-radius:8px;"></video></p>`;
        } else {
          const imgSrc = m.large_thumbnail_path || mUrl;
          mediaHtml += `<p><img src="${escapeXml(imgSrc)}" alt="${stepTitle}" style="max-width:100%; border-radius:8px;" /></p>`;
        }
      }
    }

    const textHtml = stepDescRaw ? `<p>${escapeXml(stepDescRaw).replace(/\n/g, '<br />')}</p>` : '';
    const fullDescription = `${mediaHtml}${textHtml}`;

    itemsXml += `
    <item>
      <title>${stepTitle}</title>
      <link>${escapeXml(stepLink)}</link>
      <guid isPermaLink="false">polarsteps-step-${stepId}</guid>
      <description>${escapeXml(fullDescription)}</description>
      <pubDate>${pubDate}</pubDate>
      ${enclosureXml}
    </item>`;
  }

  const tripStartTime = trip.start_time || trip.creation_time;

  return `<?xml version="1.0" encoding="UTF-8" ?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>${tripName}</title>
    <link>${escapeXml(tripLink)}</link>
    <description>${tripDesc}</description>
    <language>${escapeXml(trip.language || 'en')}</language>
    <pubDate>${formatPubDate(tripStartTime)}</pubDate>
    <lastBuildDate>${new Date().toUTCString()}</lastBuildDate>
    ${itemsXml}
  </channel>
</rss>`;
}
