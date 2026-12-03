const express = require('express');

const pool = require('../config/database');
const authenticate = require(
  '../middleware/auth.middleware',
);

const router = express.Router();

function parseSessionData(value) {
  if (!value) {
    return {};
  }

  if (Buffer.isBuffer(value)) {
    value = value.toString('utf8');
  }

  if (typeof value === 'object') {
    return value;
  }

  try {
    return JSON.parse(value);
  } catch (error) {
    return {};
  }
}

function formatSession(row) {
  return {
    id: Number(row.id),
    proyectoId:
      Number(row.proyecto_id),
    herramientaId:
      Number(row.herramienta_id),
    titulo: row.titulo,
    estado: row.estado,
    datos: parseSessionData(
      row.datos,
    ),
    creadoEn: row.creado_en,
    actualizadoEn:
      row.actualizado_en,
  };
}

function validateSessionBody(body) {
  const title =
    typeof body.titulo === 'string'
      ? body.titulo.trim()
      : '';

  const status =
    typeof body.estado === 'string'
      ? body.estado.trim()
      : '';

  const data = body.datos;

  if (!title) {
    return {
      error:
        'El título de la sesión es obligatorio.',
    };
  }

  if (title.length > 180) {
    return {
      error:
        'El título no puede superar 180 caracteres.',
    };
  }

  if (
    ![
      'borrador',
      'finalizada',
    ].includes(status)
  ) {
    return {
      error:
        'El estado de la sesión no es válido.',
    };
  }

  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data)
  ) {
    return {
      error:
        'Los datos de la herramienta no son válidos.',
    };
  }

  return {
    title,
    status,
    data,
  };
}

async function projectToolBelongsToUser(
  projectId,
  toolId,
  userId,
) {
  const [rows] = await pool.execute(
    `
      SELECT p.id
      FROM proyectos AS p
      INNER JOIN proyecto_herramientas AS ph
        ON ph.proyecto_id = p.id
      WHERE p.id = ?
        AND p.usuario_id = ?
        AND ph.herramienta_id = ?
      LIMIT 1
    `,
    [
      projectId,
      userId,
      toolId,
    ],
  );

  return rows.length > 0;
}

async function getSessionForUser(
  sessionId,
  userId,
) {
  const [rows] = await pool.execute(
    `
      SELECT
        hs.id,
        hs.proyecto_id,
        hs.herramienta_id,
        hs.titulo,
        hs.estado,
        hs.datos,
        hs.creado_en,
        hs.actualizado_en
      FROM herramienta_sesiones AS hs
      INNER JOIN proyectos AS p
        ON p.id = hs.proyecto_id
      WHERE hs.id = ?
        AND p.usuario_id = ?
      LIMIT 1
    `,
    [
      sessionId,
      userId,
    ],
  );

  if (rows.length === 0) {
    return null;
  }

  return formatSession(rows[0]);
}

// Consultar las sesiones de una herramienta
// dentro de un proyecto.
router.get(
  '/projects/:projectId/tools/:toolId',
  authenticate,
  async (request, response) => {
    try {
      const projectId = Number(
        request.params.projectId,
      );

      const toolId = Number(
        request.params.toolId,
      );

      if (
        !Number.isInteger(projectId) ||
        projectId <= 0 ||
        !Number.isInteger(toolId) ||
        toolId <= 0
      ) {
        return response.status(400).json({
          message:
            'El proyecto o la herramienta no son válidos.',
        });
      }

      const hasAccess =
        await projectToolBelongsToUser(
          projectId,
          toolId,
          request.user.id,
        );

      if (!hasAccess) {
        return response.status(404).json({
          message:
            'El proyecto no existe o la herramienta no fue seleccionada.',
        });
      }

      const [rows] = await pool.execute(
        `
          SELECT
            id,
            proyecto_id,
            herramienta_id,
            titulo,
            estado,
            datos,
            creado_en,
            actualizado_en
          FROM herramienta_sesiones
          WHERE proyecto_id = ?
            AND herramienta_id = ?
          ORDER BY
            actualizado_en DESC,
            id DESC
        `,
        [
          projectId,
          toolId,
        ],
      );

      return response.json({
        sesiones:
          rows.map(formatSession),
      });
    } catch (error) {
      console.error(
        'Error al consultar sesiones:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible consultar las sesiones.',
      });
    }
  },
);

