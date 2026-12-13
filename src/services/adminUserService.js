/**
 * Servicio de Usuarios Administradores con roles y permisos.
 * Incluye por defecto:
 * - admin (Administrador Principal, rol owner)
 * - pia   (Pia — Asistente IA, rol ai_assistant: calendario, ver y crear reservas + API Key)
 */

import { storageService } from './storageService.js';
import { settingsService } from './settingsService.js';

const ADMIN_USERS_KEY = 'ma_admin_users_v1';
const ADMIN_SESSION_KEY = 'ma_admin_session_user_v1';

export const ROLE_PRESETS = {
    owner: {
        label: 'Administrador Total',
        badgeClass: 'bg-amber-950/90 text-amber-300 border border-amber-700/60',
        permissions: {
            viewCalendar: true,
            viewReservations: true,
            createReservation: true,
            manageStatus: true,
            manageSettings: true,
            manageUsers: true
        }
    },
    operator: {
        label: 'Operador / Guía',
        badgeClass: 'bg-emerald-950/90 text-emerald-300 border border-emerald-700/60',
        permissions: {
            viewCalendar: true,
            viewReservations: true,
            createReservation: true,
            manageStatus: true,
            manageSettings: false,
            manageUsers: false
        }
    },
    ai_assistant: {
        label: 'Asistente IA',
        badgeClass: 'bg-violet-950/90 text-violet-300 border border-violet-700/60',
        permissions: {
            viewCalendar: true,
            viewReservations: true,
            createReservation: true,
            manageStatus: false,
            manageSettings: false,
            manageUsers: false
        }
    }
};

function generateApiKey(prefix = 'ma_ai') {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    let token = '';
    for (let i = 0; i < 24; i++) {
        token += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return `${prefix}_${token}`;
}

function getDefaultUsers() {
    const ownerPwd = settingsService.getSettings().adminPin || 'admin2026';
    return [
        {
            id: 'usr-owner',
            username: 'admin',
            displayName: 'Administrador Principal',
            role: 'owner',
            isAI: false,
            password: ownerPwd,
            apiKey: '',
            active: true,
            permissions: { ...ROLE_PRESETS.owner.permissions }
        },
        {
            id: 'usr-pia-ai',
            username: 'pia',
            displayName: 'Pia (Asistente IA)',
            role: 'ai_assistant',
            isAI: true,
            password: 'pia2026',
            apiKey: 'ma_pia_merlo_aventura_2026',
            active: true,
            permissions: { ...ROLE_PRESETS.ai_assistant.permissions }
        }
    ];
}

function loadLocalUsers() {
    const stored = storageService.getJSON(ADMIN_USERS_KEY, null);
    if (!Array.isArray(stored) || stored.length === 0) {
        const defaults = getDefaultUsers();
        storageService.setJSON(ADMIN_USERS_KEY, defaults);
        return defaults;
    }
    // Asegurar que Pia exista aunque el navegador ya tuviera datos previos
    if (!stored.some((u) => u.username === 'pia')) {
        stored.push(getDefaultUsers()[1]);
        storageService.setJSON(ADMIN_USERS_KEY, stored);
    }
    return stored;
}

function saveLocalUsers(users) {
    storageService.setJSON(ADMIN_USERS_KEY, users);
    fetch('/api/admin-users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'sync', users })
    }).catch(() => {});
}

