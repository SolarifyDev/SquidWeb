import type { Plugin } from "vite";

/** What stands in for a library file: only the part of it that its importer uses. */
const STAND_INS: Record<string, string> = {
  "\0native-resize-observer": "export default globalThis.ResizeObserver",
  "\0antd-name-path": 'export const toNamePathStr = (name) => [name ?? []].flat().join("_")',
};

/**
 * Three imports inside our libraries bring code that no page needs.
 * Every antd input imports the whole form library for one context, a radio group does so to join a name,
 * and a copy of ResizeObserver comes along for browsers older than our build target.
 */
export function leanLibraries(): Plugin {
  return {
    name: "lean-libraries",
    apply: "build",
    enforce: "pre",
    resolveId(source, importer) {
      if (source === "resize-observer-polyfill") return "\0native-resize-observer";
      if (source === "../form/hooks/useForm" && importer?.endsWith("/antd/es/radio/group.js")) return "\0antd-name-path";
      if (source === "rc-field-form" && importer?.endsWith("/antd/es/form/context.js")) return this.resolve("rc-field-form/es/FormContext", importer);

      return null;
    },
    load: (id) => STAND_INS[id] ?? null,
  };
}
