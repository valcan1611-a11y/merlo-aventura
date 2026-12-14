/**
 * Vercel Serverless Function — Clima en Vivo para Villa de Merlo y Filo Serrano (Comechingones).
 * Usa Open-Meteo (100% gratuito, sin API key) con caché en Edge de 15 minutos.
 */

const WMO_MAP = {
    0: { label: 'Despejado', icon: 'fa-solid fa-sun', nightIcon: 'fa-solid fa-moon', color: 'text-amber-400' },
    1: { label: 'Mayormente despejado', icon: 'fa-solid fa-sun', nightIcon: 'fa-solid fa-moon', color: 'text-amber-300' },
    2: { label: 'Parcialmente nublado', icon: 'fa-solid fa-cloud-sun', nightIcon: 'fa-solid fa-cloud-moon', color: 'text-amber-200' },
    3: { label: 'Nublado', icon: 'fa-solid fa-cloud', nightIcon: 'fa-solid fa-cloud', color: 'text-stone-300' },
    45: { label: 'Neblina serrana', icon: 'fa-solid fa-smog', nightIcon: 'fa-solid fa-smog', color: 'text-stone-300' },
    48: { label: 'Niebla con escarcha', icon: 'fa-solid fa-smog', nightIcon: 'fa-solid fa-smog', color: 'text-sky-200' },
    51: { label: 'Llovizna leve', icon: 'fa-solid fa-cloud-rain', nightIcon: 'fa-solid fa-cloud-rain', color: 'text-sky-300' },
    53: { label: 'Llovizna moderada', icon: 'fa-solid fa-cloud-rain', nightIcon: 'fa-solid fa-cloud-rain', color: 'text-sky-400' },
    55: { label: 'Llovizna intensa', icon: 'fa-solid fa-cloud-showers-heavy', nightIcon: 'fa-solid fa-cloud-showers-heavy', color: 'text-sky-400' },
    61: { label: 'Lluvia débil', icon: 'fa-solid fa-cloud-rain', nightIcon: 'fa-solid fa-cloud-rain', color: 'text-sky-400' },
    63: { label: 'Lluvia moderada', icon: 'fa-solid fa-cloud-showers-heavy', nightIcon: 'fa-solid fa-cloud-showers-heavy', color: 'text-sky-400' },
    65: { label: 'Lluvia fuerte', icon: 'fa-solid fa-cloud-showers-heavy', nightIcon: 'fa-solid fa-cloud-showers-heavy', color: 'text-blue-400' },
    71: { label: 'Nieve leve en cumbres', icon: 'fa-regular fa-snowflake', nightIcon: 'fa-regular fa-snowflake', color: 'text-cyan-200' },
    73: { label: 'Nieve moderada', icon: 'fa-regular fa-snowflake', nightIcon: 'fa-regular fa-snowflake', color: 'text-cyan-200' },
    75: { label: 'Nevada intensa', icon: 'fa-regular fa-snowflake', nightIcon: 'fa-regular fa-snowflake', color: 'text-cyan-100' },
    80: { label: 'Chaparrones aislados', icon: 'fa-solid fa-cloud-sun-rain', nightIcon: 'fa-solid fa-cloud-moon-rain', color: 'text-sky-300' },
    81: { label: 'Chaparrones moderados', icon: 'fa-solid fa-cloud-showers-heavy', nightIcon: 'fa-solid fa-cloud-showers-heavy', color: 'text-sky-400' },
    82: { label: 'Chaparrones fuertes', icon: 'fa-solid fa-cloud-showers-heavy', nightIcon: 'fa-solid fa-cloud-showers-heavy', color: 'text-blue-400' },
    95: { label: 'Tormenta eléctrica', icon: 'fa-solid fa-cloud-bolt', nightIcon: 'fa-solid fa-cloud-bolt', color: 'text-amber-400' },
    96: { label: 'Tormenta con granizo', icon: 'fa-solid fa-cloud-bolt', nightIcon: 'fa-solid fa-cloud-bolt', color: 'text-rose-400' },
    99: { label: 'Tormenta fuerte', icon: 'fa-solid fa-cloud-bolt', nightIcon: 'fa-solid fa-cloud-bolt', color: 'text-rose-400' }
};

function describeWmo(code, isDay = 1) {
    const entry = WMO_MAP[Number(code)] || {
        label: 'Condiciones variables',
        icon: 'fa-solid fa-cloud-sun',
        nightIcon: 'fa-solid fa-cloud-moon',
        color: 'text-stone-300'
    };
    return {
        label: entry.label,
        icon: isDay ? entry.icon : entry.nightIcon,
        color: entry.color
    };
}

