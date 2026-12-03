const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const {
  rateLimit,
} = require('express-rate-limit');

if (!process.env.JWT_SECRET) {
  throw new Error(
    'Falta JWT_SECRET en el archivo .env',
  );
}

const pool = require('../config/database');
const {
  sendPasswordResetCode,
} = require('../config/mailer');

const router = express.Router();
const forgotPasswordLimiter =
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: 'draft-8',
    legacyHeaders: false,

    message: {
      message:
        'Demasiadas solicitudes. Espera unos minutos e inténtalo nuevamente.',
    },
  });

const resetPasswordLimiter =
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: 'draft-8',
    legacyHeaders: false,

    message: {
      message:
        'Demasiados intentos. Espera unos minutos e inténtalo nuevamente.',
    },
  });

// REGISTRO
router.post('/register', async (request, response) => {
  try {
    const {
      nombre,
      apellido,
      correo,
      password,
    } = request.body;

    if (
      !nombre?.trim() ||
      !apellido?.trim() ||
      !correo?.trim() ||
      !password
    ) {
      return response.status(400).json({
        message: 'Todos los campos son obligatorios',
      });
    }

    const correoNormalizado = correo
      .trim()
      .toLowerCase();

    const correoValido =
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        correoNormalizado,
      );

    if (!correoValido) {
      return response.status(400).json({
        message: 'El correo electrónico no es válido',
      });
    }

    if (password.length < 8) {
      return response.status(400).json({
        message:
          'La contraseña debe tener al menos 8 caracteres',
      });
    }

    const [usuariosExistentes] = await pool.execute(
      `
        SELECT id
        FROM usuarios
        WHERE correo = ?
        LIMIT 1
      `,
      [correoNormalizado],
    );

    if (usuariosExistentes.length > 0) {
      return response.status(409).json({
        message:
          'Ya existe una cuenta con este correo electrónico',
      });
    }

    const passwordHash = await bcrypt.hash(
      password,
      12,
    );

    const [resultado] = await pool.execute(
      `
        INSERT INTO usuarios (
          nombre,
          apellido,
          correo,
          password_hash,
          proveedor
        )
        VALUES (?, ?, ?, ?, 'local')
      `,
      [
        nombre.trim(),
        apellido.trim(),
        correoNormalizado,
        passwordHash,
      ],
    );

    return response.status(201).json({
      message: 'Usuario registrado correctamente',
      usuario: {
        id: resultado.insertId,
        nombre: nombre.trim(),
        apellido: apellido.trim(),
        correo: correoNormalizado,
      },
    });
  } catch (error) {
    console.error(
      'Error al registrar el usuario:',
      error,
    );

    if (error.code === 'ER_DUP_ENTRY') {
      return response.status(409).json({
        message:
          'Ya existe una cuenta con este correo electrónico',
      });
    }

    return response.status(500).json({
      message: 'No fue posible registrar el usuario',
    });
  }
});

// INICIO DE SESIÓN
router.post('/login', async (request, response) => {
  try {
    const { correo, password } = request.body;

    if (!correo?.trim() || !password) {
      return response.status(400).json({
        message:
          'El correo y la contraseña son obligatorios',
      });
    }

    const correoNormalizado = correo
      .trim()
      .toLowerCase();

    const [usuarios] = await pool.execute(
      `
        SELECT
          id,
          nombre,
          apellido,
          correo,
          password_hash
        FROM usuarios
        WHERE correo = ?
        LIMIT 1
      `,
      [correoNormalizado],
    );

    if (usuarios.length === 0) {
      return response.status(401).json({
        message: 'Correo o contraseña incorrectos',
      });
    }

    const usuario = usuarios[0];

    if (!usuario.password_hash) {
      return response.status(401).json({
        message: 'Correo o contraseña incorrectos',
      });
    }

    const passwordCorrecto = await bcrypt.compare(
      password,
      usuario.password_hash,
    );

    if (!passwordCorrecto) {
      return response.status(401).json({
        message: 'Correo o contraseña incorrectos',
      });
    }

    const token = jwt.sign(
      {
        usuarioId: usuario.id,
        correo: usuario.correo,
      },
      process.env.JWT_SECRET,
      {
        expiresIn:
          process.env.JWT_EXPIRES_IN || '7d',
      },
    );

    return response.status(200).json({
      message: 'Inicio de sesión correcto',
      token,
      usuario: {
        id: usuario.id,
        nombre: usuario.nombre,
        apellido: usuario.apellido,
        correo: usuario.correo,
      },
    });
  } catch (error) {
    console.error(
      'Error al iniciar sesión:',
      error,
    );

    return response.status(500).json({
      message: 'No fue posible iniciar sesión',
    });
  }
});

