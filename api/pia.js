/**
 * API REST dedicada para la Asistente IA "Pia" (y agentes autorizados).
 * Autenticación: Header `Authorization: Bearer <API_KEY>` o `x-api-key: <API_KEY>`.
 *
 * Endpoints:
 * - GET  /api/pia?action=excursions          -> Catálogo oficial con precios, turnos y cupo
 * - GET  /api/pia?action=weather             -> Clima actual en Merlo y Filo Serrano + pronóstico 7 días (opcional &date=YYYY-MM-DD)
 * - GET  /api/pia?action=calendar&month=YYYY-MM (o &date=YYYY-MM-DD) -> Calendario de reservas y cupos libres
 * - POST /api/pia                            -> Crea una nueva reserva validando cupos reales y registrando al cliente
 */

const { SERVER_EXCURSIONS } = require('./_lib/catalog');
const { fetchMerloWeather } = require('./_lib/weatherService');
const {
    isCloudConfigured,
    getReservationsList,
    saveReservationsList,
    getCustomersMap,
    saveCustomersMap,
    getAdminUsersList,
    normalizeEmail,
    normalizeDni
} = require('./_lib/store');

function extractApiKey(req) {
    const auth = String(req.headers?.authorization || '').trim();
    if (auth.toLowerCase().startsWith('bearer ')) {
        return auth.slice(7).trim();
    }
    return String(req.headers?.['x-api-key'] || req.query?.api_key || '').trim();
}

function generateCode(existingSet) {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    for (let i = 0; i < 40; i++) {
        let s = '';
        for (let j = 0; j < 5; j++) s += chars[Math.floor(Math.random() * chars.length)];
        const code = `MA-${s}`;
        if (!existingSet.has(code)) return code;
    }
    return `MA-${Date.now().toString().slice(-5)}`;
}

async function authorizeAgent(req) {
    const provided = extractApiKey(req);
    if (!provided) return null;

    // 1. Variable de entorno directa PIA_API_KEY
    const envKey = (process.env.PIA_API_KEY || '').trim();
    if (envKey && provided === envKey) {
        return { username: 'pia', displayName: 'Pia (Asistente IA)', role: 'ai_assistant' };
    }

    // 2. Usuarios activos con apiKey en Upstash / defaults
    const users = await getAdminUsersList();
    const matched = users.find(
        (u) => u.active !== false && u.apiKey && u.apiKey === provided && u.permissions?.viewCalendar
    );
    return matched || null;
}

