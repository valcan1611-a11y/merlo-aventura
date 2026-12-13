/**
 * API Serverless de Usuarios Administradores (sincronización en Upstash Redis).
 * - GET: devuelve usuarios (sin exponer contraseñas en claro a terceros; incluye apiKey para Pia/owner)
 * - POST: login de administrador (username + password) o guardado de usuarios
 */

const {
    isCloudConfigured,
    getAdminUsersList,
    saveAdminUsersList
} = require('./_lib/store');

module.exports = async function handler(req, res) {
    if (req.method === 'OPTIONS') {
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        return res.status(204).end();
    }

    const cloud = isCloudConfigured();

    try {
        if (req.method === 'GET') {
            const users = await getAdminUsersList();
            return res.status(200).json({ cloud, users });
        }

        if (req.method === 'POST') {
            const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});
            const action = String(body.action || 'login');

            if (action === 'login') {
                const username = String(body.username || '').trim().toLowerCase();
                const password = String(body.password || '').trim();
                const users = await getAdminUsersList();
                const found = users.find(
                    (u) => u.active !== false && u.username.toLowerCase() === username && u.password === password
                );
                if (!found) {
                    return res.status(401).json({ cloud, ok: false, error: 'Usuario o contraseña incorrectos.' });
                }
                const { password: _p, ...safeUser } = found;
                return res.status(200).json({ cloud, ok: true, user: safeUser });
            }

            if (action === 'sync' && Array.isArray(body.users)) {
                if (!cloud) return res.status(200).json({ cloud: false, saved: false });
                await saveAdminUsersList(body.users);
                return res.status(200).json({ cloud: true, saved: true });
            }

            return res.status(400).json({ error: 'Acción inválida.' });
        }

        return res.status(405).json({ error: 'Método no permitido.' });
    } catch (err) {
        console.error('[/api/admin-users] Error:', err);
        return res.status(500).json({ error: 'Error interno gestionando usuarios admin.' });
    }
};