// Solicitar un código de recuperación.
router.post(
  '/forgot-password',
  forgotPasswordLimiter,
  async (request, response) => {
    const genericMessage = {
      message:
        'Si el correo está registrado, recibirás un código para restablecer tu contraseña.',
    };

    try {
      const correo =
        typeof request.body.correo ===
        'string'
          ? request.body.correo
              .trim()
              .toLowerCase()
          : '';

      if (!correo) {
        return response.json(
          genericMessage,
        );
      }

      const code = crypto
        .randomInt(100000, 1000000)
        .toString();

      // Se calcula siempre para reducir
      // diferencias entre correos existentes
      // y no registrados.
      const codeHash =
        await bcrypt.hash(code, 10);

      const [users] = await pool.execute(
        `
          SELECT id
          FROM usuarios
          WHERE correo = ?
          LIMIT 1
        `,
        [correo],
      );

      if (users.length === 0) {
        return response.json(
          genericMessage,
        );
      }

      const userId = users[0].id;

      await pool.execute(
        `
          DELETE FROM password_reset_codes
          WHERE usuario_id = ?
            AND usado_en IS NULL
        `,
        [userId],
      );

      const configuredMinutes =
        Number(
          process.env
            .RESET_CODE_EXPIRES_MINUTES,
        );

      const expirationMinutes =
        Number.isFinite(
          configuredMinutes,
        ) &&
        configuredMinutes >= 5 &&
        configuredMinutes <= 30
          ? configuredMinutes
          : 10;

      const expiresAt = new Date(
        Date.now() +
          expirationMinutes * 60 * 1000,
      );

      const [result] =
        await pool.execute(
          `
            INSERT INTO password_reset_codes (
              usuario_id,
              codigo_hash,
              expira_en
            )
            VALUES (?, ?, ?)
          `,
          [
            userId,
            codeHash,
            expiresAt,
          ],
        );

      try {
        await sendPasswordResetCode({
          to: correo,
          code,
        });
      } catch (mailError) {
        await pool.execute(
          `
            DELETE FROM password_reset_codes
            WHERE id = ?
          `,
          [result.insertId],
        );

        console.error(
          'No fue posible enviar el código:',
          mailError.message,
        );
      }

      return response.json(
        genericMessage,
      );
    } catch (error) {
      console.error(
        'Error al solicitar recuperación:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible procesar la solicitud',
      });
    }
  },
);

// Restablecer una contraseña con el código.
router.post(
  '/reset-password',
  resetPasswordLimiter,
  async (request, response) => {
    let connection;

    try {
      const correo =
        typeof request.body.correo ===
        'string'
          ? request.body.correo
              .trim()
              .toLowerCase()
          : '';

      const codigo =
        typeof request.body.codigo ===
        'string'
          ? request.body.codigo.trim()
          : '';

      const newPassword =
        request.body.newPassword;

      if (
        !correo ||
        !/^\d{6}$/.test(codigo) ||
        typeof newPassword !== 'string'
      ) {
        return response.status(400).json({
          message:
            'El código es incorrecto o ha vencido',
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
            'La contraseña nueva no cumple los requisitos de seguridad',
        });
      }

      const [users] = await pool.execute(
        `
          SELECT id
          FROM usuarios
          WHERE correo = ?
          LIMIT 1
        `,
        [correo],
      );

      if (users.length === 0) {
        return response.status(400).json({
          message:
            'El código es incorrecto o ha vencido',
        });
      }

      const userId = users[0].id;

      const [codes] = await pool.execute(
        `
          SELECT
            id,
            codigo_hash,
            intentos
          FROM password_reset_codes
          WHERE usuario_id = ?
            AND usado_en IS NULL
            AND expira_en > NOW()
          ORDER BY id DESC
          LIMIT 1
        `,
        [userId],
      );

      if (
        codes.length === 0 ||
        codes[0].intentos >= 5
      ) {
        return response.status(400).json({
          message:
            'El código es incorrecto o ha vencido',
        });
      }

      const storedCode = codes[0];

      const codeIsCorrect =
        await bcrypt.compare(
          codigo,
          storedCode.codigo_hash,
        );

      if (!codeIsCorrect) {
        await pool.execute(
          `
            UPDATE password_reset_codes
            SET intentos = intentos + 1
            WHERE id = ?
          `,
          [storedCode.id],
        );

        return response.status(400).json({
          message:
            'El código es incorrecto o ha vencido',
        });
      }

      const newPasswordHash =
        await bcrypt.hash(
          newPassword,
          12,
        );

      connection =
        await pool.getConnection();

      await connection.beginTransaction();

      await connection.execute(
        `
          UPDATE usuarios
          SET password_hash = ?
          WHERE id = ?
        `,
        [
          newPasswordHash,
          userId,
        ],
      );

      await connection.execute(
        `
          UPDATE password_reset_codes
          SET usado_en = NOW()
          WHERE usuario_id = ?
            AND usado_en IS NULL
        `,
        [userId],
      );

      await connection.commit();

      return response.json({
        message:
          'Contraseña restablecida correctamente',
      });
    } catch (error) {
      if (connection) {
        await connection
          .rollback()
          .catch(() => {});
      }

      console.error(
        'Error al restablecer contraseña:',
        error,
      );

      return response.status(500).json({
        message:
          'No fue posible restablecer la contraseña',
      });
    } finally {
      connection?.release();
    }
  },
);
module.exports = router;