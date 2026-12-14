/**
 * Utilidades compartidas para funciones serverless de Vercel:
 * - Persistencia en Upstash Redis / Vercel KV (REST API nativa, cero dependencias npm)
 * - Envío de emails HTML de confirmación vía Resend API (fetch nativo)
 */

const RESERVATIONS_KEY = 'merlo_aventura:reservations';
const CUSTOMERS_KEY = 'merlo_aventura:customers';
const ADMIN_USERS_KEY = 'merlo_aventura:admin_users';
const { DEFAULT_ADMIN_USERS } = require('./catalog');

function getRedisCredentials() {
    const url = (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '').trim().replace(/\/$/, '');
    const token = (process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '').trim();
    return { url, token, configured: Boolean(url && token) };
}

function isCloudConfigured() {
    return getRedisCredentials().configured;
}

function isEmailConfigured() {
    return Boolean((process.env.RESEND_API_KEY || '').trim());
}

async function redisCommand(commandArgs) {
    const { url, token, configured } = getRedisCredentials();
    if (!configured) return null;

    const resp = await fetch(url, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify(commandArgs)
    });

    if (!resp.ok) {
        const text = await resp.text();
        throw new Error(`Upstash Redis error ${resp.status}: ${text}`);
    }

    const data = await resp.json();
    return data.result;
}

