/**
 * Componente de Clima en Vivo para Villa de Merlo y Filo Serrano (Comechingones).
 * Consulta /api/weather (Vercel Edge cache 15 min) con fallback directo a Open-Meteo
 * para funcionar también en vista estática local.
 */

import { escapeHTML } from '../utils/formatters.js';

const WMO_CLIENT = {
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
    71: { label: 'Nieve leve', icon: 'fa-regular fa-snowflake', nightIcon: 'fa-regular fa-snowflake', color: 'text-cyan-200' },
    80: { label: 'Chaparrones', icon: 'fa-solid fa-cloud-sun-rain', nightIcon: 'fa-solid fa-cloud-moon-rain', color: 'text-sky-300' },
    95: { label: 'Tormenta eléctrica', icon: 'fa-solid fa-cloud-bolt', nightIcon: 'fa-solid fa-cloud-bolt', color: 'text-amber-400' }
};

function mapWmoClient(code, isDay = 1) {
    const entry = WMO_CLIENT[Number(code)] || {
        label: 'Condiciones variables',
        icon: 'fa-solid fa-cloud-sun',
        nightIcon: 'fa-solid fa-cloud-moon',
        color: 'text-stone-300'
    };
    return { label: entry.label, icon: isDay ? entry.icon : entry.nightIcon, color: entry.color };
}

function formatDayShort(isoDate, idx) {
    if (idx === 0) return 'Hoy';
    if (idx === 1) return 'Mañana';
    const parts = String(isoDate || '').split('-').map(Number);
    if (parts.length !== 3) return isoDate;
    const d = new Date(parts[0], parts[1] - 1, parts[2]);
    const weekday = d.toLocaleDateString('es-AR', { weekday: 'short' }).replace('.', '');
    const dayNum = String(d.getDate()).padStart(2, '0');
    return `${weekday.charAt(0).toUpperCase() + weekday.slice(1)} ${dayNum}`;
}

async function fetchDirectOpenMeteo() {
    const apiUrl =
        'https://api.open-meteo.com/v1/forecast' +
        '?latitude=-32.3429,-32.356' +
        '&longitude=-65.014,-64.948' +
        '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day' +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max' +
        '&timezone=America%2FArgentina%2FSan_Luis' +
        '&forecast_days=5';

    const resp = await fetch(apiUrl);
    if (!resp.ok) throw new Error(`Open-Meteo HTTP ${resp.status}`);
    const raw = await resp.json();
    const merlo = Array.isArray(raw) ? raw[0] : raw;
    const filo = Array.isArray(raw) && raw[1] ? raw[1] : merlo;

    const toPoint = (pt, name, altitude) => {
        const c = pt.current || {};
        const meta = mapWmoClient(c.weather_code, c.is_day);
        return {
            name,
            altitude,
            temp: Math.round(Number(c.temperature_2m ?? 0)),
            feelsLike: Math.round(Number(c.apparent_temperature ?? c.temperature_2m ?? 0)),
            humidity: Math.round(Number(c.relative_humidity_2m ?? 0)),
            windKmh: Math.round(Number(c.wind_speed_10m ?? 0)),
            condition: meta.label,
            icon: meta.icon,
            color: meta.color
        };
    };

    const filoWind = Number(filo.current?.wind_speed_10m ?? 0);
    const filoTemp = Number(filo.current?.temperature_2m ?? 18);
    const filoCode = Number(filo.current?.weather_code ?? 0);
    let advice = {
        level: 'optimal',
        badge: 'Condiciones Óptimas para Trekking',
        text: 'Excelente jornada para caminar las sierras. Recomendamos gorra, protector solar, 1,5 L de agua y abrigo liviano para la altura.'
    };
    if (filoCode >= 95) {
        advice = {
            level: 'alert',
            badge: 'Precaución en Cumbres',
            text: 'Actividad eléctrica detectada en la sierra. Consultá por WhatsApp el estado de salidas de alta montaña.'
        };
    } else if ((filoCode >= 61 && filoCode <= 65) || (filoCode >= 80 && filoCode <= 82)) {
        advice = {
            level: 'caution',
            badge: 'Lluvia / Terreno Húmedo',
            text: 'Llevar capa impermeable, calzado con buen grip y muda seca. Los arroyos serranos pueden llevar más caudal.'
        };
    } else if (filoWind >= 35 || filoTemp <= 8) {
        advice = {
            level: 'wind',
            badge: 'Frío / Viento en el Filo',
            text: `En el Filo Serrano hace ${Math.round(filoTemp)}°C con viento de ${Math.round(filoWind)} km/h. Llevá campera rompeviento y abrigo extra.`
        };
    }

    const daily = merlo.daily || {};
    const forecast = (daily.time || []).map((date, idx) => {
        const meta = mapWmoClient(daily.weather_code?.[idx] ?? 0, 1);
        return {
            date,
            tempMax: Math.round(Number(daily.temperature_2m_max?.[idx] ?? 0)),
            tempMin: Math.round(Number(daily.temperature_2m_min?.[idx] ?? 0)),
            rainProb: Math.round(Number(daily.precipitation_probability_max?.[idx] ?? 0)),
            windMax: Math.round(Number(daily.wind_speed_10m_max?.[idx] ?? 0)),
            condition: meta.label,
            icon: meta.icon,
            color: meta.color
        };
    });

    return {
        ok: true,
        updatedAt: new Date().toISOString(),
        merlo: toPoint(merlo, 'Villa de Merlo', '860 msnm · Centro'),
        filo: toPoint(filo, 'Filo Serrano', '2.140 msnm · Cumbres'),
        advice,
        forecast
    };
}

