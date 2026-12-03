const express = require('express');

const pool = require('../config/database');
const authenticate = require(
  '../middleware/auth.middleware',
);

const router = express.Router();

// Consultar únicamente los proyectos
// del usuario autenticado.
router.get(
  '/',
  authenticate,
  async (request, response) => {
    try {
      const [rows] = await pool.execute(
        `
          SELECT
            p.id,
            p.titulo,
            p.creado_en,
            h.id AS herramienta_id,
            h.nombre AS herramienta_nombre
          FROM proyectos AS p
          LEFT JOIN proyecto_herramientas AS ph
            ON ph.proyecto_id = p.id
          LEFT JOIN herramientas AS h
            ON h.id = ph.herramienta_id
          WHERE p.usuario_id = ?
          ORDER BY
            p.creado_en DESC,
            p.id DESC,
            h.id ASC
        `,
        [request.user.id],
      );

      const projectsMap = new Map();

      rows.forEach((row) => {
        const projectId = Number(row.id);

        if (!projectsMap.has(projectId)) {
          projectsMap.set(projectId, {
            id: projectId,
            titulo: row.titulo,
            creadoEn: row.creado_en,
            herramientas: [],
          });
        }

        if (row.herramienta_id) {
          projectsMap
            .get(projectId)
            .herramientas.push({
              id: Number(
                row.herramienta_id,
              ),
              nombre:
                row.herramienta_nombre,
            });
        }
      });

      return response.json({
        proyectos: Array.from(
          projectsMap.values(),
        ),
      });
    } catch (error) {
      console.error(
        'Error al consultar proyectos:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible consultar los proyectos',
      });
    }
  },
);

router.get(
  '/:id',
  authenticate,
  async (request, response) => {
    try {
      const projectId = Number(
        request.params.id,
      );

      if (
        !Number.isInteger(projectId) ||
        projectId <= 0
      ) {
        return response.status(400).json({
          message:
            'El identificador del proyecto no es válido.',
        });
      }

      const [rows] = await pool.execute(
        `
          SELECT
            p.id,
            p.titulo,
            p.creado_en,
            h.id AS herramienta_id,
            h.nombre AS herramienta_nombre
          FROM proyectos AS p
          LEFT JOIN proyecto_herramientas AS ph
            ON ph.proyecto_id = p.id
          LEFT JOIN herramientas AS h
            ON h.id = ph.herramienta_id
          WHERE p.id = ?
            AND p.usuario_id = ?
          ORDER BY h.id ASC
        `,
        [
          projectId,
          request.user.id,
        ],
      );

      if (rows.length === 0) {
        return response.status(404).json({
          message:
            'El proyecto no existe o no pertenece al usuario.',
        });
      }

      const project = {
        id: Number(rows[0].id),
        titulo: rows[0].titulo,
        creadoEn: rows[0].creado_en,
        herramientas: [],
      };

      rows.forEach((row) => {
        if (row.herramienta_id !== null) {
          project.herramientas.push({
            id: Number(
              row.herramienta_id,
            ),
            nombre:
              row.herramienta_nombre,
          });
        }
      });

      return response.json({
        proyecto: project,
      });
    } catch (error) {
      console.error(
        'Error al consultar el proyecto:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible consultar el proyecto.',
      });
    }
  },
);

// Crear un proyecto con sus herramientas.
router.post(
  '/',
  authenticate,
  async (request, response) => {
    let connection;

    try {
      const titulo =
        typeof request.body.titulo ===
        'string'
          ? request.body.titulo.trim()
          : '';

      const receivedIds =
        Array.isArray(
          request.body.herramientaIds,
        )
          ? request.body.herramientaIds
          : [];

      const herramientaIds = [
        ...new Set(
          receivedIds
            .map(Number)
            .filter(
              (id) =>
                Number.isInteger(id) &&
                id > 0,
            ),
        ),
      ];

      if (!titulo) {
        return response.status(400).json({
          message:
            'El título del proyecto es obligatorio',
        });
      }

      if (titulo.length > 180) {
        return response.status(400).json({
          message:
            'El título no puede superar 180 caracteres',
        });
      }

      if (herramientaIds.length === 0) {
        return response.status(400).json({
          message:
            'Selecciona al menos una herramienta',
        });
      }

      connection =
        await pool.getConnection();

      await connection.beginTransaction();

      const toolPlaceholders =
        herramientaIds
          .map(() => '?')
          .join(', ');

      const [validTools] =
        await connection.execute(
          `
            SELECT id, nombre
            FROM herramientas
            WHERE activo = TRUE
              AND id IN (
                ${toolPlaceholders}
              )
            ORDER BY id
          `,
          herramientaIds,
        );

      if (
        validTools.length !==
        herramientaIds.length
      ) {
        await connection.rollback();

        return response.status(400).json({
          message:
            'Una o más herramientas no son válidas',
        });
      }

      const [projectResult] =
        await connection.execute(
          `
            INSERT INTO proyectos (
              usuario_id,
              titulo
            )
            VALUES (?, ?)
          `,
          [
            request.user.id,
            titulo,
          ],
        );

      const projectId =
        projectResult.insertId;

      const relationPlaceholders =
        herramientaIds
          .map(() => '(?, ?)')
          .join(', ');

      const relationValues =
        herramientaIds.flatMap(
          (toolId) => [
            projectId,
            toolId,
          ],
        );

      await connection.execute(
        `
          INSERT INTO proyecto_herramientas (
            proyecto_id,
            herramienta_id
          )
          VALUES ${relationPlaceholders}
        `,
        relationValues,
      );

      await connection.commit();

      return response.status(201).json({
        message:
          'Proyecto creado correctamente',

        proyecto: {
          id: Number(projectId),
          titulo,
          herramientas:
            validTools.map((tool) => ({
              id: Number(tool.id),
              nombre: tool.nombre,
            })),
        },
      });
    } catch (error) {
      if (connection) {
        await connection
          .rollback()
          .catch(() => {});
      }

      console.error(
        'Error al crear el proyecto:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible crear el proyecto',
      });
    } finally {
      connection?.release();
    }
  },
);

router.delete(
  '/:id',
  authenticate,
  async (request, response) => {
    try {
      const projectId = Number(request.params.id);
      const userId = request.user.id;

      if (
        !Number.isInteger(projectId) ||
        projectId <= 0
      ) {
        return response.status(400).json({
          message: 'El identificador del proyecto no es válido.',
        });
      }

      const [result] = await pool.execute(
        `
          DELETE FROM proyectos
          WHERE id = ?
            AND usuario_id = ?
        `,
        [projectId, userId],
      );

      if (result.affectedRows === 0) {
        return response.status(404).json({
          message:
            'El proyecto no existe o no pertenece al usuario.',
        });
      }

      return response.json({
        message: 'Proyecto eliminado correctamente.',
      });
    } catch (error) {
      console.error(
        'Error al eliminar el proyecto:',
        error.message,
      );

      return response.status(500).json({
        message: 'No fue posible eliminar el proyecto.',
      });
    }
  },
);

module.exports = router;