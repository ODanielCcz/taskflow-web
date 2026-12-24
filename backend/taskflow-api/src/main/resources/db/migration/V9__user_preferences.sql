CREATE TABLE user_preferences (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    -- NULL follows the device, while an explicit IANA zone travels with the account.
    time_zone VARCHAR(128),
    first_day_of_week SMALLINT NOT NULL DEFAULT 1 CHECK (first_day_of_week IN (0, 1)),
    initial_view TEXT NOT NULL DEFAULT 'hoy' CHECK (initial_view IN (
        'hoy', 'tareas', 'proximas', 'completadas', 'tablero', 'calendario', 'estadisticas', 'papelera'
    )),
    theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('dark', 'light', 'system')),
    in_app_notifications BOOLEAN NOT NULL DEFAULT true,
    email_notifications BOOLEAN NOT NULL DEFAULT false
);
