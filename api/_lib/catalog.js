/**
 * Catálogo compacto del lado servidor para validaciones de cupos y precios
 * en los endpoints de Pia (/api/pia) y administración.
 */

const SERVER_EXCURSIONS = [
    { id: 1, name: 'Pueblo Escondido y Salto del Tigre', priceAdult: 90000, priceChild: 68000, times: ['08:30'], maxCapacity: 8 },
    { id: 2, name: 'Pueblo Escondido', priceAdult: 75000, priceChild: 56000, times: ['09:00'], maxCapacity: 8 },
    { id: 3, name: 'Salto del Tigre', priceAdult: 60000, priceChild: 45000, times: ['09:00'], maxCapacity: 8 },
    { id: 4, name: 'Salto del Tabaquillo', priceAdult: 45000, priceChild: 34000, times: ['09:00'], maxCapacity: 8 },
    { id: 5, name: 'Cascada Hoya de Piedra — Quebrada El Molino', priceAdult: 30000, priceChild: 22000, times: ['09:30', '15:00'], maxCapacity: 8 },
    { id: 6, name: 'Salto del Tigre + Atardecer en el Filo', priceAdult: 65000, priceChild: 49000, times: ['14:30'], maxCapacity: 8 },
    { id: 7, name: 'Trekking Nocturno — Aventura bajo las Estrellas', priceAdult: 60000, priceChild: 45000, times: ['19:30'], maxCapacity: 8 },
    { id: 8, name: 'Los Vallecitos (Parque Natural)', priceAdult: 95000, priceChild: 72000, times: ['08:30'], maxCapacity: 8 },
    { id: 9, name: 'Cerro de Las Ovejas (2.280 msnm) o Cabeza del Indio', priceAdult: 130000, priceChild: 98000, times: ['08:00'], maxCapacity: 8 },
    { id: 10, name: 'Experiencia La Huertita (Fin de Semana Todo Incluido)', priceAdult: 195000, priceChild: 145000, times: ['15:00'], maxCapacity: 16 }
];

const DEFAULT_ADMIN_USERS = [
    {
        id: 'usr-owner',
        username: 'admin',
        displayName: 'Administrador Principal',
        role: 'owner',
        isAI: false,
        password: process.env.ADMIN_DEFAULT_PASSWORD || 'admin2026',
        apiKey: '',
        active: true,
        permissions: {
            viewCalendar: true,
            viewReservations: true,
            createReservation: true,
            manageStatus: true,
            manageSettings: true,
            manageUsers: true
        }
    },
    {
        id: 'usr-pia-ai',
        username: 'pia',
        displayName: 'Pia (Asistente IA)',
        role: 'ai_assistant',
        isAI: true,
        password: process.env.PIA_DEFAULT_PASSWORD || 'pia2026',
        apiKey: process.env.PIA_API_KEY || 'ma_pia_merlo_aventura_2026',
        active: true,
        permissions: {
            viewCalendar: true,
            viewReservations: true,
            createReservation: true,
            manageStatus: false,
            manageSettings: false,
            manageUsers: false
        }
    }
];

module.exports = {
    SERVER_EXCURSIONS,
    DEFAULT_ADMIN_USERS
};
