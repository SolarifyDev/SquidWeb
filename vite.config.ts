/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import tsconfigPaths from "vite-tsconfig-paths";
import htmlPlugin from "vite-plugin-html-config";
import ImportMetaEnvPlugin from "@import-meta-env/unplugin";

const htmlPluginOpt = {
  headScripts: [
    "globalThis.import_meta_env = JSON.parse('\"import_meta_env_placeholder\"')",
  ],
};

// https://vitejs.dev/config https://vitest.dev/config
export default defineConfig({
  plugins: [
    react(),
    ImportMetaEnvPlugin.vite({
      example: ".env.example",
      env: ".env",
    }),
    tsconfigPaths(),
    htmlPlugin(htmlPluginOpt),
  ],
  esbuild: {
    drop: ["debugger"],
  },
  build: {
    target: "es2020",
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("@codemirror") || id.includes("@lezer") || id.includes("@uiw/react-codemirror")) {
            return "vendor-codemirror";
          }
          if (
            id.includes("react-markdown")
            || id.includes("remark-")
            || id.includes("rehype-")
            || id.includes("unified")
            || id.includes("mdast")
            || id.includes("hast")
            || id.includes("micromark")
          ) {
            return "vendor-markdown";
          }
          if (id.includes("js-yaml")) return "vendor-yaml";
          if (id.includes("@ant-design/icons")) return "vendor-antd-icons";
          if (id.includes("/antd/") || id.includes("/rc-") || id.includes("@ant-design/")) {
            return "vendor-antd";
          }
          if (id.includes("react-router") || id.includes("@remix-run/router")) {
            return "vendor-router";
          }
          if (id.includes("/react/") || id.includes("/react-dom/") || id.includes("/scheduler/")) {
            return "vendor-react";
          }
          if (id.includes("/axios/")) return "vendor-http";
          return undefined;
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: process.env.VITE_PROXY_TARGET || 'https://localhost:7078',
        changeOrigin: true,
        secure: false,
        ws: true,
      },
      '/auth': {
        target: process.env.VITE_PROXY_TARGET || 'https://localhost:7078',
        changeOrigin: true,
        secure: false,
      },
    },
  },
  test: {
    globals: true,
    environment: "happy-dom",
    setupFiles: ".vitest/setup",
    include: ["src/**/*.{test,spec}.{ts,tsx}", "src/**/test.{ts,tsx}"],
    exclude: ["**/node_modules/**", "**/dist/**", "**/.claude/**"],
  },
});
