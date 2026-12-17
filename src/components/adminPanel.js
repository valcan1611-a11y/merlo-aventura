/**
 * Panel de Administración Multi-Usuario con Roles (Owner, Operador, Asistente IA "Pia"):
 * - Login con Usuario + Contraseña (ej. admin / pia)
 * - Pestaña Calendario mensual interactivo + cupos por día
 * - Pestaña Reservas con búsqueda, filtros, estados, Aprobar + Mail y CSV
 * - Pestaña Nueva Reserva (para Pia y administradores, con cálculo en vivo y cupos reales)
 * - Pestaña Usuarios Admin (crear usuarios, activar/desactivar, API Key de Pia)
 * - Pestaña Ajustes del Sitio (solo Owner)
 */

import { EXCURSIONS, getExcursionById } from '../data/excursions.js';
import { SITE_CONFIG } from '../data/siteConfig.js';
import { adminUserService, ROLE_PRESETS } from '../services/adminUserService.js';
import { bookingService } from '../services/bookingService.js';
import { customerService } from '../services/customerService.js';
import { settingsService } from '../services/settingsService.js';
import {
    buildWhatsAppUrl,
    copyToClipboard,
    escapeHTML,
    formatARS,
    formatARSFull,
    formatDateES,
    getStatusMeta
} from '../utils/formatters.js';
import { showToast } from '../utils/toast.js';

const todayIso = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const adminState = {
    activeTab: 'reservations', // 'calendar' | 'reservations' | 'create' | 'users' | 'settings'
    searchQuery: '',
    statusFilter: 'all',
    calYear: new Date().getFullYear(),
    calMonth: new Date().getMonth(), // 0-11
    selectedDate: todayIso()
};

let onOpenVoucherCallback = () => {};

export function initAdminPanel({ onOpenVoucher }) {
    onOpenVoucherCallback = onOpenVoucher;
    bindAuthModal();
    bindDashboardEvents();
    populateCreateBookingFormOptions();

    bookingService.subscribe(() => {
        if (isAdminDashboardOpen()) renderActiveAdminView();
    });
}

export function openAdminEntry() {
    if (adminUserService.getSessionUser()) {
        openAdminDashboard();
    } else {
        openAdminAuthModal();
    }
}

function openAdminAuthModal() {
    const modal = document.getElementById('adminAuthModal');
    const userInput = document.getElementById('adminUsernameInput');
    const pinInput = document.getElementById('adminPinInput');
    const errorEl = document.getElementById('adminPinError');
    if (!modal) return;

    if (userInput && !userInput.value) userInput.value = 'admin';
    if (pinInput) pinInput.value = '';
    if (errorEl) errorEl.classList.add('hidden');
    modal.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');
    setTimeout(() => pinInput?.focus(), 60);
}

export function closeAdminAuthModal() {
    document.getElementById('adminAuthModal')?.classList.add('hidden');
    document.body.classList.remove('overflow-hidden');
}

async function openAdminDashboard() {
    const user = adminUserService.getSessionUser();
    if (!user) {
        openAdminAuthModal();
        return;
    }

    applyRolePermissionsToUI(user);
    populateSettingsForm(settingsService.getSettings());

    // Pia abre directo en el Calendario; admins humanos abren en Reservas
    const initialTab = user.role === 'ai_assistant' ? 'calendar' : 'reservations';
    switchAdminTab(initialTab);

    document.getElementById('adminModal')?.classList.remove('hidden');
    document.body.classList.add('overflow-hidden');

    await syncAdminFromCloud(false);
}

export function closeAdminDashboard() {
    document.getElementById('adminModal')?.classList.add('hidden');
    document.body.classList.remove('overflow-hidden');
}

export function isAdminOpen() {
    const auth = document.getElementById('adminAuthModal');
    const dash = document.getElementById('adminModal');
    return Boolean(
        (auth && !auth.classList.contains('hidden')) || (dash && !dash.classList.contains('hidden'))
    );
}

function isAdminDashboardOpen() {
    const dash = document.getElementById('adminModal');
    return Boolean(dash && !dash.classList.contains('hidden'));
}

export function closeAllAdminModals() {
    closeAdminAuthModal();
    closeAdminDashboard();
}

