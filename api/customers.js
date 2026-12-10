/**
 * API Serverless de Autenticación y Portal de Clientes.
 * Permite iniciar sesión con Email (usuario) + DNI (contraseña)
 * y recuperar todas sus reservas desde Upstash Redis.
 */

const {
    isCloudConfigured,
    getCustomersMap,
    getReservationsList,
    normalizeEmail,
    normalizeDni
} = require('./_lib/store');

module.exports = async function handler(req, res) {
    if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        return res.status(204).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Método no permitido' });
    }

    const cloud = isCloudConfigured();
    if (!cloud) {
        return res.status(200).json({ cloud: false });
    }

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
        const email = normalizeEmail(body.email);
        const dni = normalizeDni(body.dni);

        if (!email || !dni) {
            return res.status(400).json({ ok: false, error: 'Ingresá tu email y DNI.' });
        }

        const customers = await getCustomersMap();
        const reservations = await getReservationsList();
        const userReservations = reservations.filter((r) => normalizeEmail(r.clientEmail) === email);

        const customer = customers[email];
        if (customer) {
            if (customer.dniNorm !== dni) {
                return res.status(401).json({ ok: false, error: 'El DNI ingresado no coincide con el registrado para ese email.' });
            }
            return res.status(200).json({
                cloud: true,
                ok: true,
                customer: {
                    email: customer.email,
                    name: customer.name,
                    phone: customer.phone,
                    dniDisplay: customer.dniDisplay,
                    pickupZone: customer.pickupZone,
                    hotel: customer.hotel
                },
                reservations: userReservations
            });
        }

        // Respaldo: si hay reserva previa con ese email y DNI aunque no existiera registro de cliente
        const matchingRes = userReservations.find((r) => normalizeDni(r.clientDni) === dni);
        if (matchingRes) {
            return res.status(200).json({
                cloud: true,
                ok: true,
                customer: {
                    email,
                    name: matchingRes.clientName,
                    phone: matchingRes.clientPhone,
                    dniDisplay: matchingRes.clientDni,
                    pickupZone: matchingRes.pickupZone,
                    hotel: matchingRes.hotel
                },
                reservations: userReservations
            });
        }

        return res.status(401).json({
            cloud: true,
            ok: false,
            error: 'No encontramos una cuenta con ese email y DNI. Al realizar tu primera reserva se crea automáticamente.'
        });
    } catch (err) {
        console.error('[/api/customers] Error:', err);
        return res.status(500).json({ ok: false, error: 'Error consultando cuenta de cliente.' });
    }
};
