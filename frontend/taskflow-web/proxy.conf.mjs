// El destino siempre es local, incluso cuando las pruebas eligen un puerto libre.
const port = Number(process.env.TASKFLOW_API_PORT || 8080);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('TASKFLOW_API_PORT debe estar entre 1 y 65535.');
}

const target = 'http://127.0.0.1:' + port;
export default {
  // Preserve the browser's authority (including the development port) for Origin checks.
  '/api/live': { target, ws: true, changeOrigin: false },
  '/api/**': { target, changeOrigin: true },
};
