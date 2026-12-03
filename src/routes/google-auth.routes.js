require('dotenv').config();

const express = require('express');
const jwt = require('jsonwebtoken');
const {
  OAuth2Client,
} = require('google-auth-library');

const pool = require('../config/database');

const router = express.Router();

const googleClient = new OAuth2Client(
  process.env.GOOGLE_WEB_CLIENT_ID,
);

router.post('/', async (request, response) => {
  const { idToken } = request.body;

  if (!idToken) {
    return response.status(400).json({
      message: 'El token de Google es obligatorio.',
    });
  }

  if (!process.env.GOOGLE_WEB_CLIENT_ID) {
    return response.status(500).json({
      message:
        'La autenticación con Google no está configurada.',
    });
  }

  let googleProfile;

  try {
    const ticket = await googleClient.verifyIdToken({
      idToken,
      audience: process.env.GOOGLE_WEB_CLIENT_ID,
    });

    googleProfile = ticket.getPayload();
  } catch (error) {
    console.error(
      'Token de Google rechazado:',
      error.message,
    );

    return response.status(401).json({
      message: 'El token de Google no es válido.',
    });
  }

  if (
    !googleProfile?.sub ||
    !googleProfile?.email ||
    googleProfile.email_verified !== true
  ) {
    return response.status(401).json({
      message:
        'Google no pudo verificar esta cuenta.',
    });
  }

  const googleId = googleProfile.sub;
  const email = googleProfile.email
    .trim()
    .toLowerCase();

  const googleFirstName = (
    googleProfile.given_name ||
    googleProfile.name ||
    'Usuario'
  ).trim();

  const googleLastName = (
    googleProfile.family_name || ''
  ).trim();

  try {
    let user;

    const [googleUsers] = await pool.execute(
      `
        SELECT
          id,
          nombre,
          apellido,
          correo,
          google_id,
          proveedor,
          foto_perfil
        FROM usuarios
        WHERE google_id = ?
        LIMIT 1
      `,
      [googleId],
    );

    if (googleUsers.length > 0) {
      user = googleUsers[0];
    } else {
      const [emailUsers] = await pool.execute(
        `
          SELECT
            id,
            nombre,
            apellido,
            correo,
            google_id,
            proveedor,
            foto_perfil
          FROM usuarios
          WHERE correo = ?
          LIMIT 1
        `,
        [email],
      );

      if (emailUsers.length > 0) {
        user = emailUsers[0];

        if (
          user.google_id &&
          user.google_id !== googleId
        ) {
          return response.status(409).json({
            message:
              'Este correo ya está relacionado con otra cuenta de Google.',
          });
        }

        if (!user.google_id) {
          await pool.execute(
            `
              UPDATE usuarios
              SET google_id = ?
              WHERE id = ?
            `,
            [googleId, user.id],
          );

          user.google_id = googleId;
        }
      } else {
        const [result] = await pool.execute(
          `
            INSERT INTO usuarios (
              nombre,
              apellido,
              correo,
              password_hash,
              google_id,
              proveedor
            )
            VALUES (?, ?, ?, NULL, ?, 'google')
          `,
          [
            googleFirstName,
            googleLastName,
            email,
            googleId,
          ],
        );

        user = {
          id: result.insertId,
          nombre: googleFirstName,
          apellido: googleLastName,
          correo: email,
          google_id: googleId,
          proveedor: 'google',
          foto_perfil: null,
        };
      }
    }

    const token = jwt.sign(
      {
        usuarioId: Number(user.id),
        correo: user.correo,
      },
      process.env.JWT_SECRET,
      {
        expiresIn:
          process.env.JWT_EXPIRES_IN || '7d',
      },
    );

    return response.json({
      message:
        'Inicio de sesión con Google correcto.',
      token,
      usuario: {
        id: user.id,
        nombre: user.nombre,
        apellido: user.apellido,
        correo: user.correo,
        proveedor: user.proveedor,
        fotoPerfil: user.foto_perfil,
      },
    });
  } catch (error) {
    console.error(
      'Error durante el acceso con Google:',
      error.message,
    );

    return response.status(500).json({
      message:
        'No fue posible iniciar sesión con Google.',
    });
  }
});

module.exports = router;