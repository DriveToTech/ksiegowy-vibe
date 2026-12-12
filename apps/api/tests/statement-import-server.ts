import { buildApp } from '../src/app.js';

async function startStatementImportTestServer() {
  const server = await buildApp({ logger: false });
  await server.prisma.user.upsert({
    where: { id: 'statement-import-browser-user' },
    update: {},
    create: { id: 'statement-import-browser-user', email: 'statement-import-browser@example.test', name: 'Statement Import' },
  });
  await server.listen({ host: '127.0.0.1', port: 3199 });
}

void startStatementImportTestServer();
