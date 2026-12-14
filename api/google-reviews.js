/**
 * Vercel Serverless Function — Reseñas Reales de Google (Google Places API New).
 * Lee GOOGLE_PLACES_API_KEY y GOOGLE_PLACE_ID desde Vercel Environment Variables,
 * cachea el resultado 6 horas en Vercel Edge (y opcionalmente en Upstash Redis)
 * para mantenerse 100% dentro del nivel gratuito de Google Maps Platform.
 */

const CACHE_TTL_SECONDS = 21600; // 6 horas

function cleanEnv(name) {
    return (process.env[name] || '').trim().replace(/^["']|["']$/g, '');
}

async function readUpstashCache(key) {
    const url = cleanEnv('UPSTASH_REDIS_REST_URL') || cleanEnv('KV_REST_API_URL');
    const token = cleanEnv('UPSTASH_REDIS_REST_TOKEN') || cleanEnv('KV_REST_API_TOKEN');
    if (!url || !token) return null;
    try {
        const resp = await fetch(url.replace(/\/$/, ''), {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(['GET', key])
        });
        if (!resp.ok) return null;
        const data = await resp.json();
        return data?.result ? JSON.parse(data.result) : null;
    } catch {
        return null;
    }
}

async function writeUpstashCache(key, value) {
    const url = cleanEnv('UPSTASH_REDIS_REST_URL') || cleanEnv('KV_REST_API_URL');
    const token = cleanEnv('UPSTASH_REDIS_REST_TOKEN') || cleanEnv('KV_REST_API_TOKEN');
    if (!url || !token) return;
    try {
        await fetch(url.replace(/\/$/, ''), {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(['SET', key, JSON.stringify(value), 'EX', CACHE_TTL_SECONDS])
        });
    } catch {
        // Silencioso: el caché HTTP de Vercel sigue funcionando
    }
}

async function fetchFromPlacesApiNew(placeId, apiKey) {
    const endpoint = `https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=es`;
    const resp = await fetch(endpoint, {
        headers: {
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask': 'displayName,rating,userRatingCount,googleMapsUri,reviews'
        }
    });

    if (!resp.ok) {
        const errText = await resp.text();
        throw new Error(`Places API (New) ${resp.status}: ${errText}`);
    }

    const data = await resp.json();
    const reviews = Array.isArray(data.reviews)
        ? data.reviews.map((rev) => ({
              authorName: rev.authorAttribution?.displayName || 'Viajero de Google',
              authorPhoto: rev.authorAttribution?.photoUri || '',
              authorUri: rev.authorAttribution?.uri || '',
              rating: Number(rev.rating) || 5,
              relativeTime: rev.relativePublishTimeDescription || 'Reciente',
              publishTime: rev.publishTime || '',
              text: rev.text?.text || rev.originalText?.text || ''
          }))
        : [];

    return {
        name: data.displayName?.text || 'Merlo Aventura',
        rating: Number(data.rating) || 5.0,
        userRatingCount: Number(data.userRatingCount) || reviews.length,
        googleMapsUri:
            data.googleMapsUri ||
            `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}`,
        writeReviewUri: `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`,
        reviews: reviews.filter((r) => r.text && r.rating >= 4).slice(0, 6)
    };
}

async function fetchFromPlacesApiLegacy(placeId, apiKey) {
    const endpoint =
        `https://maps.googleapis.com/maps/api/place/details/json` +
        `?place_id=${encodeURIComponent(placeId)}` +
        `&fields=name,rating,user_ratings_total,url,reviews` +
        `&language=es&reviews_sort=newest` +
        `&key=${encodeURIComponent(apiKey)}`;

    const resp = await fetch(endpoint);
    if (!resp.ok) {
        throw new Error(`Places API (Legacy) HTTP ${resp.status}`);
    }
    const data = await resp.json();
    if (data.status !== 'OK' || !data.result) {
        throw new Error(`Places API (Legacy) status: ${data.status} ${data.error_message || ''}`);
    }

    const r = data.result;
    const reviews = Array.isArray(r.reviews)
        ? r.reviews.map((rev) => ({
              authorName: rev.author_name || 'Viajero de Google',
              authorPhoto: rev.profile_photo_url || '',
              authorUri: rev.author_url || '',
              rating: Number(rev.rating) || 5,
              relativeTime: rev.relative_time_description || 'Reciente',
              publishTime: rev.time ? new Date(rev.time * 1000).toISOString() : '',
              text: rev.text || ''
          }))
        : [];

    return {
        name: r.name || 'Merlo Aventura',
        rating: Number(r.rating) || 5.0,
        userRatingCount: Number(r.user_ratings_total) || reviews.length,
        googleMapsUri:
            r.url || `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}`,
        writeReviewUri: `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`,
        reviews: reviews.filter((rev) => rev.text && rev.rating >= 4).slice(0, 6)
    };
}

module.exports = async function handler(req, res) {
    if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
        return res.status(204).end();
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ error: 'Método no permitido' });
    }

    const apiKey = cleanEnv('GOOGLE_PLACES_API_KEY');
    const placeId = cleanEnv('GOOGLE_PLACE_ID');

    if (!apiKey || !placeId) {
        res.setHeader('Cache-Control', 'public, s-maxage=300');
        return res.status(200).json({
            configured: false,
            reason: 'Falta configurar GOOGLE_PLACES_API_KEY y GOOGLE_PLACE_ID en Vercel Environment Variables',
            googleMapsUri: placeId
                ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}`
                : 'https://www.google.com/maps/search/?api=1&query=Merlo+Aventura+Villa+de+Merlo+San+Luis',
            writeReviewUri: placeId
                ? `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`
                : ''
        });
    }

    const cacheKey = `merlo_aventura:google_reviews:${placeId}`;
    const forceRefresh = req.query?.refresh === '1';

    try {
        if (!forceRefresh) {
            const cached = await readUpstashCache(cacheKey);
            if (cached && cached.reviews) {
                res.setHeader('Cache-Control', `public, s-maxage=${CACHE_TTL_SECONDS}, stale-while-revalidate=43200`);
                return res.status(200).json({ configured: true, cached: true, ...cached });
            }
        }

        let payload;
        try {
            payload = await fetchFromPlacesApiNew(placeId, apiKey);
        } catch (newApiErr) {
            console.warn('[Google Reviews] Places API New falló, intentando Legacy:', newApiErr.message);
            payload = await fetchFromPlacesApiLegacy(placeId, apiKey);
        }

        const finalData = {
            ...payload,
            syncedAt: new Date().toISOString()
        };

        await writeUpstashCache(cacheKey, finalData);

        res.setHeader('Cache-Control', `public, s-maxage=${CACHE_TTL_SECONDS}, stale-while-revalidate=43200`);
        return res.status(200).json({ configured: true, cached: false, ...finalData });
    } catch (err) {
        console.error('[/api/google-reviews] Error:', err);
        return res.status(200).json({
            configured: false,
            error: err.message || 'No se pudieron obtener las reseñas de Google.',
            googleMapsUri: `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(placeId)}`,
            writeReviewUri: `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`
        });
    }
};