// Consultar una sesión individual.
router.get(
  '/:sessionId',
  authenticate,
  async (request, response) => {
    try {
      const sessionId = Number(
        request.params.sessionId,
      );

      if (
        !Number.isInteger(sessionId) ||
        sessionId <= 0
      ) {
        return response.status(400).json({
          message:
            'La sesión no es válida.',
        });
      }

      const session =
        await getSessionForUser(
          sessionId,
          request.user.id,
        );

      if (!session) {
        return response.status(404).json({
          message:
            'La sesión no existe.',
        });
      }

      return response.json({
        sesion: session,
      });
    } catch (error) {
      console.error(
        'Error al consultar la sesión:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible consultar la sesión.',
      });
    }
  },
);

// Crear una sesión.
router.post(
  '/',
  authenticate,
  async (request, response) => {
    try {
      const projectId = Number(
        request.body.proyectoId,
      );

      const toolId = Number(
        request.body.herramientaId,
      );

      if (
        !Number.isInteger(projectId) ||
        projectId <= 0 ||
        !Number.isInteger(toolId) ||
        toolId <= 0
      ) {
        return response.status(400).json({
          message:
            'El proyecto o la herramienta no son válidos.',
        });
      }

      const validation =
        validateSessionBody(
          request.body,
        );

      if (validation.error) {
        return response.status(400).json({
          message: validation.error,
        });
      }

      const hasAccess =
        await projectToolBelongsToUser(
          projectId,
          toolId,
          request.user.id,
        );

      if (!hasAccess) {
        return response.status(404).json({
          message:
            'El proyecto no existe o la herramienta no fue seleccionada.',
        });
      }

      const [result] = await pool.execute(
        `
          INSERT INTO herramienta_sesiones (
            proyecto_id,
            herramienta_id,
            titulo,
            estado,
            datos
          )
          VALUES (?, ?, ?, ?, ?)
        `,
        [
          projectId,
          toolId,
          validation.title,
          validation.status,
          JSON.stringify(
            validation.data,
          ),
        ],
      );

      const session =
        await getSessionForUser(
          result.insertId,
          request.user.id,
        );

      return response.status(201).json({
        message:
          'Sesión creada correctamente.',
        sesion: session,
      });
    } catch (error) {
      console.error(
        'Error al crear la sesión:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible crear la sesión.',
      });
    }
  },
);

// Actualizar una sesión.
router.put(
  '/:sessionId',
  authenticate,
  async (request, response) => {
    try {
      const sessionId = Number(
        request.params.sessionId,
      );

      if (
        !Number.isInteger(sessionId) ||
        sessionId <= 0
      ) {
        return response.status(400).json({
          message:
            'La sesión no es válida.',
        });
      }

      const currentSession =
        await getSessionForUser(
          sessionId,
          request.user.id,
        );

      if (!currentSession) {
        return response.status(404).json({
          message:
            'La sesión no existe.',
        });
      }

      const validation =
        validateSessionBody(
          request.body,
        );

      if (validation.error) {
        return response.status(400).json({
          message: validation.error,
        });
      }

      await pool.execute(
        `
          UPDATE herramienta_sesiones
          SET
            titulo = ?,
            estado = ?,
            datos = ?
          WHERE id = ?
        `,
        [
          validation.title,
          validation.status,
          JSON.stringify(
            validation.data,
          ),
          sessionId,
        ],
      );

      const updatedSession =
        await getSessionForUser(
          sessionId,
          request.user.id,
        );

      return response.json({
        message:
          'Sesión actualizada correctamente.',
        sesion: updatedSession,
      });
    } catch (error) {
      console.error(
        'Error al actualizar la sesión:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible actualizar la sesión.',
      });
    }
  },
);

// Eliminar una sesión.
router.delete(
  '/:sessionId',
  authenticate,
  async (request, response) => {
    try {
      const sessionId = Number(
        request.params.sessionId,
      );

      if (
        !Number.isInteger(sessionId) ||
        sessionId <= 0
      ) {
        return response.status(400).json({
          message:
            'La sesión no es válida.',
        });
      }

      const currentSession =
        await getSessionForUser(
          sessionId,
          request.user.id,
        );

      if (!currentSession) {
        return response.status(404).json({
          message:
            'La sesión no existe.',
        });
      }

      await pool.execute(
        `
          DELETE FROM herramienta_sesiones
          WHERE id = ?
        `,
        [sessionId],
      );

      return response.json({
        message:
          'Sesión eliminada correctamente.',
      });
    } catch (error) {
      console.error(
        'Error al eliminar la sesión:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible eliminar la sesión.',
      });
    }
  },
);

module.exports = router;