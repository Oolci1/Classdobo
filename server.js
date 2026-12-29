import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = express();
const port = Number(process.env.PORT) || 3000;
const publicDirectory = path.dirname(fileURLToPath(import.meta.url));

app.disable('x-powered-by');
app.get('/health', (_request, response) => {
  response.status(200).json({ status: 'ok' });
});
app.use(express.static(publicDirectory));

app.listen(port, '0.0.0.0', () => {
  console.log(`ClassDobo is listening on port ${port}`);
});
