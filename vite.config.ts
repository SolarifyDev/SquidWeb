/// <reference types="vitest" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import tsconfigPaths from "vite-tsconfig-paths";
import htmlPlugin from "vite-plugin-html-config";
import ImportMetaEnvPlugin from "@import-meta-env/unplugin";
import { leanLibraries } from "./build/leanLibraries";
import { noCircularChunks } from "./build/noCircularChunks";
import { precompressAssets } from "./build/precompressAssets";

const htmlPluginOpt = {
  headScripts: [
    "globalThis.import_meta_env = JSON.parse('\"import_meta_env_placeholder\"')",
  ],
};

const REACT_CORE = /commonjsHelpers|\/node_modules\/(?:react|react-dom|scheduler|react-router|react-router-dom|@remix-run\/router|axios)\//;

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
    leanLibraries(),
    noCircularChunks(),
    precompressAssets(),
  ],
  esbuild: {
    drop: ["debugger"],
  },
  build: {
    target: "es2020",
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        // One hand-made chunk only: what every page needs and what rarely changes. Rollup splits the rest by what each page uses.
        // A second one can end up importing this one and being imported by it, which leaves the app blank.
        manualChunks: (id) => (REACT_CORE.test(id) ? "react-core" : undefined),
        experimentalMinChunkSize: 10_000,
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
    include: ["src/**/*.{test,spec}.{ts,tsx}", "src/**/test.{ts,tsx}", "build/**/*.test.ts"],
    exclude: ["**/node_modules/**", "**/dist/**", "**/.claude/**"],
  },
});
