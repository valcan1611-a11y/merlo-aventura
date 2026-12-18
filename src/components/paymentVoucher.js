/**
 * Flujos post-reserva:
 * 1. Modal Transferencia Bancaria (código MA-XXXXX, Alias/CBU copiables + feedback, WhatsApp prellenado)
 * 2. Modal Mercado Pago (checkout configurable o modo demo transparente sin falsos aprobados silenciosos)
 * 3. Voucher Digital (estado real, desglose completo, imprimir, copiar resumen y descargar .txt)
 */

import { bookingService } from '../services/bookingService.js';
import { settingsService } from '../services/settingsService.js';
import {
    buildWhatsAppUrl,
    copyToClipboard,
    formatARSFull,
    formatDateES,
    getStatusMeta
} from '../utils/formatters.js';
import { showToast } from '../utils/toast.js';

let activeReservation = null;
const trackedConversionCodes = new Set();

function markConfirmationUrlAndTrack(reservation, { trackConversion = true } = {}) {
    if (!reservation?.code) return;
    const params = new URLSearchParams({
        code: reservation.code,
        metodo: reservation.paymentMethod || 'transferencia'
    });
    const confirmUrl = `/reserva-confirmada?${params.toString()}`;

    if (window.location.pathname !== '/reserva-confirmada' || window.location.search !== `?${params.toString()}`) {
        try {
            window.history.pushState({ view: 'reserva-confirmada', code: reservation.code }, '', confirmUrl);
        } catch {
            // Ignorar si el navegador bloquea pushState (ej. file://)
        }
    }

    if (!trackConversion || trackedConversionCodes.has(reservation.code)) return;
    trackedConversionCodes.add(reservation.code);

    const payload = {
        booking_code: reservation.code,
        tour_name: reservation.tourName,
        value: Number(reservation.totalPrice) || 0,
        currency: 'ARS',
        payment_method: reservation.paymentMethod || 'transferencia',
        pax: Number(reservation.totalPax) || 1
    };

    // Google Tag Manager (dataLayer)
    if (Array.isArray(window.dataLayer)) {
        window.dataLayer.push({
            event: 'reserva_confirmada',
            page_path: confirmUrl,
            ...payload
        });
    }

    // Google Analytics 4 / Google Ads (gtag)
    if (typeof window.gtag === 'function') {
        window.gtag('event', 'page_view', {
            page_title: 'Reserva Confirmada | Merlo Aventura',
            page_location: `${window.location.origin}${confirmUrl}`,
            page_path: confirmUrl
        });
        window.gtag('event', 'generate_lead', {
            currency: 'ARS',
            value: payload.value,
            transaction_id: reservation.code,
            item_name: reservation.tourName
        });
    }

    // Vercel Web Analytics
    if (typeof window.va === 'function') {
        window.va('event', {
            name: 'reserva_confirmada',
            data: { code: reservation.code, metodo: payload.payment_method, total: payload.value }
        });
    }
}

function restoreHomeUrlIfConfirmation() {
    if (window.location.pathname === '/reserva-confirmada') {
        try {
            window.history.replaceState({}, document.title, '/');
        } catch {
            // Ignorar en entornos sin history API
        }
    }
}

