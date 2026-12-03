const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const express = require('express');
const multer = require('multer');

const pool = require('../config/database');

const bcrypt = require('bcryptjs');
const authenticate = require(
  '../middleware/auth.middleware',
);

const router = express.Router();

const uploadsDirectory = path.join(
  __dirname,
  '../../uploads/profile',
);

const mapsDirectory = path.join(
  __dirname,
  '../../private_uploads/maps',
);

const walksDirectory = path.join(
  __dirname,
  '../../private_uploads/walks',
);

fs.mkdirSync(uploadsDirectory, {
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
    callback(null, uploadsDirectory);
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
    fileSize: 5 * 1024 * 1024,
  },

  fileFilter: (
    request,
    file,
    callback,
  ) => {
    if (!allowedTypes[file.mimetype]) {
      callback(
        new Error(
          'Selecciona una imagen JPG, PNG o WEBP',
        ),
      );

      return;
    }

    callback(null, true);
  },
});

function uploadProfilePhoto(
  request,
  response,
  next,
) {
  upload.single('photo')(
    request,
    response,
    (error) => {
      if (!error) {
        next();
        return;
      }

      if (
        error instanceof multer.MulterError &&
        error.code === 'LIMIT_FILE_SIZE'
      ) {
        response.status(400).json({
          message:
            'La imagen no puede superar 5 MB',
        });

        return;
      }

      response.status(400).json({
        message:
          error.message ||
          'No fue posible procesar la imagen',
      });
    },
  );
}

function createPhotoUrl(
  request,
  relativePath,
) {
  if (!relativePath) {
    return null;
  }

  return (
    `${request.protocol}://` +
    `${request.get('host')}` +
    relativePath
  );
}

async function removeLocalPhoto(
  relativePath,
) {
  if (
    !relativePath?.startsWith(
      '/uploads/profile/',
    )
  ) {
    return;
  }

  const fileName = path.basename(
    relativePath,
  );

  const filePath = path.join(
    uploadsDirectory,
    fileName,
  );

  try {
    await fs.promises.unlink(filePath);
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error(
        'No fue posible eliminar la foto anterior:',
        error.message,
      );
    }
  }
}

async function removeUserFiles(
  directory,
  userId,
) {
  try {
    const files =
      await fs.promises.readdir(
        directory,
      );

    const userPrefix =
      `user-${userId}-`;

    const ownedFiles =
      files.filter((fileName) =>
        fileName.startsWith(
          userPrefix,
        ),
      );

    await Promise.allSettled(
      ownedFiles.map((fileName) =>
        fs.promises.unlink(
          path.join(
            directory,
            fileName,
          ),
        ),
      ),
    );
  } catch (error) {
    if (error.code !== 'ENOENT') {
      console.error(
        'No fue posible limpiar los archivos del usuario:',
        error.message,
      );
    }
  }
}

// Consultar el perfil autenticado.
router.get(
  '/me',
  authenticate,
  async (request, response) => {
    try {
      const [users] = await pool.execute(
        `
          SELECT
            id,
            nombre,
            apellido,
            correo,
            proveedor,
            foto_perfil
          FROM usuarios
          WHERE id = ?
          LIMIT 1
        `,
        [request.user.id],
      );

      if (users.length === 0) {
        return response.status(404).json({
          message: 'Usuario no encontrado',
        });
      }

      const user = users[0];

      return response.json({
        usuario: {
          id: user.id,
          nombre: user.nombre,
          apellido: user.apellido,
          correo: user.correo,
          proveedor:
            user.proveedor || 'local',
          fotoPerfil: createPhotoUrl(
            request,
            user.foto_perfil,
          ),
        },
      });
    } catch (error) {
      console.error(
        'Error al consultar el perfil:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible consultar el perfil',
      });
    }
  },
);