function applyRolePermissionsToUI(user) {
    const perms = user.permissions || {};
    const roleMeta = ROLE_PRESETS[user.role] || ROLE_PRESETS.operator;

    const userBadge = document.getElementById('adminCurrentUserBadge');
    if (userBadge) {
        userBadge.className = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold ${roleMeta.badgeClass}`;
        userBadge.innerHTML = `<i class="${user.isAI ? 'fa-solid fa-robot' : 'fa-solid fa-user-shield'}" aria-hidden="true"></i><span>${escapeHTML(user.displayName)}</span>`;
    }

    document.getElementById('adminTabUsersBtn')?.classList.toggle('hidden', !perms.manageUsers);
    document.getElementById('adminTabSettingsBtn')?.classList.toggle('hidden', !perms.manageSettings);
    document.getElementById('adminTabCreateBtn')?.classList.toggle('hidden', !perms.createReservation);

    const statusFieldWrap = document.getElementById('admCreateStatusWrap');
    if (statusFieldWrap) {
        statusFieldWrap.classList.toggle('hidden', !perms.manageStatus);
    }
}

async function syncAdminFromCloud(showFeedback = true) {
    const btn = document.getElementById('adminRefreshCloudBtn');
    const icon = btn?.querySelector('i');
    if (icon) icon.classList.add('fa-spin');

    const [status] = await Promise.all([
        bookingService.syncFromCloud(),
        adminUserService.syncFromCloud()
    ]);

    updateCloudStatusBadges(status.cloud, status.emailConfigured);
    renderActiveAdminView();

    if (icon) setTimeout(() => icon.classList.remove('fa-spin'), 300);
    if (showFeedback) {
        showToast(
            status.cloud
                ? 'Datos sincronizados desde la nube (Upstash Redis).'
                : 'Modo local activo (conectá Upstash Redis en Vercel Storage para sincronizar entre dispositivos).',
            status.cloud ? 'success' : 'info'
        );
    }
}

function updateCloudStatusBadges(cloudOn, emailOn) {
    const cloudEl = document.getElementById('adminCloudBadge');
    const emailEl = document.getElementById('adminEmailBadge');
    if (cloudEl) {
        cloudEl.className = cloudOn
            ? 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-950/90 text-emerald-300 border border-emerald-700/60'
            : 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-amber-950/80 text-amber-300 border border-amber-700/50';
        cloudEl.innerHTML = cloudOn
            ? '<i class="fa-solid fa-cloud-check"></i><span>Nube Upstash activa</span>'
            : '<i class="fa-solid fa-hard-drive"></i><span>Modo Local</span>';
    }
    if (emailEl) {
        emailEl.className = emailOn
            ? 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-sky-950/90 text-sky-300 border border-sky-700/60'
            : 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold bg-stone-900 text-stone-400 border border-stone-700';
        emailEl.innerHTML = emailOn
            ? '<i class="fa-solid fa-envelope-circle-check"></i><span>Resend activo</span>'
            : '<i class="fa-regular fa-envelope"></i><span>Sin RESEND_API_KEY</span>';
    }
}

function bindAuthModal() {
    document.getElementById('adminAuthBackdrop')?.addEventListener('click', closeAdminAuthModal);
    document.getElementById('adminAuthCloseBtn')?.addEventListener('click', closeAdminAuthModal);

    const toggleVisBtn = document.getElementById('adminPinToggleVisBtn');
    const pinInput = document.getElementById('adminPinInput');
    toggleVisBtn?.addEventListener('click', () => {
        if (!pinInput) return;
        const isPassword = pinInput.type === 'password';
        pinInput.type = isPassword ? 'text' : 'password';
        const icon = toggleVisBtn.querySelector('i');
        if (icon) icon.className = isPassword ? 'fa-regular fa-eye-slash' : 'fa-regular fa-eye';
    });

    // Atajos rápidos para elegir usuario (admin / pia)
    document.querySelectorAll('[data-admin-quick-user]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const u = btn.getAttribute('data-admin-quick-user');
            const userInput = document.getElementById('adminUsernameInput');
            if (userInput) userInput.value = u;
            pinInput?.focus();
        });
    });

    document.getElementById('adminAuthForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const username = document.getElementById('adminUsernameInput')?.value || 'admin';
        const password = pinInput?.value || '';
        const errorEl = document.getElementById('adminPinError');
        const submitBtn = document.getElementById('adminAuthSubmitBtn');

        if (errorEl) errorEl.classList.add('hidden');
        if (submitBtn) submitBtn.disabled = true;

        const res = await adminUserService.login(username, password);
        if (submitBtn) submitBtn.disabled = false;

        if (res.ok) {
            closeAdminAuthModal();
            openAdminDashboard();
            showToast(`Sesión iniciada como ${res.user.displayName}.`, 'success');
        } else {
            if (errorEl) {
                errorEl.textContent = res.error || 'Usuario o contraseña incorrectos.';
                errorEl.classList.remove('hidden');
            }
            pinInput?.focus();
            pinInput?.select();
        }
    });
}

function bindDashboardEvents() {
    document.getElementById('adminBackdrop')?.addEventListener('click', closeAdminDashboard);
    document.getElementById('adminCloseBtn')?.addEventListener('click', closeAdminDashboard);

    document.getElementById('adminLogoutBtn')?.addEventListener('click', () => {
        adminUserService.logout();
        closeAdminDashboard();
        showToast('Sesión cerrada.', 'info');
    });

    document.getElementById('adminTabCalendarBtn')?.addEventListener('click', () => switchAdminTab('calendar'));
    document.getElementById('adminTabReservationsBtn')?.addEventListener('click', () => switchAdminTab('reservations'));
    document.getElementById('adminTabCreateBtn')?.addEventListener('click', () => switchAdminTab('create'));
    document.getElementById('adminTabUsersBtn')?.addEventListener('click', () => switchAdminTab('users'));
    document.getElementById('adminTabSettingsBtn')?.addEventListener('click', () => switchAdminTab('settings'));

    document.getElementById('adminRefreshCloudBtn')?.addEventListener('click', () => syncAdminFromCloud(true));
    document.getElementById('adminExportCsvBtn')?.addEventListener('click', exportFilteredCSV);
    document.getElementById('adminSettingsForm')?.addEventListener('submit', handleSaveSettings);

    // Filtros de reservas
    document.getElementById('adminSearchInput')?.addEventListener('input', (e) => {
        adminState.searchQuery = e.target.value;
        renderReservationsTable();
    });

    document.querySelectorAll('[data-admin-status-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
            adminState.statusFilter = btn.getAttribute('data-admin-status-filter');
            updateStatusFilterPills();
            renderReservationsTable();
        });
    });

    // Navegación del calendario mensual
    document.getElementById('calPrevMonthBtn')?.addEventListener('click', () => {
        adminState.calMonth -= 1;
        if (adminState.calMonth < 0) {
            adminState.calMonth = 11;
            adminState.calYear -= 1;
        }
        renderCalendarView();
    });

    document.getElementById('calNextMonthBtn')?.addEventListener('click', () => {
        adminState.calMonth += 1;
        if (adminState.calMonth > 11) {
            adminState.calMonth = 0;
            adminState.calYear += 1;
        }
        renderCalendarView();
    });

    document.getElementById('calTodayBtn')?.addEventListener('click', () => {
        const now = new Date();
        adminState.calYear = now.getFullYear();
        adminState.calMonth = now.getMonth();
        adminState.selectedDate = todayIso();
        renderCalendarView();
    });

    document.getElementById('calQuickCreateBtn')?.addEventListener('click', () => {
        const dateEl = document.getElementById('admCreateDate');
        if (dateEl) dateEl.value = adminState.selectedDate;
        switchAdminTab('create');
        updateCreateBookingPreview();
    });

    // Formulario Nueva Reserva (Admin / Pia)
    ['admCreateExcursion', 'admCreateDate', 'admCreateTime', 'admCreateAdults', 'admCreateChildren'].forEach((id) => {
        document.getElementById(id)?.addEventListener('change', () => {
            if (id === 'admCreateExcursion') syncCreateTimes();
            updateCreateBookingPreview();
        });
        document.getElementById(id)?.addEventListener('input', updateCreateBookingPreview);
    });
    document.getElementById('adminCreateBookingForm')?.addEventListener('submit', handleAdminCreateBooking);

    // Formulario Crear Usuario Admin
    document.getElementById('adminCreateUserForm')?.addEventListener('submit', handleCreateAdminUser);
}

function switchAdminTab(tab) {
    const user = adminUserService.getSessionUser();
    const perms = user?.permissions || {};
    if (tab === 'users' && !perms.manageUsers) return;
    if (tab === 'settings' && !perms.manageSettings) return;
    if (tab === 'create' && !perms.createReservation) return;

    adminState.activeTab = tab;

    const panels = {
        calendar: 'adminPanelCalendar',
        reservations: 'adminPanelReservations',
        create: 'adminPanelCreate',
        users: 'adminPanelUsers',
        settings: 'adminPanelSettings'
    };

    const buttons = {
        calendar: 'adminTabCalendarBtn',
        reservations: 'adminTabReservationsBtn',
        create: 'adminTabCreateBtn',
        users: 'adminTabUsersBtn',
        settings: 'adminTabSettingsBtn'
    };

    Object.entries(panels).forEach(([key, id]) => {
        document.getElementById(id)?.classList.toggle('hidden', key !== tab);
    });

    const activeCls = 'bg-amber-500 text-stone-950 font-black shadow';
    const inactiveCls = 'bg-stone-950 text-stone-300 hover:text-white border border-stone-800 font-semibold';

    Object.entries(buttons).forEach(([key, id]) => {
        const btn = document.getElementById(id);
        if (!btn) return;
        const wasHidden = btn.classList.contains('hidden');
        btn.className = `px-3.5 py-2 rounded-xl text-xs transition-all flex items-center gap-1.5 ${key === tab ? activeCls : inactiveCls}`;
        if (wasHidden) btn.classList.add('hidden');
    });

    renderActiveAdminView();
}

function renderActiveAdminView() {
    renderMetricsBar();
    if (adminState.activeTab === 'calendar') {
        renderCalendarView();
    } else if (adminState.activeTab === 'reservations') {
        updateStatusFilterPills();
        renderReservationsTable();
    } else if (adminState.activeTab === 'create') {
        updateCreateBookingPreview();
    } else if (adminState.activeTab === 'users') {
        renderUsersList();
    }
}

function renderMetricsBar() {
    const all = bookingService.list();
    const metrics = bookingService.getMetrics(all);
    setText('admTotalCount', String(metrics.total));
    setText('admApprovedCount', String(metrics.approved));
    setText('admPendingCount', String(metrics.pending));
    setText('admCancelledCount', String(metrics.cancelled));
    setText('admTotalRevenue', formatARS(metrics.revenueApproved));
}

// ------------------ PESTAÑA CALENDARIO ------------------ //
function renderCalendarView() {
    const grid = document.getElementById('adminCalendarGrid');
    const monthLabel = document.getElementById('calMonthLabel');
    if (!grid || !monthLabel) return;

    const year = adminState.calYear;
    const month = adminState.calMonth;
    const labelStr = new Intl.DateTimeFormat('es-AR', { month: 'long', year: 'numeric' }).format(new Date(year, month, 1));
    monthLabel.textContent = labelStr.charAt(0).toUpperCase() + labelStr.slice(1);

    const all = bookingService.list().filter((r) => r.paymentStatus !== 'cancelled');
    const byDate = new Map();
    all.forEach((r) => {
        if (!r.tourDate) return;
        if (!byDate.has(r.tourDate)) byDate.set(r.tourDate, { count: 0, pax: 0 });
        const entry = byDate.get(r.tourDate);
        entry.count += 1;
        entry.pax += Number(r.totalPax) || 0;
    });

    const firstDay = new Date(year, month, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // Lunes = 0
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = todayIso();

    const cells = [];
    for (let i = 0; i < startOffset; i++) {
        cells.push('<div class="h-16 sm:h-20 rounded-xl bg-stone-950/30 border border-stone-800/40"></div>');
    }

    for (let day = 1; day <= daysInMonth; day++) {
        const iso = `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
        const stats = byDate.get(iso);
        const isSelected = iso === adminState.selectedDate;
        const isToday = iso === today;

        cells.push(`
            <button type="button" data-cal-date="${iso}"
                class="h-16 sm:h-20 p-1.5 sm:p-2 rounded-xl border text-left flex flex-col justify-between transition-all ${
                    isSelected
                        ? 'bg-amber-500/20 border-amber-400 ring-1 ring-amber-400'
                        : stats
                        ? 'bg-stone-900 border-emerald-700/50 hover:border-amber-500/60'
                        : 'bg-stone-950/80 border-stone-800/80 hover:border-stone-600'
                }">
                <div class="flex items-center justify-between w-full">
                    <span class="text-xs font-bold ${isToday ? 'text-amber-400 underline' : 'text-stone-200'}">${day}</span>
                    ${stats ? `<span class="w-2 h-2 rounded-full bg-emerald-400"></span>` : ''}
                </div>
                ${
                    stats
                        ? `<div class="text-[10px] font-bold text-emerald-300 leading-tight truncate">${stats.count} res · ${stats.pax}p</div>`
                        : `<div class="text-[10px] text-stone-600">Libre</div>`
                }
            </button>
        `);
    }

    grid.innerHTML = cells.join('');
    grid.querySelectorAll('[data-cal-date]').forEach((btn) => {
        btn.addEventListener('click', () => {
            adminState.selectedDate = btn.getAttribute('data-cal-date');
            renderCalendarView();
        });
    });

    renderSelectedDayPanel();
}

