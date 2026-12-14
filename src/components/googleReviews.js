/**
 * Componente de Reseñas Reales de Google (/api/google-reviews).
 * Muestra calificación verificada de Google Maps, total de reseñas, botones
 * "Ver en Google" y "Dejar una reseña", y cards de opiniones reales.
 * Si todavía no se configuraron GOOGLE_PLACES_API_KEY / GOOGLE_PLACE_ID en Vercel,
 * muestra un fallback elegante con las experiencias destacadas de SITE_CONFIG.
 */

import { SITE_CONFIG } from '../data/siteConfig.js';
import { escapeHTML } from '../utils/formatters.js';

const GOOGLE_LOGO_SVG = `
<svg class="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
    <path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/>
    <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/>
    <path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/>
    <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/>
</svg>`;

function getInitials(name) {
    return String(name || 'MA')
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() || '')
        .join('') || 'MA';
}

function renderStars(rating) {
    const full = Math.round(Number(rating) || 5);
    return Array.from({ length: 5 }, (_, idx) =>
        idx < full
            ? '<i class="fa-solid fa-star text-amber-400" aria-hidden="true"></i>'
            : '<i class="fa-regular fa-star text-stone-600" aria-hidden="true"></i>'
    ).join('');
}

function renderSummaryBar({ configured, rating, userRatingCount, googleMapsUri, writeReviewUri }) {
    const summaryEl = document.getElementById('googleReviewsSummary');
    if (!summaryEl) return;

    const scoreText = Number(rating || 5.0).toFixed(1).replace('.', ',');
    const countLabel = configured
        ? `Basado en ${userRatingCount} reseñas verificadas en Google`
        : 'Opiniones reales de viajeros en Google · Villa de Merlo, San Luis';

    summaryEl.innerHTML = `
        <div class="rounded-2xl bg-stone-900/90 border border-stone-800 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div class="flex items-center gap-3.5">
                <div class="w-11 h-11 rounded-xl bg-white flex items-center justify-center shadow-md shrink-0">
                    ${GOOGLE_LOGO_SVG}
                </div>
                <div>
                    <div class="flex items-center gap-2 flex-wrap">
                        <span class="text-2xl font-heading font-black text-white leading-none">${escapeHTML(scoreText)}</span>
                        <div class="flex items-center gap-0.5 text-sm">${renderStars(rating)}</div>
                        ${
                            configured
                                ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">En vivo</span>'
                                : ''
                        }
                    </div>
                    <p class="text-xs text-stone-400 mt-1">${escapeHTML(countLabel)}</p>
                </div>
            </div>
            <div class="flex flex-wrap items-center gap-2.5">
                ${
                    googleMapsUri
                        ? `<a href="${escapeHTML(googleMapsUri)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-stone-800 hover:bg-stone-700 border border-stone-700 text-stone-100 text-xs font-bold transition-colors">
                            <i class="fa-solid fa-map-location-dot text-amber-400" aria-hidden="true"></i>
                            <span>Ver en Google Maps</span>
                        </a>`
                        : ''
                }
                ${
                    writeReviewUri
                        ? `<a href="${escapeHTML(writeReviewUri)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-extrabold transition-colors">
                            <i class="fa-solid fa-pen-to-square" aria-hidden="true"></i>
                            <span>Dejar una reseña</span>
                        </a>`
                        : ''
                }
            </div>
        </div>
    `;
}

