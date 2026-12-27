import { createApiApp } from "../server/app.ts";

const app = createApiApp({ finalizeApi404: true });

export default app;
