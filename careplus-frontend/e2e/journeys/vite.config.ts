import rootConfig from "../../vite.config.ts"
import { defineConfig } from "vite"
import path from "node:path"
import { fileURLToPath } from "node:url"

const here = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  ...rootConfig,
  envDir: here,
})