export function initPaymentAndVoucher() {
    // Transferencia
    document.getElementById('transferBackdrop')?.addEventListener('click', closeTransferModal);
    document.getElementById('transferCloseBtn')?.addEventListener('click', closeTransferModal);
    document.getElementById('transferToVoucherBtn')?.addEventListener('click', () => {
        closeTransferModal();
        if (activeReservation) openVoucherModal(activeReservation, { markConfirmationUrl: true, trackConversion: false });
    });

    bindCopyButton('copyCodeBtn', () => activeReservation?.code || '');
    bindCopyButton('copyAliasBtn', () => settingsService.getSettings().bankAlias);
    bindCopyButton('copyCbuBtn', () => settingsService.getSettings().bankCbu);

    // Mercado Pago
    document.getElementById('mpBackdrop')?.addEventListener('click', closeMpModal);
    document.getElementById('mpCloseBtn')?.addEventListener('click', closeMpModal);
    document.getElementById('mpSwitchToTransferBtn')?.addEventListener('click', () => {
        closeMpModal();
        if (activeReservation) {
            markConfirmationUrlAndTrack(activeReservation, { trackConversion: false });
            openTransferModal(activeReservation);
        }
    });
    document.getElementById('mpDemoApproveBtn')?.addEventListener('click', () => {
        if (!activeReservation) return;
        const updated = bookingService.updateStatus(activeReservation.code, 'approved') || activeReservation;
        activeReservation = updated;
        closeMpModal();
        showToast(`Pago demo acreditado para reserva ${updated.code}.`, 'success');
        openVoucherModal(updated, { markConfirmationUrl: true, trackConversion: false });
    });
    document.getElementById('mpShowVoucherPendingBtn')?.addEventListener('click', () => {
        closeMpModal();
        if (activeReservation) openVoucherModal(activeReservation, { markConfirmationUrl: true, trackConversion: false });
    });

    // Voucher
    document.getElementById('voucherBackdrop')?.addEventListener('click', closeVoucherModal);
    document.getElementById('voucherCloseBtn')?.addEventListener('click', closeVoucherModal);
    document.getElementById('voucherDoneBtn')?.addEventListener('click', closeVoucherModal);
    document.getElementById('voucherPrintBtn')?.addEventListener('click', () => window.print());

    document.getElementById('voucherCopySummaryBtn')?.addEventListener('click', async (e) => {
        if (!activeReservation) return;
        const btn = e.currentTarget;
        const summary = bookingService.formatSummaryText(activeReservation, settingsService.getSettings());
        const ok = await copyToClipboard(summary);
        if (ok) {
            flashButtonCopied(btn, '¡Resumen copiado!');
            showToast('Resumen del voucher copiado al portapapeles.', 'success');
        } else {
            showToast('No se pudo copiar automáticamente.', 'error');
        }
    });

    document.getElementById('voucherDownloadTxtBtn')?.addEventListener('click', () => {
        if (!activeReservation) return;
        const summary = bookingService.formatSummaryText(activeReservation, settingsService.getSettings());
        const blob = new Blob([summary], { type: 'text/plain;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `voucher_${activeReservation.code}_merlo_aventura.txt`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('Comprobante descargado.', 'success');
    });

    // Sincronizar cambios de settings si el modal de transferencia está abierto
    settingsService.subscribe((settings) => {
        syncBankDetailsInTransferModal(settings);
    });
    syncBankDetailsInTransferModal(settingsService.getSettings());
}

export function handlePostBookingFlow(reservation, { trackConversion = true } = {}) {
    activeReservation = reservation;
    markConfirmationUrlAndTrack(reservation, { trackConversion });
    if (reservation.paymentMethod === 'mercadopago') {
        openMpModal(reservation);
    } else {
        openTransferModal(reservation);
    }
}

export function openTransferModal(res) {
    activeReservation = bookingService.getByCode(res.code) || res;
    const settings = settingsService.getSettings();
    syncBankDetailsInTransferModal(settings);

    setText('transferCodeDisplay', activeReservation.code);
    setText(
        'transferTourDisplay',
        `${activeReservation.tourName} (${formatDateES(activeReservation.tourDate)} · ${activeReservation.tourTime} hs)`
    );
    setText('transferTotalDisplay', formatARSFull(activeReservation.totalPrice));
    setText('transferRefDisplay', activeReservation.code);

    const extrasInfo =
        activeReservation.extrasSelected?.length > 0
            ? ` Extras: ${activeReservation.extrasSelected.map((ex) => `${ex.name} x${ex.qty}`).join(', ')}.`
            : '';

    const msg =
        `¡Hola Merlo Aventura! Realicé la reserva #${activeReservation.code} para "${activeReservation.tourName}" ` +
        `el ${formatDateES(activeReservation.tourDate)} a las ${activeReservation.tourTime} hs ` +
        `(${activeReservation.totalPax} pax: ${activeReservation.adults} adultos, ${activeReservation.children} menores).${extrasInfo} ` +
        `Pick-up: ${activeReservation.pickupZone} (${activeReservation.hotel}). ` +
        `Total a transferir: ${formatARSFull(activeReservation.totalPrice)}. Te adjunto el comprobante.`;

    const waBtn = document.getElementById('transferWhatsappBtn');
    if (waBtn) waBtn.href = buildWhatsAppUrl(settings.whatsappRaw, msg);

    document.getElementById('transferModal')?.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
}

export function closeTransferModal() {
    document.getElementById('transferModal')?.classList.add('hidden');
    document.body.classList.remove('overflow-hidden');
    restoreHomeUrlIfConfirmation();
}

export async function openMpModal(res) {
    activeReservation = bookingService.getByCode(res.code) || res;
    const settings = settingsService.getSettings();
    const hasConfiguredLink = settings.mpMode === 'link' && settings.mpCheckoutUrl?.startsWith('http');

    setText('mpCodeDisplay', activeReservation.code);
    setText('mpTourDisplay', `${activeReservation.tourName} (${formatDateES(activeReservation.tourDate)} · ${activeReservation.tourTime} hs)`);
    setText('mpTotalDisplay', formatARSFull(activeReservation.totalPrice));

    const loadingBox = document.getElementById('mpLoadingBox');
    const liveBox = document.getElementById('mpLiveCheckoutBox');
    const demoBox = document.getElementById('mpDemoCheckoutBox');
    const externalLink = document.getElementById('mpExternalPayLink');
    const liveHint = document.getElementById('mpLiveCheckoutHint');
    const requestLinkWa = document.getElementById('mpRequestLinkWhatsappBtn');

    if (requestLinkWa) {
        const msg =
            `¡Hola Merlo Aventura! Hice la reserva #${activeReservation.code} para "${activeReservation.tourName}" ` +
            `(${formatDateES(activeReservation.tourDate)} · ${activeReservation.tourTime} hs, ${activeReservation.totalPax} pax, ` +
            `Total: ${formatARSFull(activeReservation.totalPrice)}). ¿Me pasás el link de Mercado Pago para abonarla?`;
        requestLinkWa.href = buildWhatsAppUrl(settings.whatsappRaw, msg);
    }

    // Mostrar modal con spinner mientras consultamos /api/create-preference (Checkout Pro en Vercel)
    if (loadingBox) loadingBox.classList.remove('hidden');
    if (liveBox) liveBox.classList.add('hidden');
    if (demoBox) demoBox.classList.add('hidden');

    document.getElementById('mpCheckoutModal')?.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');

    let checkoutUrl = '';
    let isSandbox = false;

    try {
        const resp = await fetch('/api/create-preference', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                code: activeReservation.code,
                tourName: activeReservation.tourName,
                tourDate: activeReservation.tourDate,
                tourTime: activeReservation.tourTime,
                totalPax: activeReservation.totalPax,
                totalPrice: activeReservation.totalPrice,
                clientName: activeReservation.clientName,
                clientEmail: activeReservation.clientEmail
            })
        });
        if (resp.ok) {
            const data = await resp.json();
            if (data.configured && (data.init_point || data.sandbox_init_point)) {
                isSandbox = Boolean(data.is_sandbox);
                checkoutUrl = isSandbox ? (data.sandbox_init_point || data.init_point) : data.init_point;
            }
        }
    } catch {
        // Sin backend serverless activo (ej. vista local estática): aplicar fallback limpio
    }

    if (loadingBox) loadingBox.classList.add('hidden');

    if (checkoutUrl) {
        if (externalLink) {
            externalLink.href = checkoutUrl;
            externalLink.removeAttribute('target');
        }
        if (liveHint) {
            liveHint.textContent = isSandbox
                ? 'Modo Sandbox activo: serás redirigido al Checkout Pro de pruebas de Mercado Pago.'
                : 'Checkout Pro oficial listo: al completar el pago volverás automáticamente a tu Voucher Digital.';
        }
        if (liveBox) liveBox.classList.remove('hidden');
        if (demoBox) demoBox.classList.add('hidden');
    } else if (hasConfiguredLink) {
        if (externalLink) {
            externalLink.href = settings.mpCheckoutUrl;
            externalLink.setAttribute('target', '_blank');
        }
        if (liveHint) {
            liveHint.textContent = 'Tu reserva quedó registrada con código único. Una vez abonado, confirmamos tu pago y acreditamos el voucher.';
        }
        if (liveBox) liveBox.classList.remove('hidden');
        if (demoBox) demoBox.classList.add('hidden');
    } else {
        if (liveBox) liveBox.classList.add('hidden');
        if (demoBox) demoBox.classList.remove('hidden');
    }
}