function renderSelectedDayPanel() {
    const titleEl = document.getElementById('calSelectedDateTitle');
    const dayResEl = document.getElementById('calDayReservationsList');
    const dayAvailEl = document.getElementById('calDayAvailabilityList');
    const iso = adminState.selectedDate;

    if (titleEl) titleEl.textContent = formatDateES(iso);

    const dayReservations = bookingService
        .list()
        .filter((r) => r.tourDate === iso)
        .sort((a, b) => String(a.tourTime).localeCompare(String(b.tourTime)));

    if (dayResEl) {
        const currentUser = adminUserService.getSessionUser();
        const isOwner = currentUser?.role === 'owner' || String(currentUser?.username || '').toLowerCase() === 'admin';

        if (dayReservations.length === 0) {
            dayResEl.innerHTML = '<p class="text-xs text-stone-400 py-3">No hay reservas cargadas para esta fecha.</p>';
        } else {
            dayResEl.innerHTML = dayReservations
                .map((r) => {
                    const meta = getStatusMeta(r.paymentStatus);
                    return `
                        <div class="p-3 rounded-xl bg-stone-900 border border-stone-800 text-xs space-y-1">
                            <div class="flex items-center justify-between gap-2">
                                <span class="font-mono font-bold text-amber-400">${escapeHTML(r.code)} · ${escapeHTML(r.tourTime)} hs</span>
                                <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${meta.badgeClass}">${meta.label}</span>
                            </div>
                            <div class="font-bold text-white">${escapeHTML(r.tourName)}</div>
                            <div class="text-stone-300">${escapeHTML(r.clientName)} (${r.totalPax} pax) · ${escapeHTML(r.pickupZone)}</div>
                            <div class="flex items-center justify-between gap-2 pt-1">
                                <span class="text-[10px] text-stone-400">Origen: ${escapeHTML(r.createdBy || 'Web')}</span>
                                ${
                                    isOwner
                                        ? `<button type="button" data-cal-delete="${escapeHTML(r.code)}" data-cal-client="${escapeHTML(r.clientName)}" class="px-2 py-1 rounded-lg bg-rose-950/90 hover:bg-rose-800 text-rose-300 border border-rose-700/60 text-[10px] font-bold inline-flex items-center gap-1 transition-colors" title="Eliminar reserva permanentemente">
                                               <i class="fa-solid fa-trash-can" aria-hidden="true"></i><span>Eliminar</span>
                                           </button>`
                                        : ''
                                }
                            </div>
                        </div>
                    `;
                })
                .join('');

            dayResEl.querySelectorAll('[data-cal-delete]').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    if (!isOwner) return;
                    const code = btn.getAttribute('data-cal-delete');
                    const client = btn.getAttribute('data-cal-client') || 'cliente';
                    const confirmed = window.confirm(
                        `¿Eliminar definitivamente la reserva ${code} (${client})?\n\nEsta acción la borra de la base de datos y no se puede deshacer.`
                    );
                    if (!confirmed) return;

                    btn.disabled = true;
                    btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
                    const res = await bookingService.deleteReservation(code, currentUser.username);
                    if (res.ok) {
                        showToast(`Reserva ${code} eliminada permanentemente.`, 'success');
                        renderCalendarView();
                    } else {
                        showToast(res.error || 'No se pudo eliminar la reserva.', 'error', 5000);
                        renderSelectedDayPanel();
                    }
                });
            });
        }
    }

    if (dayAvailEl) {
        dayAvailEl.innerHTML = EXCURSIONS.map((exc) => {
            const slotsHtml = exc.times
                .map((t) => {
                    const av = bookingService.getSlotAvailability(exc.id, iso, t);
                    const color = av.remaining === 0 ? 'text-rose-400' : av.remaining <= 2 ? 'text-amber-300' : 'text-emerald-400';
                    return `<span class="font-semibold ${color}">${t} hs: ${av.remaining}/${av.capacity}</span>`;
                })
                .join(' · ');
            return `
                <div class="flex items-center justify-between gap-2 py-1.5 border-b border-stone-800/60 text-[11px]">
                    <span class="text-stone-200 truncate">${escapeHTML(exc.shortName)}</span>
                    <span class="shrink-0">${slotsHtml}</span>
                </div>
            `;
        }).join('');
    }
}

