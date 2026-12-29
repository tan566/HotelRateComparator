import dotenv from 'dotenv';
import path from 'path';
import { createApp } from './app';

dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

const port = Number(process.env.API_PORT || process.env.PORT || 4000);
const app = createApp();

if (!process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`[api] Hotel Rate Comparator API listening on http://localhost:${port}`);
    console.log(`[api] Mock suppliers: /supplierA/hotels and /supplierB/hotels`);
    console.log(`[api] Search endpoint: POST /api/search-hotels`);
  });
}

export default app;
