const jwt = require('jsonwebtoken');

function authenticate(request, response, next) {
  const authorization =
    request.headers.authorization;

  if (!authorization) {
    return response.status(401).json({
      message: 'Debes iniciar sesión',
    });
  }

  const [type, token] =
    authorization.split(' ');

  if (type !== 'Bearer' || !token) {
    return response.status(401).json({
      message: 'La sesión no es válida',
    });
  }

  try {
    const payload = jwt.verify(
      token,
      process.env.JWT_SECRET,
    );

    if (!payload.usuarioId) {
      return response.status(401).json({
        message: 'La sesión no es válida',
      });
    }

    request.user = {
      id: Number(payload.usuarioId),
      correo: payload.correo,
    };

    next();
  } catch (error) {
    return response.status(401).json({
      message:
        'La sesión ha vencido o no es válida',
    });
  }
}

module.exports = authenticate;