// ------------------ PESTAÑA NUEVA RESERVA (ADMIN / PIA) ------------------ //
function populateCreateBookingFormOptions() {
    const excSel = document.getElementById('admCreateExcursion');
    const zoneSel = document.getElementById('admCreateZone');
    const dateEl = document.getElementById('admCreateDate');

    if (excSel) {
        excSel.innerHTML = EXCURSIONS.map(
            (e) => `<option value="${e.id}">${escapeHTML(e.name)} (${formatARS(e.priceAdult)})</option>`
        ).join('');
    }
    if (zoneSel) {
        zoneSel.innerHTML = SITE_CONFIG.pickupZones.map(
            (z) => `<option value="${escapeHTML(z.value)}">${escapeHTML(z.label)}</option>`
        ).join('');
    }
    if (dateEl && !dateEl.value) {
        dateEl.value = todayIso();
    }
    syncCreateTimes();
}

function syncCreateTimes() {
    const excId = Number(document.getElementById('admCreateExcursion')?.value || 1);
    const exc = getExcursionById(excId) || EXCURSIONS[0];
    const timeSel = document.getElementById('admCreateTime');
    if (timeSel) {
        timeSel.innerHTML = exc.times.map((t) => `<option value="${t}">${t} hs</option>`).join('');
    }
}

