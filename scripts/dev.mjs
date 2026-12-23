// Servidor local. Usa o deploy.local.json se existir.
import { execFileSync } from "node:child_process";
import { GENERATED, readLocal, writeConfig } from "./local-config.mjs";

const local = readLocal();
if (local) writeConfig(local);
const config = local ? ["--config", GENERATED] : [];
execFileSync("npx", ["wrangler", "dev", "--port", "8788", ...config], { stdio: "inherit" });