async function getReservationsList() {
    if (!isCloudConfigured()) return [];
    const raw = await redisCommand(['GET', RESERVATIONS_KEY]);
    if (!raw) return [];
    try {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

async function saveReservationsList(list) {
    if (!isCloudConfigured()) return false;
    await redisCommand(['SET', RESERVATIONS_KEY, JSON.stringify(list)]);
    return true;
}

async function getCustomersMap() {
    if (!isCloudConfigured()) return {};
    const raw = await redisCommand(['GET', CUSTOMERS_KEY]);
    if (!raw) return {};
    try {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
        return {};
    }
}

async function saveCustomersMap(map) {
    if (!isCloudConfigured()) return false;
    await redisCommand(['SET', CUSTOMERS_KEY, JSON.stringify(map)]);
    return true;
}

async function getAdminUsersList() {
    if (!isCloudConfigured()) return DEFAULT_ADMIN_USERS.map((u) => ({ ...u }));
    const raw = await redisCommand(['GET', ADMIN_USERS_KEY]);
    if (!raw) return DEFAULT_ADMIN_USERS.map((u) => ({ ...u }));
    try {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_ADMIN_USERS.map((u) => ({ ...u }));
    } catch {
        return DEFAULT_ADMIN_USERS.map((u) => ({ ...u }));
    }
}

async function saveAdminUsersList(users) {
    if (!isCloudConfigured()) return false;
    await redisCommand(['SET', ADMIN_USERS_KEY, JSON.stringify(users)]);
    return true;
}

function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
}

function normalizeDni(dni) {
    return String(dni || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function formatMoneyAR(amount) {
    return new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 }).format(Math.round(Number(amount) || 0));
}

function buildConfirmationEmailHtml(res) {
    const extrasHtml =
        Array.isArray(res.extrasSelected) && res.extrasSelected.length > 0
            ? res.extrasSelected
                  .map(
                      (ex) =>
                          `<li style="margin:4px 0;color:#d6d3d1;">${escapeHtml(ex.name)} (x${ex.qty}) — $${formatMoneyAR(ex.subtotal)} ARS</li>`
                  )
                  .join('')
            : '<li style="margin:4px 0;color:#a8a29e;">Sin opcionales adicionales</li>';

    const payLabel = res.paymentMethod === 'mercadopago' ? 'Mercado Pago' : 'Transferencia Bancaria';

    return `
<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background:#0a0e0d;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f5f5f4;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#0a0e0d;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#1c1917;border:1px solid #292524;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#111715,#292524);padding:28px 24px;text-align:center;border-bottom:1px solid #292524;">
              <div style="display:inline-block;background:#064e3b;color:#6ee7b7;font-size:11px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;padding:6px 14px;border-radius:999px;border:1px solid #047857;">
                ✓ Pago Confirmado · Voucher Oficial
              </div>
              <h1 style="margin:14px 0 4px;font-size:24px;color:#ffffff;letter-spacing:-0.3px;">¡Tu lugar está confirmado!</h1>
              <p style="margin:0;font-size:13px;color:#a8a29e;">Merlo Aventura · Villa de Merlo, San Luis</p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;">
              <p style="margin:0 0 16px;font-size:14px;color:#e7e5e4;line-height:1.5;">
                Hola <strong>${escapeHtml(res.clientName)}</strong>, confirmamos el pago de tu excursión. A continuación tenés tu voucher digital con todos los datos para el día de la salida:
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#111715;border:1px solid #292524;border-radius:14px;padding:18px;">
                <tr>
                  <td style="padding-bottom:12px;border-bottom:1px solid #292524;">
                    <span style="font-size:11px;text-transform:uppercase;color:#a8a29e;display:block;">Código de Reserva</span>
                    <span style="font-size:22px;font-weight:900;font-family:monospace;color:#f59e0b;">${escapeHtml(res.code)}</span>
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:12px;font-size:13px;line-height:1.7;color:#e7e5e4;">
                    <div><span style="color:#a8a29e;">Excursión:</span> <strong>${escapeHtml(res.tourName)}</strong></div>
                    <div><span style="color:#a8a29e;">Fecha y turno:</span> <strong style="color:#fbbf24;">${escapeHtml(res.tourDate)} · ${escapeHtml(res.tourTime)} hs</strong></div>
                    <div><span style="color:#a8a29e;">Pasajeros:</span> <strong>${res.totalPax} pax</strong> (${res.adults} adultos${res.children > 0 ? `, ${res.children} menores` : ''})</div>
                    <div><span style="color:#a8a29e;">Pick-up:</span> <strong>${escapeHtml(res.pickupZone)} — ${escapeHtml(res.hotel)}</strong></div>
                    <div><span style="color:#a8a29e;">Total abonado:</span> <strong>$${formatMoneyAR(res.totalPrice)} ARS</strong> (${payLabel})</div>
                  </td>
                </tr>
                <tr>
                  <td style="padding-top:12px;border-top:1px solid #292524;">
                    <span style="font-size:11px;text-transform:uppercase;color:#a8a29e;display:block;margin-bottom:4px;">Opcionales</span>
                    <ul style="margin:0;padding-left:18px;font-size:12px;">${extrasHtml}</ul>
                  </td>
                </tr>
              </table>

              <div style="margin-top:18px;background:#0c1f1a;border:1px solid #065f46;border-radius:12px;padding:14px;font-size:12px;color:#d1fae5;line-height:1.5;">
                <strong>Acceso a "Mis Reservas":</strong> Podés consultar tu reserva y descargar tu voucher en cualquier momento desde nuestra web ingresando con tu email (<strong>${escapeHtml(res.clientEmail)}</strong>) y tu DNI como contraseña.
              </div>

              <p style="margin:20px 0 0;font-size:12px;color:#a8a29e;text-align:center;">
                ¿Necesitás coordinar algún detalle? Escribinos por WhatsApp mencionando el código <strong>${escapeHtml(res.code)}</strong>.<br>
                ¡Nos vemos en las Sierras de los Comechingones!
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function getEmailFrom() {
    return (process.env.RESEND_FROM_EMAIL || 'Merlo Aventura <reservas@merlo-aventura.com>')
        .trim()
        .replace(/^["']|["']$/g, '');
}

async function sendConfirmationEmail(reservation) {
    const apiKey = (process.env.RESEND_API_KEY || '').trim().replace(/^["']|["']$/g, '');
    if (!apiKey) {
        return {
            sent: false,
            configured: false,
            reason: 'RESEND_API_KEY no configurada en Vercel Environment Variables'
        };
    }

    const toEmail = normalizeEmail(reservation.clientEmail);
    if (!toEmail) {
        return { sent: false, configured: true, error: 'La reserva no tiene email de cliente.' };
    }

    const fromEmail = getEmailFrom();

    const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            from: fromEmail,
            to: [toEmail],
            subject: `✓ Reserva Confirmada #${reservation.code} — ${reservation.tourName} | Merlo Aventura`,
            html: buildConfirmationEmailHtml(reservation)
        })
    });

    const data = await resp.json();
    if (!resp.ok) {
        console.error('[Resend] Error:', resp.status, data);
        return {
            sent: false,
            configured: true,
            error: data.message || 'Resend rechazó el envío del correo.'
        };
    }

    return { sent: true, configured: true, id: data.id };
}

module.exports = {
    isCloudConfigured,
    isEmailConfigured,
    getEmailFrom,
    getReservationsList,
    saveReservationsList,
    getCustomersMap,
    saveCustomersMap,
    getAdminUsersList,
    saveAdminUsersList,
    normalizeEmail,
    normalizeDni,
    sendConfirmationEmail
};