async function loadWeatherData() {
    try {
        const resp = await fetch('/api/weather');
        if (resp.ok) {
            const data = await resp.json();
            if (data && data.ok) return data;
        }
    } catch {
        // Fallback directo si estamos en preview local sin Vercel Serverless
    }
    return fetchDirectOpenMeteo();
}

function getAdviceStyles(level) {
    if (level === 'alert') {
        return 'bg-rose-500/10 border-rose-500/30 text-rose-200';
    }
    if (level === 'caution') {
        return 'bg-sky-500/10 border-sky-500/30 text-sky-200';
    }
    if (level === 'wind') {
        return 'bg-amber-500/10 border-amber-500/30 text-amber-200';
    }
    return 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200';
}

function renderWeatherCard(point, accentClass) {
    return `
        <div class="rounded-2xl bg-stone-900/90 border border-stone-800 p-5 flex items-center justify-between gap-4 hover:border-stone-700 transition-colors">
            <div class="min-w-0">
                <div class="flex items-center gap-2 mb-1">
                    <span class="inline-block w-2 h-2 rounded-full ${accentClass}"></span>
                    <span class="text-xs font-bold uppercase tracking-wider text-stone-400 truncate">${escapeHTML(point.altitude)}</span>
                </div>
                <h3 class="text-lg font-heading font-extrabold text-white">${escapeHTML(point.name)}</h3>
                <p class="text-xs text-stone-300 mt-0.5">${escapeHTML(point.condition)}</p>
                <div class="flex flex-wrap items-center gap-3 mt-3 text-[11px] text-stone-400">
                    <span title="Sensación térmica"><i class="fa-solid fa-temperature-half text-amber-400 mr-1" aria-hidden="true"></i>ST ${point.feelsLike}°C</span>
                    <span title="Viento"><i class="fa-solid fa-wind text-sky-400 mr-1" aria-hidden="true"></i>${point.windKmh} km/h</span>
                    <span title="Humedad"><i class="fa-solid fa-droplet text-cyan-400 mr-1" aria-hidden="true"></i>${point.humidity}%</span>
                </div>
            </div>
            <div class="text-right shrink-0">
                <i class="${escapeHTML(point.icon)} ${escapeHTML(point.color)} text-3xl sm:text-4xl block mb-1.5" aria-hidden="true"></i>
                <div class="text-3xl sm:text-4xl font-heading font-black text-white leading-none">${point.temp}°<span class="text-lg text-stone-400 font-bold">C</span></div>
            </div>
        </div>
    `;
}

export async function initWeatherWidget() {
    const container = document.getElementById('weatherWidgetBody');
    const updatedEl = document.getElementById('weatherUpdatedAt');
    if (!container) return;

    try {
        const data = await loadWeatherData();
        if (!data || !data.ok) throw new Error('Sin datos');

        if (updatedEl && data.updatedAt) {
            const hhmm = new Date(data.updatedAt).toLocaleTimeString('es-AR', {
                hour: '2-digit',
                minute: '2-digit'
            });
            updatedEl.textContent = `Actualizado ${hhmm} hs`;
        }

        const adviceClass = getAdviceStyles(data.advice?.level);

        const forecastHtml = (data.forecast || [])
            .map(
                (day, idx) => `
                <div class="rounded-xl bg-stone-900/70 border border-stone-800/90 px-3 py-3 text-center flex flex-col items-center justify-between gap-1.5">
                    <span class="text-[11px] font-bold uppercase tracking-wide ${idx === 0 ? 'text-amber-400' : 'text-stone-400'}">${escapeHTML(formatDayShort(day.date, idx))}</span>
                    <i class="${escapeHTML(day.icon)} ${escapeHTML(day.color)} text-xl my-0.5" title="${escapeHTML(day.condition)}" aria-hidden="true"></i>
                    <div class="text-sm font-extrabold text-white">
                        <span>${day.tempMax}°</span>
                        <span class="text-stone-500 font-semibold ml-1">${day.tempMin}°</span>
                    </div>
                    <div class="text-[10px] text-sky-300/90 font-semibold">
                        <i class="fa-solid fa-droplet mr-0.5" aria-hidden="true"></i>${day.rainProb}%
                    </div>
                </div>
            `
            )
            .join('');

        container.innerHTML = `
            <div class="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                ${renderWeatherCard(data.merlo, 'bg-emerald-400')}
                ${renderWeatherCard(data.filo, 'bg-amber-400')}
            </div>

            ${
                data.advice
                    ? `<div class="rounded-2xl border px-4 py-3.5 mb-4 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 ${adviceClass}">
                        <span class="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider shrink-0">
                            <i class="fa-solid fa-mountain-sun" aria-hidden="true"></i>
                            ${escapeHTML(data.advice.badge)}
                        </span>
                        <p class="text-xs sm:text-sm opacity-90 leading-relaxed">${escapeHTML(data.advice.text)}</p>
                    </div>`
                    : ''
            }

            <div class="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                ${forecastHtml}
            </div>
        `;
    } catch {
        container.innerHTML = `
            <div class="rounded-2xl bg-stone-900/80 border border-stone-800 p-5 text-center text-sm text-stone-400">
                <i class="fa-solid fa-cloud-sun text-amber-400 mr-2" aria-hidden="true"></i>
                No pudimos actualizar el pronóstico en este instante. Consultanos por WhatsApp el estado de los senderos antes de salir.
            </div>
        `;
    }
}
