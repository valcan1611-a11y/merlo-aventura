/**
 * API Serverless para enviar el mail de confirmación de reserva (vía Resend).
 * Se dispara automáticamente al acreditarse Mercado Pago o manualmente desde Admin al confirmar una transferencia.
 */

const {
    isCloudConfigured,
    getReservationsList,
    saveReservationsList,
    sendConfirmationEmail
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

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
        const force = Boolean(body.force);
        let reservation = body.reservation || null;
        const code = String(body.code || reservation?.code || '').trim().toUpperCase();

        const cloud = isCloudConfigured();
        let list = null;
        let idx = -1;

        if (cloud && code) {
            list = await getReservationsList();
            idx = list.findIndex((r) => String(r.code || '').toUpperCase() === code);
            if (idx >= 0) {
                reservation = { ...list[idx], ...(reservation || {}) };
            }
        }

        if (!reservation || !reservation.clientEmail) {
            return res.status(400).json({ sent: false, error: 'Datos de reserva o email de cliente faltantes.' });
        }

        // Evitar duplicados en llamadas automáticas (webhook + retorno de Mercado Pago)
        if (!force && reservation.confirmationEmailSent) {
            return res.status(200).json({ sent: true, alreadySent: true, configured: true });
        }

        const result = await sendConfirmationEmail(reservation);

        if (result.sent && cloud && list && idx >= 0) {
            list[idx].confirmationEmailSent = true;
            list[idx].confirmationEmailSentAt = new Date().toISOString();
            await saveReservationsList(list);
        }

        return res.status(200).json(result);
    } catch (err) {
        console.error('[/api/send-email] Error:', err);
        return res.status(500).json({ sent: false, error: 'Error interno enviando el correo.' });
    }
};
