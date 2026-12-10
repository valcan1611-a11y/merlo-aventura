/**
 * Servicio de Cuentas de Clientes (registro automático al reservar).
 * Autenticación: Email como usuario + DNI como contraseña (sin puntos/espacios).
 * Modo híbrido: sincroniza con /api/customers (Upstash Redis en Vercel) con fallback localStorage.
 */

import { storageService } from './storageService.js';
import { bookingService } from './bookingService.js';

const CUSTOMERS_LOCAL_KEY = 'ma_customers_v1';
const SESSION_CUSTOMER_KEY = 'ma_current_customer_v1';
const listeners = new Set();

export function normalizeEmail(email) {
    return String(email || '').trim().toLowerCase();
}

export function normalizeDni(dni) {
    return String(dni || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

function getLocalCustomersMap() {
    const map = storageService.getJSON(CUSTOMERS_LOCAL_KEY, {});
    return map && typeof map === 'object' ? map : {};
}

function saveLocalCustomersMap(map) {
    storageService.setJSON(CUSTOMERS_LOCAL_KEY, map);
}

function notify() {
    const current = customerService.getCurrentCustomer();
    listeners.forEach((cb) => {
        try {
            cb(current);
        } catch (err) {
            console.error('[customerService] Listener error:', err);
        }
    });
}

export const customerService = {
    getCurrentCustomer() {
        return storageService.getJSON(SESSION_CUSTOMER_KEY, null);
    },

    /**
     * Registra automáticamente al cliente a partir de su reserva
     * y lo deja con sesión iniciada para acceder directo a "Mis Reservas".
     */
    registerFromBooking(reservation) {
        const email = normalizeEmail(reservation.clientEmail);
        const dniNorm = normalizeDni(reservation.clientDni);
        if (!email || !dniNorm) return null;

        const profile = {
            email,
            dniNorm,
            dniDisplay: String(reservation.clientDni || '').trim(),
            name: String(reservation.clientName || '').trim(),
            phone: String(reservation.clientPhone || '').trim(),
            pickupZone: String(reservation.pickupZone || '').trim(),
            hotel: String(reservation.hotel || '').trim(),
            updatedAt: new Date().toISOString()
        };

        const map = getLocalCustomersMap();
        map[email] = {
            ...(map[email] || {}),
            ...profile,
            createdAt: map[email]?.createdAt || new Date().toISOString()
        };
        saveLocalCustomersMap(map);

        storageService.setJSON(SESSION_CUSTOMER_KEY, {
            email: profile.email,
            dniNorm: profile.dniNorm,
            dniDisplay: profile.dniDisplay,
            name: profile.name,
            phone: profile.phone,
            pickupZone: profile.pickupZone,
            hotel: profile.hotel
        });

        notify();
        return this.getCurrentCustomer();
    },

    /**
     * Inicia sesión con Email (usuario) y DNI (contraseña).
     * Primero valida contra la nube (/api/customers) si está disponible;
     * si no hay backend activo, valida contra los registros locales.
     */
    async login(emailInput, dniInput) {
        const email = normalizeEmail(emailInput);
        const dniNorm = normalizeDni(dniInput);

        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return { ok: false, error: 'Ingresá un email válido.' };
        }
        if (dniNorm.length < 5) {
            return { ok: false, error: 'Ingresá tu DNI o Pasaporte (mínimo 5 caracteres).' };
        }

        // 1. Intentar autenticación en nube (Upstash Redis vía Vercel)
        try {
            const resp = await fetch('/api/customers', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ email, dni: dniNorm })
            });

            if (resp.ok || resp.status === 401) {
                const data = await resp.json();
                if (data.cloud) {
                    if (!data.ok) {
                        return { ok: false, error: data.error || 'Email o DNI incorrectos.' };
                    }
                    const sessionProfile = {
                        email: data.customer.email,
                        dniNorm,
                        dniDisplay: data.customer.dniDisplay || dniInput.trim(),
                        name: data.customer.name,
                        phone: data.customer.phone || '',
                        pickupZone: data.customer.pickupZone || '',
                        hotel: data.customer.hotel || ''
                    };
                    storageService.setJSON(SESSION_CUSTOMER_KEY, sessionProfile);
                    if (Array.isArray(data.reservations) && data.reservations.length > 0) {
                        bookingService.mergeCloudReservations(data.reservations);
                    }
                    notify();
                    return { ok: true, customer: sessionProfile, reservations: this.getMyReservations() };
                }
            }
        } catch {
            // Fallback local abajo
        }

        // 2. Fallback local (localStorage)
        const map = getLocalCustomersMap();
        const localCustomer = map[email];
        if (localCustomer) {
            if (localCustomer.dniNorm !== dniNorm) {
                return { ok: false, error: 'El DNI ingresado no coincide con el registrado para ese email.' };
            }
            const sessionProfile = {
                email: localCustomer.email,
                dniNorm: localCustomer.dniNorm,
                dniDisplay: localCustomer.dniDisplay,
                name: localCustomer.name,
                phone: localCustomer.phone || '',
                pickupZone: localCustomer.pickupZone || '',
                hotel: localCustomer.hotel || ''
            };
            storageService.setJSON(SESSION_CUSTOMER_KEY, sessionProfile);
            notify();
            return { ok: true, customer: sessionProfile, reservations: this.getMyReservations() };
        }

        // Respaldo: buscar en reservas locales con mismo email + DNI
        const matchingRes = bookingService
            .list()
            .find((r) => normalizeEmail(r.clientEmail) === email && normalizeDni(r.clientDni) === dniNorm);

        if (matchingRes) {
            const profile = this.registerFromBooking(matchingRes);
            return { ok: true, customer: profile, reservations: this.getMyReservations() };
        }

        return {
            ok: false,
            error: 'No encontramos una cuenta con ese email y DNI. Al realizar tu primera reserva se registra automáticamente.'
        };
    },

    logout() {
        storageService.removeItem(SESSION_CUSTOMER_KEY);
        notify();
    },

    getMyReservations() {
        const current = this.getCurrentCustomer();
        if (!current) return [];
        const email = normalizeEmail(current.email);
        return bookingService.list().filter((r) => normalizeEmail(r.clientEmail) === email);
    },

    async refreshMyReservations() {
        const current = this.getCurrentCustomer();
        if (!current) return [];
        try {
            const resp = await fetch(`/api/reservations?email=${encodeURIComponent(current.email)}`);
            if (resp.ok) {
                const data = await resp.json();
                if (data.cloud && Array.isArray(data.reservations)) {
                    bookingService.mergeCloudReservations(data.reservations);
                }
            }
        } catch {
            // mantener datos locales
        }
        return this.getMyReservations();
    },

    subscribe(cb) {
        listeners.add(cb);
        return () => listeners.delete(cb);
    }
};