export function closeMpModal() {
    document.getElementById('mpCheckoutModal')?.classList.add('hidden');
    document.body.classList.remove('overflow-hidden');
    restoreHomeUrlIfConfirmation();
}

export function openVoucherModal(res, { markConfirmationUrl = false, trackConversion = false } = {}) {
    activeReservation = bookingService.getByCode(res.code) || res;
    if (markConfirmationUrl) {
        markConfirmationUrlAndTrack(activeReservation, { trackConversion });
    }
    const settings = settingsService.getSettings();
    const statusMeta = getStatusMeta(activeReservation.paymentStatus);

    setText('vouchCode', activeReservation.code);
    setText('vouchTour', activeReservation.tourName);
    setText('vouchDateTime', `${formatDateES(activeReservation.tourDate)} · ${activeReservation.tourTime} hs`);
    setText(
        'vouchPax',
        `${activeReservation.totalPax} pax (${activeReservation.adults} Adulto${activeReservation.adults > 1 ? 's' : ''}${activeReservation.children > 0 ? `, ${activeReservation.children} Menor${activeReservation.children > 1 ? 'es' : ''}` : ''})`
    );
    setText(
        'vouchTotal',
        `${formatARSFull(activeReservation.totalPrice)} · ${activeReservation.paymentMethod === 'mercadopago' ? 'Mercado Pago' : 'Transferencia'}`
    );
    setText(
        'vouchClient',
        `${activeReservation.clientName} • Tel: ${activeReservation.clientPhone}${activeReservation.clientEmail ? ` • ${activeReservation.clientEmail}` : ''}`
    );
    setText('vouchHotel', `${activeReservation.pickupZone} — ${activeReservation.hotel}`);

    // Estado real en badge
    const statusBadge = document.getElementById('vouchStatusBadge');
    if (statusBadge) {
        statusBadge.className = `inline-flex items-center gap-1.5 text-xs uppercase font-bold tracking-wider px-3 py-1 rounded-full ${statusMeta.badgeClass}`;
        statusBadge.innerHTML = `<i class="${statusMeta.icon}" aria-hidden="true"></i><span>Estado: ${statusMeta.label}</span>`;
    }

    const extrasRow = document.getElementById('vouchExtrasBox');
    const extrasText = document.getElementById('vouchExtrasText');
    if (extrasRow && extrasText) {
        if (activeReservation.extrasSelected && activeReservation.extrasSelected.length > 0) {
            extrasText.textContent = activeReservation.extrasSelected
                .map((ex) => `${ex.name} (x${ex.qty} · ${formatARSFull(ex.subtotal)})`)
                .join(' | ');
            extrasRow.classList.remove('hidden');
        } else {
            extrasRow.classList.add('hidden');
        }
    }

    const waBtn = document.getElementById('voucherWhatsappBtn');
    if (waBtn) {
        const msg = `¡Hola Merlo Aventura! Comparto mi voucher #${activeReservation.code} para "${activeReservation.tourName}" el ${formatDateES(activeReservation.tourDate)} (${activeReservation.tourTime} hs). Titular: ${activeReservation.clientName}.`;
        waBtn.href = buildWhatsAppUrl(settings.whatsappRaw, msg);
    }

    document.getElementById('voucherModal')?.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
}

