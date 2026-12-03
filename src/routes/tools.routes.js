const express = require('express');

const pool = require('../config/database');
const authenticate = require(
  '../middleware/auth.middleware',
);

const router = express.Router();

// Consultar el catálogo activo de herramientas.
router.get(
  '/',
  authenticate,
  async (request, response) => {
    try {
      const [tools] = await pool.execute(
        `
          SELECT
            id,
            nombre,
            descripcion
          FROM herramientas
          WHERE activo = TRUE
          ORDER BY id
        `,
      );

      return response.json({
        herramientas: tools.map(
          (tool) => ({
            id: Number(tool.id),
            nombre: tool.nombre,
            descripcion:
              tool.descripcion,
          }),
        ),
      });
    } catch (error) {
      console.error(
        'Error al consultar herramientas:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible consultar las herramientas',
      });
    }
  },
);

module.exports = router;