function buildTrekkingAdvice(merloCurrent, filoCurrent) {
    const code = Number(filoCurrent?.weather_code ?? merloCurrent?.weather_code ?? 0);
    const filoWind = Number(filoCurrent?.wind_speed_10m ?? 0);
    const filoTemp = Number(filoCurrent?.temperature_2m ?? merloCurrent?.temperature_2m ?? 18);

    if (code >= 95) {
        return {
            level: 'alert',
            badge: 'Precaución en Cumbres',
            text: 'Actividad eléctrica detectada en la sierra. Consultá por WhatsApp el estado de salidas de alta montaña.'
        };
    }
    if ((code >= 61 && code <= 65) || (code >= 80 && code <= 82)) {
        return {
            level: 'caution',
            badge: 'Lluvia / Terreno Húmedo',
            text: 'Llevar capa impermeable, calzado con buen grip y muda seca. Los arroyos serranos pueden llevar más caudal.'
        };
    }
    if (filoWind >= 35 || filoTemp <= 8) {
        return {
            level: 'wind',
            badge: 'Frío / Viento en el Filo',
            text: `En el Filo Serrano hace ${Math.round(filoTemp)}°C con viento de ${Math.round(filoWind)} km/h. Llevá campera rompeviento y abrigo extra aunque en Merlo esté cálido.`
        };
    }
    return {
        level: 'optimal',
        badge: 'Condiciones Óptimas para Trekking',
        text: 'Excelente jornada para caminar las sierras. Recomendamos gorra, protector solar, 1,5 L de agua y un abrigo liviano para la altura.'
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

    try {
        // Dos puntos simultáneos: [0] Villa de Merlo (~860 msnm) y [1] Filo Serrano / Comechingones (~2.140 msnm)
        const apiUrl =
            'https://api.open-meteo.com/v1/forecast' +
            '?latitude=-32.3429,-32.356' +
            '&longitude=-65.014,-64.948' +
            '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day' +
            '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max' +
            '&timezone=America%2FArgentina%2FSan_Luis' +
            '&forecast_days=5';

        const resp = await fetch(apiUrl);
        if (!resp.ok) {
            throw new Error(`Open-Meteo HTTP ${resp.status}`);
        }

        const raw = await resp.json();
        const merlo = Array.isArray(raw) ? raw[0] : raw;
        const filo = Array.isArray(raw) && raw[1] ? raw[1] : merlo;

        const formatPoint = (point, name, altitudeLabel) => {
            const c = point.current || {};
            const meta = describeWmo(c.weather_code, c.is_day);
            return {
                name,
                altitude: altitudeLabel,
                temp: Math.round(Number(c.temperature_2m ?? 0)),
                feelsLike: Math.round(Number(c.apparent_temperature ?? c.temperature_2m ?? 0)),
                humidity: Math.round(Number(c.relative_humidity_2m ?? 0)),
                windKmh: Math.round(Number(c.wind_speed_10m ?? 0)),
                isDay: Boolean(c.is_day),
                weatherCode: Number(c.weather_code ?? 0),
                condition: meta.label,
                icon: meta.icon,
                color: meta.color
            };
        };

        const dailyRaw = merlo.daily || {};
        const times = Array.isArray(dailyRaw.time) ? dailyRaw.time : [];
        const forecast = times.map((dateStr, idx) => {
            const code = dailyRaw.weather_code?.[idx] ?? 0;
            const meta = describeWmo(code, 1);
            return {
                date: dateStr,
                tempMax: Math.round(Number(dailyRaw.temperature_2m_max?.[idx] ?? 0)),
                tempMin: Math.round(Number(dailyRaw.temperature_2m_min?.[idx] ?? 0)),
                rainProb: Math.round(Number(dailyRaw.precipitation_probability_max?.[idx] ?? 0)),
                windMax: Math.round(Number(dailyRaw.wind_speed_10m_max?.[idx] ?? 0)),
                condition: meta.label,
                icon: meta.icon,
                color: meta.color
            };
        });

        res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=1800');
        return res.status(200).json({
            ok: true,
            updatedAt: new Date().toISOString(),
            merlo: formatPoint(merlo, 'Villa de Merlo', '860 msnm · Centro'),
            filo: formatPoint(filo, 'Filo Serrano', '2.140 msnm · Cumbres'),
            advice: buildTrekkingAdvice(merlo.current, filo.current),
            forecast
        });
    } catch (err) {
        console.error('[/api/weather] Error:', err);
        return res.status(502).json({ ok: false, error: 'No se pudo obtener el clima en este momento.' });
    }
};
