/**
 * Vercel Serverless Function — Mercado Pago Checkout Pro
 * Crea una preferencia de pago con el monto exacto de la reserva
 * usando la variable de entorno privada MP_ACCESS_TOKEN.
 */

module.exports = async function handler(req, res) {
    if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        return res.status(204).end();
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ error: 'Método no permitido' });
    }

    const accessToken = (process.env.MP_ACCESS_TOKEN || '').trim();
    if (!accessToken) {
        return res.status(200).json({
            configured: false,
            reason: 'MP_ACCESS_TOKEN no configurado en Vercel Environment Variables'
        });
    }

    try {
        const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
        const code = String(body.code || '').trim();
        const tourName = String(body.tourName || 'Excursión Merlo Aventura').trim();
        const tourDate = String(body.tourDate || '').trim();
        const tourTime = String(body.tourTime || '').trim();
        const totalPax = Number(body.totalPax) || 1;
        const totalPrice = Math.round(Number(body.totalPrice) || 0);
        const clientName = String(body.clientName || '').trim();
        const clientEmail = String(body.clientEmail || '').trim();

        if (!code || totalPrice <= 0) {
            return res.status(400).json({ error: 'Datos de reserva inválidos (código o monto).' });
        }

        const proto = req.headers['x-forwarded-proto'] || 'https';
        const host = req.headers['x-forwarded-host'] || req.headers.host;
        const origin = host ? `${proto}://${host}` : 'https://www.merlo-aventura.com';

        const encodedCode = encodeURIComponent(code);
        const backUrls = {
            success: `${origin}/reserva-confirmada?mp_status=approved&code=${encodedCode}`,
            pending: `${origin}/?mp_status=pending&code=${encodedCode}`,
            failure: `${origin}/?mp_status=failure&code=${encodedCode}`
        };

        const preferencePayload = {
            items: [
                {
                    id: code,
                    title: `Merlo Aventura — ${tourName}`.slice(0, 250),
                    description: `Reserva ${code} · ${tourDate} ${tourTime} hs · ${totalPax} pax`.slice(0, 250),
                    category_id: 'travels',
                    quantity: 1,
                    currency_id: 'ARS',
                    unit_price: totalPrice
                }
            ],
            payer: {
                ...(clientName ? { name: clientName } : {}),
                ...(clientEmail ? { email: clientEmail } : {})
            },
            external_reference: code,
            statement_descriptor: 'MERLO AVENTURA',
            back_urls: backUrls,
            ...(origin.startsWith('https://') ? { notification_url: `${origin}/api/mp-webhook`, auto_return: 'approved' } : {})
        };

        const mpResponse = await fetch('https://api.mercadopago.com/checkout/preferences', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`
            },
            body: JSON.stringify(preferencePayload)
        });

        const mpData = await mpResponse.json();

        if (!mpResponse.ok) {
            console.error('[MP Checkout Pro] Error API:', mpResponse.status, mpData);
            return res.status(502).json({
                configured: true,
                error: mpData.message || 'Mercado Pago rechazó la creación de preferencia.'
            });
        }

        const isSandbox = accessToken.startsWith('TEST-');
        return res.status(200).json({
            configured: true,
            id: mpData.id,
            init_point: mpData.init_point,
            sandbox_init_point: mpData.sandbox_init_point,
            is_sandbox: isSandbox
        });
    } catch (err) {
        console.error('[MP Checkout Pro] Excepción:', err);
        return res.status(500).json({ configured: true, error: 'Error interno creando preferencia de Mercado Pago.' });
    }
}
