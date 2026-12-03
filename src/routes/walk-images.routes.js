const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const express = require('express');
const multer = require('multer');

const pool = require('../config/database');
const authenticate = require(
  '../middleware/auth.middleware',
);

const router = express.Router();

const walksDirectory = path.join(
  __dirname,
  '../../private_uploads/walks',
);

fs.mkdirSync(walksDirectory, {
  recursive: true,
});

const allowedTypes = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const storage = multer.diskStorage({
  destination: (
    request,
    file,
    callback,
  ) => {
    callback(null, walksDirectory);
  },

  filename: (
    request,
    file,
    callback,
  ) => {
    const extension =
      allowedTypes[file.mimetype];

    const fileName = [
      `user-${request.user.id}`,
      Date.now(),
      crypto.randomUUID(),
    ].join('-');

    callback(
      null,
      `${fileName}.${extension}`,
    );
  },
});

const upload = multer({
  storage,

  limits: {
    files: 1,
    fileSize: 8 * 1024 * 1024,
  },

  fileFilter: (
    request,
    file,
    callback,
  ) => {
    if (!allowedTypes[file.mimetype]) {
      callback(
        new Error(
          'Selecciona una imagen JPG, PNG o WEBP.',
        ),
      );

      return;
    }

    callback(null, true);
  },
});

async function removeUploadedFile(
  fileName,
) {
  if (!fileName) {
    return;
  }

  const safeFileName =
    path.basename(fileName);

  const filePath = path.join(
    walksDirectory,
    safeFileName,
  );

  try {
    await fs.promises.unlink(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error(
        'No fue posible eliminar la fotografía del recorrido:',
        error.message,
      );
    }
  }
}

function uploadWalkImage(
  request,
  response,
  next,
) {
  upload.single('image')(
    request,
    response,
    (error) => {
      if (!error) {
        next();
        return;
      }

      if (
        error instanceof
          multer.MulterError &&
        error.code ===
          'LIMIT_FILE_SIZE'
      ) {
        response.status(400).json({
          message:
            'La fotografía no puede superar 8 MB.',
        });

        return;
      }

      response.status(400).json({
        message:
          error.message ||
          'No fue posible procesar la fotografía.',
      });
    },
  );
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

function userOwnsFile(
  fileName,
  userId,
) {
  const safeFileName =
    path.basename(fileName);

  return (
    safeFileName === fileName &&
    safeFileName.startsWith(
      `user-${userId}-`,
    )
  );
}

// Subir una fotografía correspondiente
// a una parada del recorrido comunitario.
router.post(
  '/',
  authenticate,
  uploadWalkImage,
  async (request, response) => {
    const uploadedFileName =
      request.file?.filename;

    try {
      if (!uploadedFileName) {
        return response.status(400).json({
          message:
            'Selecciona una fotografía para la parada.',
        });
      }

      const projectId = Number(
        request.body.projectId,
      );

      const toolId = Number(
        request.body.toolId,
      );

      if (
        !Number.isInteger(projectId) ||
        projectId <= 0 ||
        !Number.isInteger(toolId) ||
        toolId <= 0
      ) {
        await removeUploadedFile(
          uploadedFileName,
        );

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
        await removeUploadedFile(
          uploadedFileName,
        );

        return response.status(404).json({
          message:
            'El proyecto o la herramienta no están disponibles.',
        });
      }

      return response.status(201).json({
        message:
          'Fotografía guardada correctamente.',

        fileName:
          uploadedFileName,
      });
    } catch (error) {
      await removeUploadedFile(
        uploadedFileName,
      );

      console.error(
        'Error al subir la fotografía del recorrido:',
        error.message,
      );

      return response.status(500).json({
        message:
          'No fue posible guardar la fotografía del recorrido.',
      });
    }
  },
);

// Consultar una fotografía privada.
router.get(
  '/:fileName',
  authenticate,
  async (request, response) => {
    const fileName =
      request.params.fileName;

    if (
      !userOwnsFile(
        fileName,
        request.user.id,
      )
    ) {
      return response.status(404).json({
        message:
          'La fotografía no está disponible.',
      });
    }

    const filePath = path.join(
      walksDirectory,
      fileName,
    );

    try {
      await fs.promises.access(
        filePath,
        fs.constants.R_OK,
      );

      return response.sendFile(filePath);
    } catch (error) {
      return response.status(404).json({
        message:
          'La fotografía no existe.',
      });
    }
  },
);

// Eliminar una fotografía del recorrido.
router.delete(
  '/:fileName',
  authenticate,
  async (request, response) => {
    const fileName =
      request.params.fileName;

    if (
      !userOwnsFile(
        fileName,
        request.user.id,
      )
    ) {
      return response.status(404).json({
        message:
          'La fotografía no está disponible.',
      });
    }

    await removeUploadedFile(fileName);

    return response.json({
      message:
        'Fotografía eliminada correctamente.',
    });
  },
);

module.exports = router;