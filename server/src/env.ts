/**
 * Carrega variáveis de ambiente ANTES de qualquer outro módulo.
 * Deve ser o primeiro import em index.ts.
 */
import dotenv from "dotenv";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __dirname = dirname(fileURLToPath(import.meta.url));
// Prioriza as variáveis do backend (server/.env), mesmo se PM2 já tiver env antigo carregado.
dotenv.config({ path: join(__dirname, "..", ".env"), override: true });
// Carrega raiz apenas como fallback para chaves não definidas no server/.env.
dotenv.config({ path: join(__dirname, "..", "..", ".env") });
