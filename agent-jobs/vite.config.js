import vue from "@vitejs/plugin-vue"
export default { plugins: [vue()], build: { target: "esnext", minify: false }, resolve: { dedupe: ["react", "react-dom", "vue"] } }