// Actualizar nombre y apellido.
router.put(
  '/me',
  authenticate,
  async (request, response) => {
    try {
      const { nombre, apellido } =
        request.body;

      const cleanName =
        typeof nombre === 'string'
          ? nombre.trim()
          : '';

      const cleanLastName =
        typeof apellido === 'string'
          ? apellido.trim()
          : '';

      if (!cleanName || !cleanLastName) {
        return response.status(400).json({
          message:
            'El nombre y el apellido son obligatorios',
        });
      }

      if (
        cleanName.length > 100 ||
        cleanLastName.length > 100
      ) {
        return response.status(400).json({
          message:
            'El nombre o apellido es demasiado largo',
        });
      }

      const [result] = await pool.execute(
        `
          UPDATE usuarios
          SET nombre = ?, apellido = ?
          WHERE id = ?
        `,
        [
          cleanName,
          cleanLastName,
          request.user.id,
        ],
      );

      if (result.affectedRows === 0) {
        return response.status(404).json({
          message: 'Usuario no encontrado',
        });
      }

      const [users] = await pool.execute(
        `
          SELECT
            id,
            nombre,
            apellido,
            correo,
            foto_perfil
          FROM usuarios
          WHERE id = ?
          LIMIT 1
        `,
        [request.user.id],
      );

      const user = users[0];

      return response.json({
        message:
          'Perfil actualizado correctamente',
        usuario: {
          id: user.id,
          nombre: user.nombre,
          apellido: user.apellido,
          correo: user.correo,
          fotoPerfil: createPhotoUrl(
            request,
            user.foto_perfil,
          ),
        },
      });
    } catch (error) {
      console.error(
        'Error al actualizar el perfil:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible actualizar el perfil',
      });
    }
  },
);

// Cambiar la contraseña del usuario autenticado.
router.put(
  '/me/password',
  authenticate,
  async (request, response) => {
    try {
      const {
        currentPassword,
        newPassword,
      } = request.body;

      if (
        !currentPassword ||
        !newPassword
      ) {
        return response.status(400).json({
          message:
            'Escribe la contraseña actual y la nueva',
        });
      }

      const passwordIsValid =
        newPassword.length >= 8 &&
        newPassword.length <= 72 &&
        /[a-z]/.test(newPassword) &&
        /[A-Z]/.test(newPassword) &&
        /[0-9]/.test(newPassword) &&
        /[^A-Za-z0-9]/.test(
          newPassword,
        ) &&
        !/(.)\1\1/.test(newPassword);

      if (!passwordIsValid) {
        return response.status(400).json({
          message:
            'La nueva contraseña no cumple los requisitos de seguridad',
        });
      }

      if (
        currentPassword === newPassword
      ) {
        return response.status(400).json({
          message:
            'La nueva contraseña debe ser diferente a la actual',
        });
      }

      const [users] = await pool.execute(
        `
          SELECT 
            password_hash,
            proveedor
          FROM usuarios
          WHERE id = ?
          LIMIT 1
        `,
        [request.user.id],
      );

      if (users.length === 0) {
        return response.status(404).json({
          message: 'Usuario no encontrado',
        });
      }

      if (
        users[0].proveedor === 'google' &&
        !users[0].password_hash
      ) {
        return response.status(400).json({
            message:
            'La contraseña de esta cuenta es administrada por Google.',
        });
      }

      if (!user[0].password_hash) {
        return response.status(400).json({
            message:
            'Esta cuenta no tiene una contraseña de HANAMI.',
        });
      }

      const currentPasswordIsCorrect =
        await bcrypt.compare(
          currentPassword,
          users[0].password_hash,
        );

      if (!currentPasswordIsCorrect) {
        return response.status(401).json({
          message:
            'La contraseña actual es incorrecta',
        });
      }

      const newPasswordHash =
        await bcrypt.hash(
          newPassword,
          12,
        );

      await pool.execute(
        `
          UPDATE usuarios
          SET password_hash = ?
          WHERE id = ?
        `,
        [
          newPasswordHash,
          request.user.id,
        ],
      );

      return response.json({
        message:
          'Contraseña actualizada correctamente',
      });
    } catch (error) {
      console.error(
        'Error al cambiar la contraseña:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible cambiar la contraseña',
      });
    }
  },
);

// Agregar o cambiar la fotografía.
router.post(
  '/me/photo',
  authenticate,
  uploadProfilePhoto,
  async (request, response) => {
    if (!request.file) {
      return response.status(400).json({
        message: 'Selecciona una imagen',
      });
    }

    try {
      const [users] = await pool.execute(
        `
          SELECT foto_perfil
          FROM usuarios
          WHERE id = ?
          LIMIT 1
        `,
        [request.user.id],
      );

      if (users.length === 0) {
        await fs.promises.unlink(
          request.file.path,
        );

        return response.status(404).json({
          message: 'Usuario no encontrado',
        });
      }

      const previousPhoto =
        users[0].foto_perfil;

      const relativePath =
        `/uploads/profile/` +
        request.file.filename;

      await pool.execute(
        `
          UPDATE usuarios
          SET foto_perfil = ?
          WHERE id = ?
        `,
        [
          relativePath,
          request.user.id,
        ],
      );

      await removeLocalPhoto(
        previousPhoto,
      );

      return response.json({
        message:
          'Fotografía actualizada correctamente',
        fotoPerfil: createPhotoUrl(
          request,
          relativePath,
        ),
      });
    } catch (error) {
      await fs.promises
        .unlink(request.file.path)
        .catch(() => {});

      console.error(
        'Error al actualizar la fotografía:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible actualizar la fotografía',
      });
    }
  },
);

