/**
 * Vercel Serverless Function — Clima en Vivo para Villa de Merlo y Filo Serrano (Comechingones).
 * Usa Open-Meteo (100% gratuito, sin API key) con caché en Edge de 15 minutos.
 */

const { fetchMerloWeather } = require('./_lib/weatherService');

module.exports = async function handler(req, res) {
    if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
        return res.status(204).end();
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ error: 'Método no permitido' });
    }

    try {
        const days = Math.min(14, Math.max(1, Number(req.query?.days) || 5));
        const data = await fetchMerloWeather({ forecastDays: days });
        res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=1800');
        return res.status(200).json(data);
    } catch (err) {
        console.error('[/api/weather] Error:', err);
        return res.status(502).json({ ok: false, error: 'No se pudo obtener el clima en este momento.' });
    }
};
