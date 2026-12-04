require('dotenv').config();

const path = require('path');

const express = require('express');
const cors = require('cors');

const pool = require('./src/config/database');
const authRoutes = require(
  './src/routes/auth.routes',
);
const usersRoutes = require(
  './src/routes/users.routes',
);

const toolsRoutes = require(
  './src/routes/tools.routes',
);

const projectsRoutes = require(
  './src/routes/projects.routes',
);

const aiRoutes = require(
  './src/routes/ai.routes',
);

const toolSessionsRoutes = require(
  './src/routes/tool-sessions.routes',
);

const mapImagesRoutes = require(
  './src/routes/map-images.routes',
);

const walkImagesRoutes = require(
  './src/routes/walk-images.routes',
);

const googleAuthRoutes = require(
  './src/routes/google-auth.routes',
);

const app = express();
const PORT =
  Number(process.env.PORT) || 3000;
  const HOST = '0.0.0.0';

// Permite recibir datos JSON.
app.use(express.json());

// Permite solicitudes durante el desarrollo.
app.use(cors());

// Permite consultar las fotografías guardadas.
app.use(
  '/uploads',
  express.static(
    path.join(__dirname, 'uploads'),
  ),
);

// Rutas de la API.
app.use(
  '/api/auth/google',
  googleAuthRoutes,
);
app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/tools', toolsRoutes);
app.use('/api/projects', projectsRoutes);
app.use('/api/ai', aiRoutes);
app.use(
  '/api/tool-sessions',
  toolSessionsRoutes,
);

app.use(
  '/api/map-images',
  mapImagesRoutes,
);

app.use(
  '/api/walk-images',
  walkImagesRoutes,
);

// Ruta principal.
app.get('/', (request, response) => {
  response.json({
    message: 'API de HANAMI funcionando',
  });
});

// Comprueba la API y MySQL.
app.get(
  '/api/health',
  async (request, response) => {
    try {
      const [result] = await pool.query(
        'SELECT 1 AS conectado',
      );

      response.json({
        status: 'ok',
        api: 'conectada',
        database:
          result[0].conectado === 1
            ? 'conectada'
            : 'sin conexión',
      });
    } catch (error) {
      console.error(
        'Error al conectar con MySQL:',
        error.message,
      );

      response.status(500).json({
        status: 'error',
        message:
          'No fue posible conectar con MySQL',
      });
    }
  },
);

app.listen(
  PORT,
  HOST,
  () => {
    console.log(
      `Servidor HANAMI ejecutándose en ${HOST}:${PORT}`,
    );
  },
);