module.exports = async function handler(req, res) {
    if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-api-key');
        return res.status(204).end();
    }

    const agent = await authorizeAgent(req);
    if (!agent) {
        return res.status(401).json({
            ok: false,
            error: 'No autorizado. Enviá el header Authorization: Bearer <API_KEY_DE_PIA>.'
        });
    }

    try {
        const cloud = isCloudConfigured();

        if (req.method === 'GET') {
            const action = String(req.query?.action || 'calendar').toLowerCase();

            if (action === 'excursions') {
                return res.status(200).json({ ok: true, cloud, excursions: SERVER_EXCURSIONS });
            }

            if (action === 'weather') {
                const dateFilter = String(req.query?.date || '').trim(); // YYYY-MM-DD opcional
                const requestedDays = Math.min(14, Math.max(5, Number(req.query?.days) || (dateFilter ? 14 : 7)));
                const weather = await fetchMerloWeather({ forecastDays: requestedDays });
                const requestedDayForecast = dateFilter
                    ? weather.forecast.find((d) => d.date === dateFilter) || null
                    : null;

                return res.status(200).json({
                    ok: true,
                    agent: agent.displayName,
                    ...weather,
                    ...(dateFilter
                        ? {
                              requestedDate: dateFilter,
                              requestedDayForecast,
                              requestedDateNote: requestedDayForecast
                                  ? `Pronóstico para ${dateFilter}: ${requestedDayForecast.condition}, Merlo ${requestedDayForecast.tempMin}°C–${requestedDayForecast.tempMax}°C (Filo ${requestedDayForecast.filoTempMin}°C–${requestedDayForecast.filoTempMax}°C), probabilidad de lluvia ${requestedDayForecast.rainProb}%, viento máx ${requestedDayForecast.windMax} km/h.`
                                  : `La fecha ${dateFilter} está fuera del horizonte de pronóstico de 14 días.`
                          }
                        : {})
                });
            }

            const all = await getReservationsList();
            const dateFilter = String(req.query?.date || '').trim(); // YYYY-MM-DD
            const monthFilter = String(req.query?.month || '').trim(); // YYYY-MM

            const activeReservations = all.filter((r) => r.paymentStatus !== 'cancelled');
            const filtered = all.filter((r) => {
                if (dateFilter) return r.tourDate === dateFilter;
                if (monthFilter) return String(r.tourDate || '').startsWith(monthFilter);
                return true;
            });

            // Agrupar por fecha
            const calendarByDate = {};
            filtered.forEach((r) => {
                const d = r.tourDate || 'sin-fecha';
                if (!calendarByDate[d]) {
                    calendarByDate[d] = { date: d, totalReservations: 0, totalPax: 0, reservations: [] };
                }
                calendarByDate[d].reservations.push({
                    code: r.code,
                    excursionId: r.excursionId,
                    tourName: r.tourName,
                    tourTime: r.tourTime,
                    totalPax: r.totalPax,
                    adults: r.adults,
                    children: r.children,
                    clientName: r.clientName,
                    clientPhone: r.clientPhone,
                    pickupZone: r.pickupZone,
                    hotel: r.hotel,
                    totalPrice: r.totalPrice,
                    paymentMethod: r.paymentMethod,
                    paymentStatus: r.paymentStatus,
                    createdBy: r.createdBy || 'Web'
                });
                if (r.paymentStatus !== 'cancelled') {
                    calendarByDate[d].totalReservations += 1;
                    calendarByDate[d].totalPax += Number(r.totalPax) || 0;
                }
            });

            // Si pide una fecha específica, calcular cupos libres por excursión y turno
            let availability = null;
            if (dateFilter) {
                availability = SERVER_EXCURSIONS.map((exc) => ({
                    excursionId: exc.id,
                    name: exc.name,
                    priceAdult: exc.priceAdult,
                    priceChild: exc.priceChild,
                    slots: exc.times.map((t) => {
                        const booked = activeReservations
                            .filter((r) => Number(r.excursionId) === exc.id && r.tourDate === dateFilter && r.tourTime === t)
                            .reduce((s, r) => s + (Number(r.totalPax) || 0), 0);
                        return {
                            time: t,
                            capacity: exc.maxCapacity,
                            booked,
                            remaining: Math.max(0, exc.maxCapacity - booked)
                        };
                    })
                }));
            }

            return res.status(200).json({
                ok: true,
                cloud,
                agent: agent.displayName,
                filter: { date: dateFilter || null, month: monthFilter || null },
                calendar: calendarByDate,
                ...(availability ? { availability } : {})
            });
        }

        if (req.method === 'POST') {
            if (!agent.permissions?.createReservation && agent.role !== 'ai_assistant' && agent.role !== 'owner') {
                return res.status(403).json({ ok: false, error: 'Este usuario no tiene permiso para crear reservas.' });
            }

            const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
            const exc = SERVER_EXCURSIONS.find((e) => e.id === Number(body.excursionId));
            if (!exc) {
                return res.status(400).json({ ok: false, error: 'excursionId inválido (1 a 10).' });
            }

            const tourDate = String(body.tourDate || '').trim();
            const tourTime = String(body.tourTime || exc.times[0]).trim();
            const adults = Math.max(1, Number(body.adults) || 1);
            const children = Math.max(0, Number(body.children) || 0);
            const totalPax = adults + children;
            const clientName = String(body.clientName || '').trim();
            const clientPhone = String(body.clientPhone || '').trim();
            const clientEmail = normalizeEmail(body.clientEmail);
            const clientDni = String(body.clientDni || '').trim();
            const pickupZone = String(body.pickupZone || 'Villa de Merlo (Centro / Av. del Sol)').trim();
            const hotel = String(body.hotel || 'A coordinar en Merlo').trim();
            const paymentMethod = body.paymentMethod === 'mercadopago' ? 'mercadopago' : 'transferencia';
            const paymentStatus = ['pending', 'approved'].includes(body.paymentStatus) ? body.paymentStatus : 'pending';

            if (!/^\d{4}-\d{2}-\d{2}$/.test(tourDate)) {
                return res.status(400).json({ ok: false, error: 'tourDate debe tener formato YYYY-MM-DD.' });
            }
            if (!clientName || !clientPhone) {
                return res.status(400).json({ ok: false, error: 'clientName y clientPhone son obligatorios.' });
            }

            const list = await getReservationsList();
            const booked = list
                .filter(
                    (r) =>
                        Number(r.excursionId) === exc.id &&
                        r.tourDate === tourDate &&
                        r.tourTime === tourTime &&
                        r.paymentStatus !== 'cancelled'
                )
                .reduce((s, r) => s + (Number(r.totalPax) || 0), 0);

            const remaining = Math.max(0, exc.maxCapacity - booked);
            if (totalPax > remaining) {
                return res.status(409).json({
                    ok: false,
                    error: `No hay cupos suficientes. Disponibles: ${remaining} de ${exc.maxCapacity}.`,
                    remaining
                });
            }

            const adultsSubtotal = adults * exc.priceAdult;
            const childrenSubtotal = children * exc.priceChild;
            const totalPrice = adultsSubtotal + childrenSubtotal;
            const code = generateCode(new Set(list.map((r) => r.code)));

            const reservation = {
                code,
                excursionId: exc.id,
                tourName: exc.name,
                tourDate,
                tourTime,
                adults,
                children,
                totalPax,
                extrasSelected: [],
                adultsSubtotal,
                childrenSubtotal,
                extrasSubtotal: 0,
                totalPrice,
                clientName,
                clientPhone,
                clientEmail,
                clientDni,
                pickupZone,
                hotel,
                notes: String(body.notes || '').trim(),
                paymentMethod,
                paymentStatus,
                confirmationEmailSent: false,
                createdBy: agent.displayName || 'Pia (Asistente IA)',
                createdAt: new Date().toISOString(),
                dateCreated: new Date().toLocaleDateString('es-AR')
            };

            if (cloud) {
                list.unshift(reservation);
                await saveReservationsList(list);

                const dniNorm = normalizeDni(clientDni);
                if (clientEmail && dniNorm) {
                    const customers = await getCustomersMap();
                    customers[clientEmail] = {
                        email: clientEmail,
                        dniNorm,
                        dniDisplay: clientDni,
                        name: clientName,
                        phone: clientPhone,
                        pickupZone,
                        hotel,
                        updatedAt: new Date().toISOString(),
                        createdAt: customers[clientEmail]?.createdAt || new Date().toISOString()
                    };
                    await saveCustomersMap(customers);
                }
            }

            return res.status(201).json({
                ok: true,
                cloud,
                reservation,
                remainingAfterBooking: Math.max(0, remaining - totalPax)
            });
        }

        return res.status(405).json({ ok: false, error: 'Método no permitido.' });
    } catch (err) {
        console.error('[/api/pia] Error:', err);
        return res.status(500).json({ ok: false, error: 'Error interno en /api/pia.' });
    }
};
