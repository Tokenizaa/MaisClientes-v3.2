import express, { type Express } from 'express';

const initialPort = Number(process.env.DEV_PORT || 3000);

async function startServer(): Promise<void> {
  const rootApp = express();
  let resolvedApp: Express | null = null;

  // Begin importing server & initializing app immediately, while opening port 3000 right away
  // so startup health probes never get ECONNREFUSED during module compilation.
  const appPromise: Promise<Express> = import('./server')
    .then(({ createApp }) => createApp())
    .then((app) => {
      resolvedApp = app;
      return app;
    });

  appPromise.catch((error) => {
    console.error('[MaisClientes] Falha ao iniciar:', error);
    process.exit(1);
  });

  rootApp.use(async (req, res, next) => {
    try {
      const app = resolvedApp ?? (await appPromise);
      return app(req, res, next);
    } catch (error) {
      next(error);
    }
  });

  const listen = (port: number): void => {
    const server = rootApp.listen(port, '0.0.0.0', () => {
      const address = server.address();
      const activePort = typeof address === 'object' && address ? address.port : port;

      console.log(
        `[MaisClientes] API disponível em http://localhost:${activePort}`,
      );
    });

    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        console.warn(
          `[MaisClientes] Porta ${port} ocupada; tentando ${port + 1}...`,
        );
        listen(port + 1);
        return;
      }

      console.error('[MaisClientes] Falha ao iniciar:', error);
      process.exit(1);
    });
  };

  listen(initialPort);
}

startServer().catch((error) => {
  console.error('[MaisClientes] Falha ao iniciar:', error);
  process.exit(1);
});