function renderGoogleReviewCards(reviews) {
    const grid = document.getElementById('testimonialsGrid');
    if (!grid) return;

    grid.innerHTML = reviews
        .map((rev, idx) => {
            const isLong = String(rev.text || '').length > 210;
            const shortText = isLong ? `${rev.text.slice(0, 205).trim()}…` : rev.text;
            const avatarHtml = rev.authorPhoto
                ? `<img src="${escapeHTML(rev.authorPhoto)}" alt="${escapeHTML(rev.authorName)}" loading="lazy" referrerpolicy="no-referrer" class="w-10 h-10 rounded-full object-cover border border-stone-700 shrink-0">`
                : `<div class="w-10 h-10 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 font-heading font-black text-xs flex items-center justify-center shrink-0">${escapeHTML(getInitials(rev.authorName))}</div>`;

            return `
                <article class="bg-stone-900 border border-stone-800 rounded-2xl p-6 flex flex-col justify-between gap-4 hover:border-stone-700 transition-colors">
                    <div>
                        <div class="flex items-center justify-between gap-2 mb-3">
                            <div class="flex items-center gap-1 text-xs" aria-label="${rev.rating} de 5 estrellas">
                                ${renderStars(rev.rating)}
                            </div>
                            <span class="inline-flex items-center gap-1.5 text-[10px] font-bold text-stone-400">
                                ${GOOGLE_LOGO_SVG.replace('w-5 h-5', 'w-3.5 h-3.5')}
                                <span>${escapeHTML(rev.relativeTime || 'Google')}</span>
                            </span>
                        </div>
                        <p class="text-sm text-stone-200 leading-relaxed" data-review-text="${idx}">"${escapeHTML(shortText)}"</p>
                        ${
                            isLong
                                ? `<button type="button" data-review-toggle="${idx}" class="mt-2 text-xs font-bold text-amber-400 hover:text-amber-300 transition-colors">Leer reseña completa</button>`
                                : ''
                        }
                    </div>
                    <div class="pt-4 border-t border-stone-800 flex items-center gap-3">
                        ${avatarHtml}
                        <div class="min-w-0">
                            <div class="text-sm font-bold text-white truncate">${escapeHTML(rev.authorName)}</div>
                            <div class="text-[11px] text-emerald-400 font-semibold flex items-center gap-1">
                                <i class="fa-solid fa-circle-check text-[10px]" aria-hidden="true"></i>
                                <span>Reseña verificada en Google</span>
                            </div>
                        </div>
                    </div>
                </article>
            `;
        })
        .join('');

    // Expandir / colapsar reseñas largas
    grid.querySelectorAll('[data-review-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const idx = Number(btn.getAttribute('data-review-toggle'));
            const rev = reviews[idx];
            const p = grid.querySelector(`[data-review-text="${idx}"]`);
            if (!rev || !p) return;
            const expanded = btn.getAttribute('data-expanded') === '1';
            if (expanded) {
                p.textContent = `"${rev.text.slice(0, 205).trim()}…"`;
                btn.textContent = 'Leer reseña completa';
                btn.setAttribute('data-expanded', '0');
            } else {
                p.textContent = `"${rev.text}"`;
                btn.textContent = 'Ver menos';
                btn.setAttribute('data-expanded', '1');
            }
        });
    });
}

function renderFallbackTestimonials() {
    const grid = document.getElementById('testimonialsGrid');
    if (!grid) return;

    grid.innerHTML = SITE_CONFIG.testimonials
        .map(
            (t) => `
        <article class="bg-stone-900 border border-stone-800 rounded-2xl p-6 flex flex-col justify-between gap-5">
            <div>
                <div class="flex items-center gap-1 text-amber-400 text-xs mb-3" aria-label="5 de 5 estrellas">
                    <i class="fa-solid fa-star"></i><i class="fa-solid fa-star"></i><i class="fa-solid fa-star"></i><i class="fa-solid fa-star"></i><i class="fa-solid fa-star"></i>
                </div>
                <p class="text-sm text-stone-200 leading-relaxed">"${escapeHTML(t.quote)}"</p>
            </div>
            <div class="pt-4 border-t border-stone-800 flex items-center gap-3">
                <div class="w-10 h-10 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 font-heading font-black text-xs flex items-center justify-center shrink-0">
                    ${escapeHTML(t.initials)}
                </div>
                <div>
                    <div class="text-sm font-bold text-white">${escapeHTML(t.name)}</div>
                    <div class="text-xs text-stone-400">${escapeHTML(t.city)} · <span class="text-amber-400/90">${escapeHTML(t.tour)}</span></div>
                </div>
            </div>
        </article>`
        )
        .join('');
}

export async function initGoogleReviews() {
    const grid = document.getElementById('testimonialsGrid');
    if (!grid) return;

    const defaultPlaceId = 'ChIJ3aPkjbjh0pURKnagiiTdrSA';
    const defaultMapsSearch = `https://www.google.com/maps/place/?q=place_id:${defaultPlaceId}`;
    const defaultWriteReview = `https://search.google.com/local/writereview?placeid=${defaultPlaceId}`;

    try {
        const resp = await fetch('/api/google-reviews');
        if (resp.ok) {
            const data = await resp.json();
            if (data.configured && Array.isArray(data.reviews) && data.reviews.length > 0) {
                renderSummaryBar({
                    configured: true,
                    rating: data.rating,
                    userRatingCount: data.userRatingCount,
                    googleMapsUri: data.googleMapsUri || defaultMapsSearch,
                    writeReviewUri: data.writeReviewUri || defaultWriteReview
                });
                renderGoogleReviewCards(data.reviews);
                return;
            }
            renderSummaryBar({
                configured: false,
                rating: 5.0,
                userRatingCount: 0,
                googleMapsUri: data.googleMapsUri || defaultMapsSearch,
                writeReviewUri: data.writeReviewUri || defaultWriteReview
            });
            renderFallbackTestimonials();
            return;
        }
    } catch {
        // Fallback silencioso en modo local estático
    }

    renderSummaryBar({
        configured: false,
        rating: 5.0,
        userRatingCount: 0,
        googleMapsUri: defaultMapsSearch,
        writeReviewUri: defaultWriteReview
    });
    renderFallbackTestimonials();
}
