/**
 * Apartado de Cliente ("Mis Reservas / Mi Cuenta"):
 * - Muestra las excursiones reservadas del cliente registrado automáticamente al reservar.
 * - Si el cliente cerró sesión o entra desde otro dispositivo, puede volver a iniciar sesión
 *   con su Email (usuario) y su DNI (contraseña).
 */

import { customerService } from '../services/customerService.js';
import { bookingService } from '../services/bookingService.js';
import { escapeHTML, formatARSFull, formatDateES, getStatusMeta } from '../utils/formatters.js';
import { showToast } from '../utils/toast.js';

let callbacks = {
    onOpenVoucher: () => {},
    onOpenPayment: () => {},
    onOpenBooking: () => {}
};

export function initCustomerPortal({ onOpenVoucher, onOpenPayment, onOpenBooking }) {
    callbacks = { onOpenVoucher, onOpenPayment, onOpenBooking };

    document.getElementById('navCustomerBtn')?.addEventListener('click', openCustomerPortal);
    document.getElementById('mobileCustomerBtn')?.addEventListener('click', openCustomerPortal);
    document.getElementById('customerPortalBackdrop')?.addEventListener('click', closeCustomerPortal);
    document.getElementById('customerPortalCloseBtn')?.addEventListener('click', closeCustomerPortal);

    // Toggle visibilidad de DNI en login
    const dniInput = document.getElementById('custLoginDni');
    const toggleBtn = document.getElementById('custLoginDniToggle');
    toggleBtn?.addEventListener('click', () => {
        if (!dniInput) return;
        const isPass = dniInput.type === 'password';
        dniInput.type = isPass ? 'text' : 'password';
        const icon = toggleBtn.querySelector('i');
        if (icon) icon.className = isPass ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye';
    });

    // Formulario de inicio de sesión (Email + DNI)
    document.getElementById('customerLoginForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const email = document.getElementById('custLoginEmail')?.value || '';
        const dni = document.getElementById('custLoginDni')?.value || '';
        const errEl = document.getElementById('custLoginError');
        const submitBtn = document.getElementById('custLoginSubmitBtn');

        if (errEl) errEl.classList.add('hidden');
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i>Ingresando...';
        }

        const result = await customerService.login(email, dni);

        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = '<i class="fa-solid fa-right-to-bracket mr-1.5"></i>Ver Mis Reservas';
        }

        if (!result.ok) {
            if (errEl) {
                errEl.textContent = result.error || 'No se pudo iniciar sesión.';
                errEl.classList.remove('hidden');
            }
            return;
        }

        showToast(`¡Bienvenido/a, ${result.customer.name}!`, 'success');
        renderPortalContent();
    });

    // Botón cerrar sesión
    document.getElementById('customerLogoutBtn')?.addEventListener('click', () => {
        customerService.logout();
        showToast('Sesión cerrada. Podés volver a entrar cuando quieras con tu email y DNI.', 'info');
        renderPortalContent();
    });

    // Botón actualizar estado desde la nube
    document.getElementById('customerRefreshBtn')?.addEventListener('click', async () => {
        const btn = document.getElementById('customerRefreshBtn');
        if (btn) btn.classList.add('animate-spin');
        await customerService.refreshMyReservations();
        if (btn) setTimeout(() => btn.classList.remove('animate-spin'), 400);
        renderPortalContent();
        showToast('Estado de tus reservas actualizado.', 'success', 2200);
    });

    // Botón reservar nueva excursión desde Mi Cuenta
    document.getElementById('customerNewBookingBtn')?.addEventListener('click', () => {
        closeCustomerPortal();
        callbacks.onOpenBooking();
    });

    // Mantener botones del header y vista sincronizados
    const syncUI = () => {
        updateHeaderCustomerButtons();
        if (isCustomerPortalOpen()) renderPortalContent();
    };
    customerService.subscribe(syncUI);
    bookingService.subscribe(syncUI);
    updateHeaderCustomerButtons();
}

export async function openCustomerPortal() {
    const modal = document.getElementById('customerPortalModal');
    if (!modal) return;

    modal.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
    renderPortalContent();

    if (customerService.getCurrentCustomer()) {
        await customerService.refreshMyReservations();
        renderPortalContent();
    } else {
        setTimeout(() => document.getElementById('custLoginEmail')?.focus(), 60);
    }
}

export function closeCustomerPortal() {
    document.getElementById('customerPortalModal')?.classList.add('hidden');
    document.body.classList.remove('overflow-hidden');
}

export function isCustomerPortalOpen() {
    const modal = document.getElementById('customerPortalModal');
    return Boolean(modal && !modal.classList.contains('hidden'));
}

function updateHeaderCustomerButtons() {
    const current = customerService.getCurrentCustomer();
    const myCount = current ? customerService.getMyReservations().length : 0;
    const firstName = current ? current.name.split(/\s+/)[0] : '';

    const desktopBtn = document.getElementById('navCustomerBtn');
    const mobileBtn = document.getElementById('mobileCustomerBtn');

    if (desktopBtn) {
        if (current) {
            desktopBtn.innerHTML = `
                <i class="fa-solid fa-user-check text-emerald-400" aria-hidden="true"></i>
                <span class="max-w-[96px] truncate">${escapeHTML(firstName)}</span>
                <span class="px-1.5 py-0.5 rounded-full bg-amber-500 text-stone-950 text-[10px] font-black leading-none">${myCount}</span>
            `;
        } else {
            desktopBtn.innerHTML = `
                <i class="fa-regular fa-user text-amber-400" aria-hidden="true"></i>
                <span>Mis Reservas</span>
            `;
        }
    }

    if (mobileBtn) {
        if (current) {
            mobileBtn.innerHTML = `
                <i class="fa-solid fa-user-check text-emerald-400" aria-hidden="true"></i>
                <span>Mi Cuenta (${escapeHTML(firstName)}) · ${myCount} reserva${myCount === 1 ? '' : 's'}</span>
            `;
        } else {
            mobileBtn.innerHTML = `
                <i class="fa-regular fa-user text-amber-400" aria-hidden="true"></i>
                <span>Mis Reservas / Iniciar Sesión</span>
            `;
        }
    }
}