function updateCreateBookingPreview() {
    const excId = Number(document.getElementById('admCreateExcursion')?.value || 1);
    const dateVal = document.getElementById('admCreateDate')?.value || todayIso();
    const timeVal = document.getElementById('admCreateTime')?.value || '09:00';
    const adults = Math.max(1, Number(document.getElementById('admCreateAdults')?.value) || 1);
    const children = Math.max(0, Number(document.getElementById('admCreateChildren')?.value) || 0);

    const avail = bookingService.getSlotAvailability(excId, dateVal, timeVal);
    const quote = bookingService.calculateQuote({ excursionId: excId, adults, children });

    const availEl = document.getElementById('admCreateAvailBadge');
    const totalEl = document.getElementById('admCreateTotalPreview');
    if (availEl) {
        const enough = adults + children <= avail.remaining;
        availEl.className = enough
            ? 'text-xs font-semibold text-emerald-300'
            : 'text-xs font-semibold text-rose-400';
        availEl.textContent = enough
            ? `Cupos libres: ${avail.remaining} de ${avail.capacity} plazas`
            : `Sin cupo suficiente (quedan ${avail.remaining} de ${avail.capacity} plazas)`;
    }
    if (totalEl) {
        totalEl.textContent = formatARSFull(quote.totalPrice);
    }
}

function handleAdminCreateBooking(e) {
    e.preventDefault();
    const user = adminUserService.getSessionUser();
    if (!user?.permissions?.createReservation) {
        showToast('Tu usuario no tiene permiso para crear reservas.', 'error');
        return;
    }

    const excId = Number(document.getElementById('admCreateExcursion')?.value || 1);
    const tourDate = document.getElementById('admCreateDate')?.value || '';
    const tourTime = document.getElementById('admCreateTime')?.value || '';
    const adults = Math.max(1, Number(document.getElementById('admCreateAdults')?.value) || 1);
    const children = Math.max(0, Number(document.getElementById('admCreateChildren')?.value) || 0);
    const clientName = document.getElementById('admCreateName')?.value.trim() || '';
    const clientPhone = document.getElementById('admCreatePhone')?.value.trim() || '';
    const clientEmail = document.getElementById('admCreateEmail')?.value.trim() || '';
    const clientDni = document.getElementById('admCreateDni')?.value.trim() || '';
    const pickupZone = document.getElementById('admCreateZone')?.value || 'Villa de Merlo (Centro / Av. del Sol)';
    const hotel = document.getElementById('admCreateHotel')?.value.trim() || 'A coordinar en Merlo';
    const paymentMethod = document.getElementById('admCreatePayMethod')?.value || 'transferencia';
    const paymentStatus = user.permissions.manageStatus
        ? document.getElementById('admCreateStatus')?.value || 'pending'
        : 'pending';
    const notes = document.getElementById('admCreateNotes')?.value.trim() || '';

    if (!tourDate || !clientName || !clientPhone) {
        showToast('Completá al menos fecha, nombre del cliente y WhatsApp.', 'warning');
        return;
    }

    try {
        const created = bookingService.createBooking({
            excursionId: excId,
            tourDate,
            tourTime,
            adults,
            children,
            selectedExtraIds: [],
            clientName,
            clientPhone,
            clientEmail,
            clientDni,
            pickupZone,
            hotel,
            notes,
            paymentMethod,
            paymentStatus,
            createdBy: user.displayName
        });

        // Si se cargó email y DNI, también registramos la cuenta cliente en local sin pisar sesión si ya existe
        if (clientEmail && clientDni) {
            customerService.registerFromBooking(created);
        }

        e.target.reset();
        document.getElementById('admCreateDate').value = tourDate;
        syncCreateTimes();
        adminState.selectedDate = tourDate;
        showToast(`Reserva ${created.code} creada por ${user.displayName}.`, 'success');
        switchAdminTab('calendar');
    } catch (err) {
        showToast(err.message || 'No se pudo crear la reserva.', 'error');
    }
}

// ------------------ PESTAÑA RESERVAS ------------------ //
function updateStatusFilterPills() {
    document.querySelectorAll('[data-admin-status-filter]').forEach((btn) => {
        const val = btn.getAttribute('data-admin-status-filter');
        const active = val === adminState.statusFilter;
        btn.className = `px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
            active
                ? 'bg-amber-500 text-stone-950'
                : 'bg-stone-900 text-stone-300 hover:text-white border border-stone-800'
        }`;
    });
}