// Eliminar la fotografía actual.
router.delete(
  '/me/photo',
  authenticate,
  async (request, response) => {
    try {
      const [users] = await pool.execute(
        `
          SELECT foto_perfil
          FROM usuarios
          WHERE id = ?
          LIMIT 1
        `,
        [request.user.id],
      );

      if (users.length === 0) {
        return response.status(404).json({
          message: 'Usuario no encontrado',
        });
      }

      const previousPhoto =
        users[0].foto_perfil;

      await pool.execute(
        `
          UPDATE usuarios
          SET foto_perfil = NULL
          WHERE id = ?
        `,
        [request.user.id],
      );

      await removeLocalPhoto(
        previousPhoto,
      );

      return response.json({
        message:
          'Fotografía eliminada correctamente',
        fotoPerfil: null,
      });
    } catch (error) {
      console.error(
        'Error al eliminar la fotografía:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible eliminar la fotografía',
      });
    }
  },
);

// Eliminar permanentemente la cuenta
// del usuario autenticado.
router.delete(
  '/me',
  authenticate,
  async (request, response) => {
    const confirmation =
      typeof request.body
        ?.confirmation === 'string'
        ? request.body.confirmation
            .trim()
            .toUpperCase()
        : '';

    const currentPassword =
      typeof request.body
        ?.currentPassword === 'string'
        ? request.body.currentPassword
        : '';

    if (confirmation !== 'ELIMINAR') {
      return response.status(400).json({
        message:
          'Escribe ELIMINAR para confirmar la eliminación de la cuenta.',
      });
    }

    let connection;

    try {
      connection =
        await pool.getConnection();

      await connection
        .beginTransaction();

      const [users] =
        await connection.execute(
          `
            SELECT
              id,
              password_hash,
              proveedor,
              foto_perfil
            FROM usuarios
            WHERE id = ?
            LIMIT 1
            FOR UPDATE
          `,
          [request.user.id],
        );

      if (users.length === 0) {
        await connection.rollback();

        return response
          .status(404)
          .json({
            message:
              'El usuario no existe.',
          });
      }

      const user = users[0];

      const isGoogleUser =
        user.proveedor === 'google' &&
        !user.password_hash;

      if (!isGoogleUser) {
        if (!currentPassword) {
          await connection.rollback();

          return response
            .status(400)
            .json({
              message:
                'Escribe tu contraseña para eliminar la cuenta.',
            });
        }

        if (!user.password_hash) {
          await connection.rollback();

          return response
            .status(400)
            .json({
              message:
                'No fue posible verificar la contraseña de esta cuenta.',
            });
        }

        const passwordIsCorrect =
          await bcrypt.compare(
            currentPassword,
            user.password_hash,
          );

        if (!passwordIsCorrect) {
          await connection.rollback();

          return response
            .status(401)
            .json({
              message:
                'La contraseña es incorrecta.',
            });
        }
      }

      await connection.execute(
        `
          DELETE FROM usuarios
          WHERE id = ?
        `,
        [request.user.id],
      );

      await connection.commit();

      // La cuenta ya fue eliminada de MySQL.
      // Ahora se limpian sus archivos.
      await Promise.allSettled([
        removeLocalPhoto(
          user.foto_perfil,
        ),

        removeUserFiles(
          uploadsDirectory,
          request.user.id,
        ),

        removeUserFiles(
          mapsDirectory,
          request.user.id,
        ),

        removeUserFiles(
          walksDirectory,
          request.user.id,
        ),
      ]);

      return response.json({
        message:
          'Tu cuenta y sus datos fueron eliminados correctamente.',
      });
    } catch (error) {
      if (connection) {
        await connection
          .rollback()
          .catch(() => {});
      }

      console.error(
        'Error al eliminar la cuenta:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible eliminar la cuenta.',
      });
    } finally {
      connection?.release();
    }
  },
);

module.exports = router;