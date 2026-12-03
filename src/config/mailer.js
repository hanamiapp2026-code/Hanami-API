const nodemailer = require('nodemailer');

const mailUser =
  process.env.MAIL_USER;

const mailAppPassword =
  process.env.MAIL_APP_PASSWORD;

if (!mailUser || !mailAppPassword) {
  throw new Error(
    'Falta configurar MAIL_USER o MAIL_APP_PASSWORD en .env',
  );
}

const transporter =
  nodemailer.createTransport({
    service: 'gmail',

    auth: {
      user: mailUser,
      pass: mailAppPassword,
    },
  });

async function verifyMailer() {
  await transporter.verify();
}

async function sendPasswordResetCode({
  to,
  code,
}) {
  const senderName =
    process.env.MAIL_FROM_NAME ||
    'HANAMI';

  return transporter.sendMail({
    from: {
      name: senderName,
      address: mailUser,
    },

    to,

    subject:
      'Código para restablecer tu contraseña de HANAMI',

    text: [
      'Recibimos una solicitud para restablecer tu contraseña.',
      '',
      `Tu código de verificación es: ${code}`,
      '',
      'El código vence en 10 minutos.',
      'Si no solicitaste este cambio, puedes ignorar el mensaje.',
    ].join('\n'),

    html: `
      <div style="font-family: Arial, sans-serif; color: #17202A;">
        <h2 style="color: #20558A;">
          Restablecer contraseña
        </h2>

        <p>
          Recibimos una solicitud para restablecer
          tu contraseña de HANAMI.
        </p>

        <p>Tu código de verificación es:</p>

        <div
          style="
            display: inline-block;
            padding: 14px 24px;
            border-radius: 10px;
            background: #EAF6FB;
            color: #102235;
            font-size: 30px;
            font-weight: bold;
            letter-spacing: 8px;
          "
        >
          ${code}
        </div>

        <p>
          Este código vence en 10 minutos.
        </p>

        <p style="color: #687179;">
          Si no solicitaste este cambio,
          puedes ignorar este mensaje.
        </p>
      </div>
    `,
  });
}

module.exports = {
  verifyMailer,
  sendPasswordResetCode,
};