function renderReservationsTable() {
    const tbody = document.getElementById('admReservationsTable');
    const counter = document.getElementById('admFilteredCount');
    if (!tbody) return;

    const currentUser = adminUserService.getSessionUser();
    const canManageStatus = Boolean(currentUser?.permissions?.manageStatus);
    const isOwner = currentUser?.role === 'owner' || String(currentUser?.username || '').toLowerCase() === 'admin';

    const filtered = bookingService.filter({
        query: adminState.searchQuery,
        status: adminState.statusFilter
    });

    if (counter) counter.textContent = `${filtered.length} reserva${filtered.length === 1 ? '' : 's'}`;

    if (filtered.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="p-8 text-center text-stone-400">No se encontraron reservas para el criterio seleccionado.</td></tr>';
        return;
    }

    tbody.innerHTML = filtered
        .map((r) => {
            const meta = getStatusMeta(r.paymentStatus);
            const waHref = buildWhatsAppUrl(
                r.clientPhone,
                `¡Hola ${r.clientName}! Te escribimos desde Merlo Aventura por tu reserva #${r.code} (${r.tourName}, ${formatDateES(r.tourDate)}).`
            );
            const originBadge =
                r.createdBy && r.createdBy !== 'Web'
                    ? `<div class="text-[10px] text-violet-300 mt-0.5"><i class="fa-solid fa-robot mr-1"></i>${escapeHTML(r.createdBy)}</div>`
                    : '';

            const manageButtons = canManageStatus
                ? `
                    ${
                        r.paymentStatus !== 'approved'
                            ? `<button type="button" data-res-approve-mail="${escapeHTML(r.code)}" class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold transition-colors flex items-center gap-1"><i class="fa-solid fa-envelope-circle-check"></i><span>Aprobar + Mail</span></button>
                               <button type="button" data-res-action="approved" data-res-code="${escapeHTML(r.code)}" class="px-2 py-1 rounded-lg bg-emerald-950/90 hover:bg-emerald-900 text-emerald-300 border border-emerald-800/60 text-[11px] font-bold">Aprobar</button>`
                            : `<button type="button" data-res-send-mail="${escapeHTML(r.code)}" class="px-2.5 py-1 rounded-lg bg-sky-950/90 hover:bg-sky-900 text-sky-300 border border-sky-700/60 text-[11px] font-bold flex items-center gap-1"><i class="fa-solid fa-paper-plane"></i><span>${r.confirmationEmailSent ? 'Reenviar' : 'Enviar Mail'}</span></button>`
                    }
                    ${
                        r.paymentStatus !== 'pending'
                            ? `<button type="button" data-res-action="pending" data-res-code="${escapeHTML(r.code)}" class="px-2 py-1 rounded-lg bg-amber-950/90 hover:bg-amber-900 text-amber-300 border border-amber-800/60 text-[11px] font-bold">Pendiente</button>`
                            : ''
                    }
                    ${
                        r.paymentStatus !== 'cancelled'
                            ? `<button type="button" data-res-action="cancelled" data-res-code="${escapeHTML(r.code)}" class="px-2 py-1 rounded-lg bg-rose-950/90 hover:bg-rose-900 text-rose-300 border border-rose-800/60 text-[11px] font-bold">Cancelar</button>`
                            : ''
                    }
                  `
                : '';

            return `
                <tr class="hover:bg-stone-900/70 transition-colors">
                    <td class="p-3 align-top whitespace-nowrap">
                        <span class="font-mono font-bold text-amber-400">${escapeHTML(r.code)}</span>
                        <div class="text-[10px] text-stone-400 mt-0.5">${escapeHTML(r.dateCreated)}</div>
                        ${originBadge}
                    </td>
                    <td class="p-3 align-top">
                        <div class="font-bold text-white leading-snug">${escapeHTML(r.tourName)}</div>
                        <div class="text-[11px] text-stone-400 mt-0.5">${escapeHTML(formatDateES(r.tourDate))} · ${escapeHTML(r.tourTime)} hs</div>
                    </td>
                    <td class="p-3 align-top whitespace-nowrap">
                        <span class="font-bold text-white">${r.totalPax} pax</span>
                        <div class="text-[10px] text-stone-400">${r.adults}A / ${r.children}M</div>
                    </td>
                    <td class="p-3 align-top">
                        <div class="font-semibold text-white">${escapeHTML(r.clientName)}</div>
                        <a href="${waHref}" target="_blank" rel="noopener" class="text-[11px] text-emerald-400 hover:underline inline-flex items-center gap-1 mt-0.5">
                            <i class="fa-brands fa-whatsapp" aria-hidden="true"></i>${escapeHTML(r.clientPhone)}
                        </a>
                        <div class="text-[10px] text-stone-400 mt-0.5">${escapeHTML(r.pickupZone)} · ${escapeHTML(r.hotel)}</div>
                    </td>
                    <td class="p-3 align-top whitespace-nowrap">
                        <div class="font-bold text-white">${formatARS(r.totalPrice)}</div>
                        <div class="text-[10px] uppercase text-stone-400">${r.paymentMethod === 'mercadopago' ? 'Mercado Pago' : 'Transferencia'}</div>
                    </td>
                    <td class="p-3 align-top whitespace-nowrap">
                        <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold ${meta.badgeClass}">
                            <i class="${meta.icon}" aria-hidden="true"></i>${meta.label}
                        </span>
                        ${
                            r.confirmationEmailSent
                                ? '<div class="text-[10px] text-sky-300 mt-1 flex items-center gap-1"><i class="fa-solid fa-envelope-circle-check"></i>Mail enviado</div>'
                                : ''
                        }
                    </td>
                    <td class="p-3 align-top">
                        <div class="flex flex-wrap items-center justify-end gap-1.5">
                            ${manageButtons}
                            <button type="button" data-res-voucher="${escapeHTML(r.code)}" class="px-2 py-1 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 text-[11px]" title="Ver Voucher">
                                <i class="fa-solid fa-ticket" aria-hidden="true"></i>
                            </button>
                            ${
                                isOwner
                                    ? `<button type="button" data-res-delete="${escapeHTML(r.code)}" data-res-client="${escapeHTML(r.clientName)}" class="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-600 text-white border border-rose-500/70 text-[11px] font-bold inline-flex items-center gap-1 transition-colors" title="Eliminar reserva permanentemente (solo Administrador Principal)">
                                           <i class="fa-solid fa-trash-can" aria-hidden="true"></i><span>Eliminar</span>
                                       </button>`
                                    : ''
                            }
                        </div>
                    </td>
                </tr>
            `;
        })
        .join('');

    tbody.querySelectorAll('[data-res-approve-mail]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const code = btn.getAttribute('data-res-approve-mail');
            btn.disabled = true;
            btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
            const { emailResult } = await bookingService.updateStatusAndEmail(code, 'approved', { sendEmail: true });
            if (emailResult?.sent) {
                showToast(`Reserva ${code} aprobada y mail de confirmación enviado.`, 'success');
            } else if (emailResult && !emailResult.configured) {
                showToast(`Reserva ${code} aprobada. Agregá RESEND_API_KEY en Vercel para enviar mails.`, 'warning', 5000);
            } else {
                showToast(`Reserva ${code} aprobada. Error mail: ${emailResult?.error || 'revisá Resend'}`, 'warning', 5000);
            }
        });
    });

    tbody.querySelectorAll('[data-res-send-mail]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const code = btn.getAttribute('data-res-send-mail');
            btn.disabled = true;
            const emailResult = await bookingService.sendConfirmationEmail(code, { force: true });
            if (emailResult?.sent) {
                showToast(`Mail enviado para ${code}.`, 'success');
            } else {
                showToast(emailResult?.error || 'Falta configurar RESEND_API_KEY en Vercel.', 'warning', 5000);
                renderReservationsTable();
            }
        });
    });

    tbody.querySelectorAll('[data-res-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const code = btn.getAttribute('data-res-code');
            const nextStatus = btn.getAttribute('data-res-action');
            if (bookingService.updateStatus(code, nextStatus)) {
                showToast(`Reserva ${code} actualizada a "${getStatusMeta(nextStatus).label}".`, 'success');
            }
        });
    });

    tbody.querySelectorAll('[data-res-voucher]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const res = bookingService.getByCode(btn.getAttribute('data-res-voucher'));
            if (res) {
                closeAdminDashboard();
                onOpenVoucherCallback(res);
            }
        });
    });

    tbody.querySelectorAll('[data-res-delete]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            if (!isOwner) return;
            const code = btn.getAttribute('data-res-delete');
            const client = btn.getAttribute('data-res-client') || 'cliente';
            const confirmed = window.confirm(
                `¿Eliminar definitivamente la reserva ${code} (${client})?\n\nEsta acción la borra de la base de datos y no se puede deshacer.`
            );
            if (!confirmed) return;

            btn.disabled = true;
            btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
            const res = await bookingService.deleteReservation(code, currentUser.username);
            if (res.ok) {
                showToast(`Reserva ${code} eliminada permanentemente.`, 'success');
            } else {
                showToast(res.error || 'No se pudo eliminar la reserva.', 'error', 5000);
                renderReservationsTable();
            }
        });
    });
}