function renderPortalContent() {
    const current = customerService.getCurrentCustomer();
    const loginView = document.getElementById('customerLoginView');
    const accountView = document.getElementById('customerAccountView');

    if (!current) {
        loginView?.classList.remove('hidden');
        accountView?.classList.add('hidden');
        return;
    }

    loginView?.classList.add('hidden');
    accountView?.classList.remove('hidden');

    const nameEl = document.getElementById('customerProfileName');
    const metaEl = document.getElementById('customerProfileMeta');
    if (nameEl) nameEl.textContent = current.name;
    if (metaEl) metaEl.textContent = `${current.email} · DNI ${current.dniDisplay || current.dniNorm}`;

    const listEl = document.getElementById('customerReservationsList');
    if (!listEl) return;

    const myRes = customerService.getMyReservations();
    if (myRes.length === 0) {
        listEl.innerHTML = `
            <div class="p-8 rounded-2xl bg-sierra-950 border border-stone-800 text-center space-y-2">
                <i class="fa-solid fa-compass text-amber-400 text-2xl" aria-hidden="true"></i>
                <p class="text-sm font-bold text-white">Todavía no tenés reservas activas</p>
                <p class="text-xs text-stone-400">Elegí tu próxima excursión de trekking y 4x4 y la vas a ver reflejada acá al instante.</p>
            </div>
        `;
        return;
    }

    listEl.innerHTML = myRes
        .map((r) => {
            const meta = getStatusMeta(r.paymentStatus);
            const emailBadge = r.confirmationEmailSent
                ? '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-950/90 text-sky-300 border border-sky-800/70 text-[10px] font-bold"><i class="fa-solid fa-envelope-circle-check"></i>Mail enviado</span>'
                : '';

            return `
                <article class="p-4 rounded-2xl bg-sierra-950 border border-stone-800 space-y-3">
                    <div class="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-stone-800/80">
                        <div>
                            <span class="font-mono text-xs font-black text-amber-400">${escapeHTML(r.code)}</span>
                            <h4 class="font-heading font-bold text-sm sm:text-base text-white mt-0.5">${escapeHTML(r.tourName)}</h4>
                        </div>
                        <div class="flex flex-wrap items-center gap-1.5">
                            <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold ${meta.badgeClass}">
                                <i class="${meta.icon}" aria-hidden="true"></i>${meta.label}
                            </span>
                            ${emailBadge}
                        </div>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-stone-300">
                        <div><span class="text-stone-400">Salida:</span> <strong class="text-amber-300">${escapeHTML(formatDateES(r.tourDate))} · ${escapeHTML(r.tourTime)} hs</strong></div>
                        <div><span class="text-stone-400">Pasajeros:</span> <strong class="text-white">${r.totalPax} pax</strong> (${r.adults}A${r.children > 0 ? `, ${r.children}M` : ''})</div>
                        <div><span class="text-stone-400">Pick-up:</span> <strong class="text-stone-200">${escapeHTML(r.pickupZone)} — ${escapeHTML(r.hotel)}</strong></div>
                        <div><span class="text-stone-400">Total:</span> <strong class="text-white">${formatARSFull(r.totalPrice)}</strong></div>
                    </div>

                    <div class="flex flex-wrap items-center gap-2 pt-2 border-t border-stone-800/70">
                        <button type="button" data-cust-voucher="${escapeHTML(r.code)}" class="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-stone-950 font-heading font-black text-[11px] uppercase tracking-wider flex items-center gap-1.5 transition-colors">
                            <i class="fa-solid fa-ticket" aria-hidden="true"></i><span>Ver Voucher</span>
                        </button>
                        ${
                            r.paymentStatus === 'pending'
                                ? `<button type="button" data-cust-pay="${escapeHTML(r.code)}" class="px-3.5 py-2 rounded-xl bg-stone-800 hover:bg-stone-700 text-emerald-300 border border-emerald-700/50 font-bold text-[11px] flex items-center gap-1.5 transition-colors">
                                       <i class="fa-solid fa-wallet" aria-hidden="true"></i><span>${r.paymentMethod === 'mercadopago' ? 'Pagar con Mercado Pago' : 'Ver Alias / CVU'}</span>
                                   </button>`
                                : ''
                        }
                    </div>
                </article>
            `;
        })
        .join('');

    listEl.querySelectorAll('[data-cust-voucher]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const res = bookingService.getByCode(btn.getAttribute('data-cust-voucher'));
            if (res) {
                closeCustomerPortal();
                callbacks.onOpenVoucher(res);
            }
        });
    });

    listEl.querySelectorAll('[data-cust-pay]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const res = bookingService.getByCode(btn.getAttribute('data-cust-pay'));
            if (res) {
                closeCustomerPortal();
                callbacks.onOpenPayment(res);
            }
        });
    });
}
