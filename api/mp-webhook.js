/**
 * Webhook de Mercado Pago (Checkout Pro).
 * Cuando Mercado Pago acredita un pago, verifica el estado real contra la API de MP,
 * aprueba la reserva en Upstash Redis y envía automáticamente el mail de confirmación.
 */

const {
    isCloudConfigured,
    getReservationsList,
    saveReservationsList,
    sendConfirmationEmail
} = require('./_lib/store');

module.exports = async function handler(req, res) {
    if (req.method !== 'POST' && req.method !== 'GET') {
        return res.status(405).end();
    }

    const accessToken = (process.env.MP_ACCESS_TOKEN || '').trim();
    if (!accessToken) {
        return res.status(200).json({ received: true, skipped: 'MP_ACCESS_TOKEN missing' });
    }

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
        const topic = body.type || body.topic || req.query?.type || req.query?.topic || '';
        const paymentId = body.data?.id || req.query?.['data.id'] || req.query?.id || '';

        if (!paymentId || (topic && !String(topic).includes('payment'))) {
            return res.status(200).json({ received: true, ignored: true });
        }

        const mpResp = await fetch(`https://api.mercadopago.com/v1/payments/${encodeURIComponent(paymentId)}`, {
            headers: { Authorization: `Bearer ${accessToken}` }
        });

        if (!mpResp.ok) {
            return res.status(200).json({ received: true, mpError: mpResp.status });
        }

        const payment = await mpResp.json();
        const code = String(payment.external_reference || '').trim().toUpperCase();
        if (!code || !isCloudConfigured()) {
            return res.status(200).json({ received: true, code, status: payment.status });
        }

        const list = await getReservationsList();
        const idx = list.findIndex((r) => String(r.code || '').toUpperCase() === code);
        if (idx === -1) {
            return res.status(200).json({ received: true, notFound: code });
        }

        if (payment.status === 'approved') {
            list[idx].paymentStatus = 'approved';
            list[idx].mpPaymentId = String(paymentId);
            list[idx].updatedAt = new Date().toISOString();

            if (!list[idx].confirmationEmailSent) {
                const emailRes = await sendConfirmationEmail(list[idx]);
                if (emailRes.sent) {
                    list[idx].confirmationEmailSent = true;
                    list[idx].confirmationEmailSentAt = new Date().toISOString();
                }
            }
            await saveReservationsList(list);
        }

        return res.status(200).json({ received: true, code, status: payment.status });
    } catch (err) {
        console.error('[/api/mp-webhook] Error:', err);
        return res.status(200).json({ received: true, error: true });
    }
};
