/**
 * Punto de entrada principal de Merlo Aventura.
 * Conecta navegación, hero, catálogo, detalle GPS, stepper de reservas,
 * pagos/voucher y panel de administración seguro.
 */

import { bookingService } from './services/bookingService.js';
import { showToast } from './utils/toast.js';
import { initNavigationAndHero } from './components/navigationHero.js';
import { initCatalog } from './components/catalog.js';
import {
    closeExcursionDetailModal,
    initExcursionDetailModal,
    isExcursionDetailOpen,
    openExcursionDetailModal
} from './components/excursionDetailModal.js';
import {
    closeBookingModal,
    initBookingStepper,
    isBookingModalOpen,
    openBookingModal
} from './components/bookingStepper.js';
import {
    closeAllPaymentModals,
    handlePostBookingFlow,
    initPaymentAndVoucher,
    isAnyPaymentOrVoucherOpen,
    openVoucherModal
} from './components/paymentVoucher.js';
import {
    closeAllAdminModals,
    initAdminPanel,
    isAdminOpen,
    openAdminEntry
} from './components/adminPanel.js';
import {
    closeCustomerPortal,
    initCustomerPortal,
    isCustomerPortalOpen
} from './components/customerPortal.js';
import { initWeatherWidget } from './components/weatherWidget.js';
import { initGoogleReviews } from './components/googleReviews.js';

document.addEventListener('DOMContentLoaded', () => {
    // 1. Navegación, Hero, Flota, Paso a Paso, Testimonios, FAQ, Consulta y Footer
    initNavigationAndHero({
        onOpenBooking: (excId) => openBookingModal(excId),
        onOpenDetail: (excId) => openExcursionDetailModal(excId)
    });

    // 2. Catálogo con filtros y cards 4x4 vs Trekking
    initCatalog({
        onOpenDetail: (excId) => openExcursionDetailModal(excId),
        onOpenBooking: (excId) => openBookingModal(excId)
    });

    // 3. Modal de Detalle + Mapa Leaflet
    initExcursionDetailModal({
        onReserve: (excId) => openBookingModal(excId)
    });

    // 4. Stepper de Reserva
    initBookingStepper({
        onBookingCreated: (reservation) => handlePostBookingFlow(reservation)
    });

    // 5. Transferencia, Mercado Pago y Voucher Digital
    initPaymentAndVoucher();

    // 6. Panel de Administración protegido
    initAdminPanel({
        onOpenVoucher: (res) => openVoucherModal(res)
    });

    // 6b. Apartado de Clientes ("Mis Reservas" con Email + DNI)
    initCustomerPortal({
        onOpenVoucher: (res) => openVoucherModal(res),
        onOpenPayment: (res) => handlePostBookingFlow(res, { trackConversion: false }),
        onOpenBooking: () => openBookingModal()
    });

    // 6c. Clima en vivo (Villa de Merlo + Filo Serrano) y Reseñas de Google
    initWeatherWidget();
    initGoogleReviews();

    // Sincronizar reservas desde la nube al iniciar (si Upstash está conectado en Vercel)
    bookingService.syncFromCloud();

    // 7. Disparadores globales de botones estáticos en HTML
    document.querySelectorAll('[data-open-booking-global]').forEach((btn) => {
        btn.addEventListener('click', () => openBookingModal());
    });

    document.getElementById('footerAdminBtn')?.addEventListener('click', openAdminEntry);

    // 8. Accesibilidad: cierre de modales activos con tecla Escape
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (isAdminOpen()) {
            closeAllAdminModals();
        } else if (isCustomerPortalOpen()) {
            closeCustomerPortal();
        } else if (isAnyPaymentOrVoucherOpen()) {
            closeAllPaymentModals();
        } else if (isBookingModalOpen()) {
            closeBookingModal();
        } else if (isExcursionDetailOpen()) {
            closeExcursionDetailModal();
        }
    });

    // 9. Retorno automático desde Mercado Pago Checkout Pro (?mp_status=...&code=MA-XXXXX)
    const params = new URLSearchParams(window.location.search);
    const mpStatus = params.get('mp_status');
    const mpCode = params.get('code');
    if (mpStatus && mpCode) {
        const existing = bookingService.getByCode(mpCode);
        if (existing) {
            if (mpStatus === 'approved') {
                const updated = bookingService.updateStatus(mpCode, 'approved') || existing;
                showToast(`¡Pago acreditado en Mercado Pago! Reserva ${mpCode} aprobada.`, 'success', 5000);
                openVoucherModal(updated, { markConfirmationUrl: true, trackConversion: true });
                // Enviar correo automático de confirmación (idempotente si el webhook ya lo envió)
                bookingService.sendConfirmationEmail(mpCode, { force: false }).then((res) => {
                    if (res?.sent && !res?.alreadySent) {
                        showToast('Te enviamos el voucher de confirmación a tu email.', 'info', 4000);
                    }
                });
            } else if (mpStatus === 'pending') {
                showToast(`Tu pago en Mercado Pago está pendiente de acreditación (${mpCode}).`, 'info', 5000);
                openVoucherModal(existing);
                window.history.replaceState({}, document.title, '/');
            } else {
                showToast(`El pago en Mercado Pago no se completó (${mpCode}). Podés reintentar o transferir.`, 'warning', 5000);
                handlePostBookingFlow(existing, { trackConversion: false });
            }
        }
        return;
    }

    // 9b. Acceso directo o recarga en /reserva-confirmada?code=MA-XXXXX
    if (window.location.pathname === '/reserva-confirmada' && mpCode) {
        const existing = bookingService.getByCode(mpCode);
        if (existing) {
            openVoucherModal(existing, { markConfirmationUrl: true, trackConversion: false });
        }
        return;
    }

    // 10. Deep-links por URL (?admin=1, ?excursion=1 o ?reservar=1)
    if (params.get('admin') === '1' || window.location.hash === '#admin') {
        openAdminEntry();
        return;
    }
    const excParam = params.get('excursion');
    const bookParam = params.get('reservar');
    if (bookParam) {
        openBookingModal(Number(bookParam));
    } else if (excParam) {
        openExcursionDetailModal(Number(excParam));
    }
});
