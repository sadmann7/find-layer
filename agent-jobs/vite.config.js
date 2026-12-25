import vue from "@vitejs/plugin-vue"
import { fileURLToPath } from "node:url"
// The installed package.json is older than the dist copied over it and has no app-text export.
const appText = fileURLToPath(new URL("./node_modules/find-layer/dist/app-text/index.js", import.meta.url))
export default { plugins: [vue()], build: { target: "esnext", minify: false }, resolve: { dedupe: ["react", "react-dom", "vue"], alias: { "find-layer/app-text": appText } } }