export const adminUserService = {
    list() {
        return loadLocalUsers().map((u) => ({ ...u, permissions: { ...u.permissions } }));
    },

    async syncFromCloud() {
        try {
            const resp = await fetch('/api/admin-users');
            if (!resp.ok) return this.list();
            const data = await resp.json();
            if (data.cloud && Array.isArray(data.users) && data.users.length > 0) {
                storageService.setJSON(ADMIN_USERS_KEY, data.users);
            }
        } catch {
            // mantener locales
        }
        return this.list();
    },

    getSessionUser() {
        try {
            const raw = window.sessionStorage.getItem(ADMIN_SESSION_KEY);
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    },

    setSessionUser(user) {
        try {
            if (!user) {
                window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
                return;
            }
            const { password: _p, ...safe } = user;
            window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(safe));
        } catch {
            // ignore
        }
    },

    logout() {
        this.setSessionUser(null);
    },

    async login(usernameInput, passwordInput) {
        const username = String(usernameInput || 'admin').trim().toLowerCase();
        const password = String(passwordInput || '').trim();
        if (!username || !password) {
            return { ok: false, error: 'Ingresá tu usuario y contraseña.' };
        }

        // 1. Intentar validación contra nube (/api/admin-users)
        try {
            const resp = await fetch('/api/admin-users', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'login', username, password })
            });
            if (resp.ok || resp.status === 401) {
                const data = await resp.json();
                if (data.cloud) {
                    if (!data.ok) {
                        return { ok: false, error: data.error || 'Usuario o contraseña incorrectos.' };
                    }
                    this.setSessionUser(data.user);
                    return { ok: true, user: data.user };
                }
            }
        } catch {
            // fallback local
        }

        // 2. Fallback local (incluye retrocompatibilidad con adminPin de settingsService)
        const users = loadLocalUsers();
        const found = users.find(
            (u) =>
                u.active !== false &&
                u.username.toLowerCase() === username &&
                (u.password === password || (u.username === 'admin' && settingsService.verifyAdminPin(password)))
        );

        if (!found) {
            return { ok: false, error: 'Usuario o contraseña incorrectos (o usuario desactivado).' };
        }

        this.setSessionUser(found);
        return { ok: true, user: this.getSessionUser() };
    },

    createUser({ username, displayName, role = 'operator', password, isAI = false }) {
        const cleanUser = String(username || '')
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9._-]/g, '');
        const cleanName = String(displayName || '').trim();
        const cleanPass = String(password || '').trim();

        if (cleanUser.length < 2) throw new Error('El usuario debe tener al menos 2 caracteres (letras o números).');
        if (cleanName.length < 2) throw new Error('Ingresá un nombre visible para el usuario.');
        if (cleanPass.length < 4) throw new Error('La contraseña debe tener al menos 4 caracteres.');

        const users = loadLocalUsers();
        if (users.some((u) => u.username.toLowerCase() === cleanUser)) {
            throw new Error(`Ya existe un usuario administrador llamado "${cleanUser}".`);
        }

        const preset = ROLE_PRESETS[role] || ROLE_PRESETS.operator;
        const created = {
            id: `usr-${Date.now().toString(36)}`,
            username: cleanUser,
            displayName: cleanName,
            role: ROLE_PRESETS[role] ? role : 'operator',
            isAI: Boolean(isAI || role === 'ai_assistant'),
            password: cleanPass,
            apiKey: role === 'ai_assistant' || isAI ? generateApiKey(`ma_${cleanUser}`) : '',
            active: true,
            permissions: { ...preset.permissions }
        };

        users.push(created);
        saveLocalUsers(users);
        return created;
    },

    toggleActive(userId) {
        const users = loadLocalUsers();
        const idx = users.findIndex((u) => u.id === userId);
        if (idx === -1) return null;
        if (users[idx].username === 'admin') {
            throw new Error('No se puede desactivar el Administrador Principal.');
        }
        users[idx].active = !users[idx].active;
        saveLocalUsers(users);
        return users[idx];
    },

    updatePassword(userId, newPassword) {
        const cleanPass = String(newPassword || '').trim();
        if (cleanPass.length < 4) throw new Error('La nueva contraseña debe tener al menos 4 caracteres.');
        const users = loadLocalUsers();
        const idx = users.findIndex((u) => u.id === userId);
        if (idx === -1) return null;
        users[idx].password = cleanPass;
        saveLocalUsers(users);
        if (users[idx].username === 'admin') {
            settingsService.updateSettings({ adminPin: cleanPass });
        }
        return users[idx];
    },

    regenerateApiKey(userId) {
        const users = loadLocalUsers();
        const idx = users.findIndex((u) => u.id === userId);
        if (idx === -1) return null;
        users[idx].apiKey = generateApiKey(`ma_${users[idx].username}`);
        saveLocalUsers(users);
        return users[idx];
    },

    deleteUser(userId) {
        const users = loadLocalUsers();
        const target = users.find((u) => u.id === userId);
        if (!target) return false;
        if (target.username === 'admin') {
            throw new Error('No se puede eliminar el Administrador Principal.');
        }
        const next = users.filter((u) => u.id !== userId);
        saveLocalUsers(next);
        return true;
    }
};