// ------------------ PESTAÑA USUARIOS ADMIN (INCLUYE PIA IA) ------------------ //
function renderUsersList() {
    const container = document.getElementById('adminUsersList');
    if (!container) return;

    const users = adminUserService.list();
    const apiOrigin = window.location.origin;

    container.innerHTML = users
        .map((u) => {
            const roleMeta = ROLE_PRESETS[u.role] || ROLE_PRESETS.operator;
            const isMain = u.username === 'admin';
            const permSummary = [
                u.permissions?.viewCalendar ? 'Calendario' : null,
                u.permissions?.createReservation ? 'Crear reservas' : null,
                u.permissions?.manageStatus ? 'Aprobar/Cancelar' : null,
                u.permissions?.manageUsers ? 'Usuarios' : null
            ]
                .filter(Boolean)
                .join(' · ');

            return `
                <div class="p-4 rounded-2xl bg-sierra-950 border ${u.isAI ? 'border-violet-700/50' : 'border-stone-800'} space-y-3">
                    <div class="flex flex-wrap items-start justify-between gap-3">
                        <div class="flex items-center gap-3">
                            <span class="w-10 h-10 rounded-xl ${u.isAI ? 'bg-violet-500/20 text-violet-300 border-violet-500/30' : 'bg-amber-500/15 text-amber-400 border-amber-500/30'} border flex items-center justify-center text-base">
                                <i class="${u.isAI ? 'fa-solid fa-robot' : 'fa-solid fa-user-shield'}" aria-hidden="true"></i>
                            </span>
                            <div>
                                <div class="flex items-center gap-2">
                                    <strong class="text-white text-sm">${escapeHTML(u.displayName)}</strong>
                                    <span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${roleMeta.badgeClass}">${roleMeta.label}</span>
                                    ${!u.active ? '<span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-950 text-rose-300 border border-rose-800">Desactivado</span>' : ''}
                                </div>
                                <div class="text-xs text-stone-400 mt-0.5">
                                    Usuario: <code class="text-amber-300 font-mono">${escapeHTML(u.username)}</code> · Permisos: ${escapeHTML(permSummary)}
                                </div>
                            </div>
                        </div>

                        <div class="flex flex-wrap items-center gap-1.5">
                            ${
                                !isMain
                                    ? `<button type="button" data-usr-toggle="${escapeHTML(u.id)}" class="px-2.5 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 text-[11px] font-bold">${u.active ? 'Desactivar' : 'Activar'}</button>
                                       <button type="button" data-usr-delete="${escapeHTML(u.id)}" class="px-2.5 py-1.5 rounded-lg bg-rose-950 hover:bg-rose-900 text-rose-300 border border-rose-800/60 text-[11px] font-bold">Eliminar</button>`
                                    : '<span class="text-[11px] text-stone-500 font-semibold">Cuenta principal</span>'
                            }
                        </div>
                    </div>

                    ${
                        u.apiKey
                            ? `
                            <div class="p-3 rounded-xl bg-stone-950 border border-violet-900/60 space-y-2 text-xs">
                                <div class="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                        <span class="text-[10px] uppercase font-bold text-violet-300 block">API Key para integración IA (${escapeHTML(u.displayName)})</span>
                                        <code class="font-mono text-white text-xs break-all">${escapeHTML(u.apiKey)}</code>
                                    </div>
                                    <div class="flex items-center gap-1.5">
                                        <button type="button" data-usr-copy-key="${escapeHTML(u.apiKey)}" class="px-2.5 py-1.5 rounded-lg bg-violet-600/30 hover:bg-violet-600/50 text-violet-200 text-[11px] font-bold">
                                            <i class="fa-regular fa-copy mr-1"></i>Copiar Key
                                        </button>
                                        <button type="button" data-usr-regen-key="${escapeHTML(u.id)}" class="px-2.5 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-300 text-[11px] font-bold">
                                            Regenerar
                                        </button>
                                    </div>
                                </div>
                                <div class="text-[11px] text-stone-400 leading-relaxed pt-1 border-t border-stone-800/80">
                                    <div><strong>Consultar calendario/cupos:</strong> <code class="text-emerald-300">GET ${escapeHTML(apiOrigin)}/api/pia?action=calendar&amp;date=YYYY-MM-DD</code></div>
                                    <div><strong>Consultar clima (Merlo + Filo):</strong> <code class="text-sky-300">GET ${escapeHTML(apiOrigin)}/api/pia?action=weather&amp;date=YYYY-MM-DD</code></div>
                                    <div><strong>Crear reserva:</strong> <code class="text-amber-300">POST ${escapeHTML(apiOrigin)}/api/pia</code> (Header <code class="text-stone-200">Authorization: Bearer &lt;API_KEY&gt;</code>)</div>
                                </div>
                            </div>
                        `
                            : ''
                    }
                </div>
            `;
        })
        .join('');

    container.querySelectorAll('[data-usr-copy-key]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const ok = await copyToClipboard(btn.getAttribute('data-usr-copy-key'));
            showToast(ok ? 'API Key copiada al portapapeles.' : 'No se pudo copiar.', ok ? 'success' : 'error');
        });
    });

    container.querySelectorAll('[data-usr-regen-key]').forEach((btn) => {
        btn.addEventListener('click', () => {
            adminUserService.regenerateApiKey(btn.getAttribute('data-usr-regen-key'));
            renderUsersList();
            showToast('Nueva API Key generada.', 'success');
        });
    });

    container.querySelectorAll('[data-usr-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
            try {
                adminUserService.toggleActive(btn.getAttribute('data-usr-toggle'));
                renderUsersList();
                showToast('Estado del usuario actualizado.', 'success');
            } catch (err) {
                showToast(err.message, 'error');
            }
        });
    });

    container.querySelectorAll('[data-usr-delete]').forEach((btn) => {
        btn.addEventListener('click', () => {
            try {
                adminUserService.deleteUser(btn.getAttribute('data-usr-delete'));
                renderUsersList();
                showToast('Usuario eliminado.', 'info');
            } catch (err) {
                showToast(err.message, 'error');
            }
        });
    });
}

