require('dotenv').config();

const {
  verifyMailer,
  sendPasswordResetCode,
} = require('../config/mailer');

async function testMailer() {
  await verifyMailer();

  await sendPasswordResetCode({
    to: process.env.MAIL_USER,
    code: '123456',
  });

  console.log(
    'Correo de prueba enviado correctamente',
  );
}

testMailer().catch((error) => {
  console.error(
    'No fue posible enviar el correo:',
    error.message,
  );

  process.exitCode = 1;
});