export function closeVoucherModal() {
    document.getElementById('voucherModal')?.classList.add('hidden');
    document.body.classList.remove('overflow-hidden');
    restoreHomeUrlIfConfirmation();
}

export function isAnyPaymentOrVoucherOpen() {
    return ['transferModal', 'mpCheckoutModal', 'voucherModal'].some((id) => {
        const el = document.getElementById(id);
        return Boolean(el && !el.classList.contains('hidden'));
    });
}

export function closeAllPaymentModals() {
    closeTransferModal();
    closeMpModal();
    closeVoucherModal();
}

function syncBankDetailsInTransferModal(settings) {
    setText('transferAliasText', settings.bankAlias);
    setText('transferCBUText', settings.bankCbu);
    setText('transferHolderText', settings.bankHolder);
    setText('transferCuitText', settings.bankCuit);
    setText('transferBankText', settings.bankName);
}

function bindCopyButton(btnId, getTextFn) {
    const btn = document.getElementById(btnId);
    if (!btn) return;

    btn.addEventListener('click', async () => {
        const value = getTextFn();
        if (!value) return;
        const ok = await copyToClipboard(value);
        if (ok) {
            flashButtonCopied(btn, '¡Copiado!');
            showToast(`Copiado: ${value}`, 'success', 2400);
        } else {
            showToast('No se pudo copiar automáticamente.', 'error');
        }
    });
}

function flashButtonCopied(btn, label) {
    const prevHtml = btn.innerHTML;
    btn.innerHTML = `<i class="fa-solid fa-check text-emerald-400" aria-hidden="true"></i> <span>${label}</span>`;
    setTimeout(() => {
        btn.innerHTML = prevHtml;
    }, 2000);
}

function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
}