function handleCreateAdminUser(e) {
    e.preventDefault();
    try {
        const created = adminUserService.createUser({
            username: document.getElementById('newAdmUsername')?.value || '',
            displayName: document.getElementById('newAdmDisplayName')?.value || '',
            role: document.getElementById('newAdmRole')?.value || 'operator',
            password: document.getElementById('newAdmPassword')?.value || ''
        });
        e.target.reset();
        renderUsersList();
        showToast(`Usuario "${created.username}" creado correctamente.`, 'success');
    } catch (err) {
        showToast(err.message || 'No se pudo crear el usuario.', 'warning');
    }
}

// ------------------ CSV & AJUSTES ------------------ //
function exportFilteredCSV() {
    const filtered = bookingService.filter({
        query: adminState.searchQuery,
        status: adminState.statusFilter
    });

    if (filtered.length === 0) {
        showToast('No hay reservas en la vista actual para exportar.', 'warning');
        return;
    }

    const csv = bookingService.buildCSV(filtered);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `reservas_merlo_aventura_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`Exportadas ${filtered.length} reservas en CSV/Excel.`, 'success');
}

function populateSettingsForm(settings) {
    setVal('cfgWhatsapp', settings.whatsappRaw);
    setVal('cfgWhatsappDisplay', settings.whatsappDisplay);
    setVal('cfgEmail', settings.email);
    setVal('cfgAddress', settings.address);
    setVal('cfgAlias', settings.bankAlias);
    setVal('cfgCBU', settings.bankCbu);
    setVal('cfgBankHolder', settings.bankHolder);
    setVal('cfgBankCuit', settings.bankCuit);
    setVal('cfgBankName', settings.bankName);
    setVal('cfgMpMode', settings.mpMode);
    setVal('cfgMpUrl', settings.mpCheckoutUrl);
    setVal('cfgNewAdminPin', '');
}

function handleSaveSettings(e) {
    e.preventDefault();

    const newPin = document.getElementById('cfgNewAdminPin')?.value.trim() || '';
    if (newPin && newPin.length < 4) {
        showToast('El nuevo PIN debe tener al menos 4 caracteres.', 'warning');
        return;
    }

    const mpMode = document.getElementById('cfgMpMode')?.value || 'demo';
    const mpUrl = document.getElementById('cfgMpUrl')?.value.trim() || '';
    if (mpMode === 'link' && !mpUrl.startsWith('http')) {
        showToast('Ingresá una URL válida (https://...) para el link de Mercado Pago.', 'warning');
        return;
    }

    const updated = settingsService.updateSettings({
        whatsappRaw: document.getElementById('cfgWhatsapp')?.value || '',
        whatsappDisplay: document.getElementById('cfgWhatsappDisplay')?.value || '',
        email: document.getElementById('cfgEmail')?.value || '',
        address: document.getElementById('cfgAddress')?.value || '',
        bankAlias: document.getElementById('cfgAlias')?.value || '',
        bankCbu: document.getElementById('cfgCBU')?.value || '',
        bankHolder: document.getElementById('cfgBankHolder')?.value || '',
        bankCuit: document.getElementById('cfgBankCuit')?.value || '',
        bankName: document.getElementById('cfgBankName')?.value || '',
        mpMode,
        mpCheckoutUrl: mpUrl,
        ...(newPin ? { adminPin: newPin } : {})
    });

    if (newPin) {
        const owner = adminUserService.list().find((u) => u.username === 'admin');
        if (owner) adminUserService.updatePassword(owner.id, newPin);
    }

    populateSettingsForm(updated);
    showToast('Ajustes guardados y aplicados en todo el sitio.', 'success');
}

function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
}

function setVal(id, val) {
    const el = document.getElementById(id);
    if (el) el.value = val ?? '';
}
