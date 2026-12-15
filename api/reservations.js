/**
 * API Serverless de Reservas (Upstash Redis en Vercel).
 * - GET: lista reservas (todas para admin o filtradas por ?email= / ?code=) + estado de nube/email
 * - POST: guarda nueva reserva y registra/actualiza automáticamente al cliente (email + DNI)
 * - PATCH: actualiza estado (pending/approved/cancelled) y opcionalmente envía mail de confirmación
 */

const {
    isCloudConfigured,
    isEmailConfigured,
    getEmailFrom,
    getReservationsList,
    saveReservationsList,
    getCustomersMap,
    saveCustomersMap,
    getAdminUsersList,
    normalizeEmail,
    normalizeDni,
    sendConfirmationEmail
} = require('./_lib/store');

module.exports = async function handler(req, res) {
    if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        return res.status(204).end();
    }

    const cloud = isCloudConfigured();
    const emailConfigured = isEmailConfigured();

    try {
        if (req.method === 'GET') {
            if (!cloud) {
                return res.status(200).json({ cloud: false, emailConfigured, reservations: [] });
            }

            let list = await getReservationsList();
            const emailFilter = normalizeEmail(req.query?.email);
            const codeFilter = String(req.query?.code || '').trim().toUpperCase();

            if (emailFilter) {
                list = list.filter((r) => normalizeEmail(r.clientEmail) === emailFilter);
            }
            if (codeFilter) {
                list = list.filter((r) => String(r.code || '').toUpperCase() === codeFilter);
            }

            return res.status(200).json({ cloud: true, emailConfigured, emailFrom: getEmailFrom(), reservations: list });
        }

        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});

        if (req.method === 'POST') {
            const reservation = body.reservation || body;
            if (!reservation || !reservation.code) {
                return res.status(400).json({ error: 'Falta el código de reserva.' });
            }

            if (!cloud) {
                return res.status(200).json({ cloud: false, emailConfigured, saved: false, reservation });
            }

            const list = await getReservationsList();
            const idx = list.findIndex((r) => r.code === reservation.code);
            if (idx >= 0) {
                list[idx] = { ...list[idx], ...reservation };
            } else {
                list.unshift(reservation);
            }
            await saveReservationsList(list);

            // Registro automático de cliente (Email como usuario + DNI como contraseña)
            const emailKey = normalizeEmail(reservation.clientEmail);
            const dniNorm = normalizeDni(reservation.clientDni);
            if (emailKey && dniNorm) {
                const customers = await getCustomersMap();
                customers[emailKey] = {
                    email: emailKey,
                    dniNorm,
                    dniDisplay: String(reservation.clientDni || '').trim(),
                    name: String(reservation.clientName || '').trim(),
                    phone: String(reservation.clientPhone || '').trim(),
                    pickupZone: String(reservation.pickupZone || '').trim(),
                    hotel: String(reservation.hotel || '').trim(),
                    updatedAt: new Date().toISOString(),
                    createdAt: customers[emailKey]?.createdAt || new Date().toISOString()
                };
                await saveCustomersMap(customers);
            }

            return res.status(200).json({ cloud: true, emailConfigured, saved: true, reservation });
        }

        if (req.method === 'PATCH') {
            const code = String(body.code || '').trim().toUpperCase();
            const newStatus = String(body.status || '').trim();
            const triggerEmail = Boolean(body.sendEmail);

            if (!code || !['pending', 'approved', 'cancelled'].includes(newStatus)) {
                return res.status(400).json({ error: 'Código o estado inválido.' });
            }

            if (!cloud) {
                let emailResult = null;
                if (triggerEmail && body.reservation) {
                    emailResult = await sendConfirmationEmail({ ...body.reservation, paymentStatus: newStatus });
                }
                return res.status(200).json({ cloud: false, emailConfigured, updated: false, emailResult });
            }

            const list = await getReservationsList();
            const idx = list.findIndex((r) => String(r.code || '').toUpperCase() === code);
            if (idx === -1) {
                return res.status(404).json({ error: 'Reserva no encontrada en la nube.' });
            }

            list[idx] = {
                ...list[idx],
                paymentStatus: newStatus,
                updatedAt: new Date().toISOString()
            };

            let emailResult = null;
            if (triggerEmail) {
                emailResult = await sendConfirmationEmail(list[idx]);
                if (emailResult.sent) {
                    list[idx].confirmationEmailSent = true;
                    list[idx].confirmationEmailSentAt = new Date().toISOString();
                }
            }

            await saveReservationsList(list);
            return res.status(200).json({
                cloud: true,
                emailConfigured,
                updated: true,
                reservation: list[idx],
                emailResult
            });
        }

        if (req.method === 'DELETE') {
            const code = String(body.code || req.query?.code || '').trim().toUpperCase();
            const actorUsername = String(body.actorUsername || req.query?.actorUsername || '').trim().toLowerCase();

            if (!code) {
                return res.status(400).json({ error: 'Falta el código de reserva a eliminar.' });
            }

            // Verificar que el usuario sea Administrador Principal (role === 'owner')
            const adminUsers = await getAdminUsersList();
            const actor = adminUsers.find(
                (u) => u.active !== false && String(u.username || '').toLowerCase() === actorUsername
            );
            if (!actor || actor.role !== 'owner') {
                return res.status(403).json({
                    error: 'Solo el perfil de Administrador Principal puede eliminar reservas.'
                });
            }

            if (!cloud) {
                return res.status(200).json({ cloud: false, deleted: true, code });
            }

            const list = await getReservationsList();
            const nextList = list.filter((r) => String(r.code || '').toUpperCase() !== code);
            if (nextList.length === list.length) {
                return res.status(404).json({ error: 'Reserva no encontrada en la nube.' });
            }

            await saveReservationsList(nextList);
            return res.status(200).json({ cloud: true, deleted: true, code });
        }

        return res.status(405).json({ error: 'Método no permitido' });
    } catch (err) {
        console.error('[/api/reservations] Error:', err);
        return res.status(500).json({ error: 'Error interno procesando reservas.' });
    }
};
