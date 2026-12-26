import { describe, expect, it } from "vitest";
import { findChunkCycle } from "./noCircularChunks";

describe("findChunkCycle", () => {
  it.each([
    ["no chunks", {}],
    ["a chain", { entry: ["page"], page: ["react"], react: [] }],
    ["two chunks sharing a third", { entry: ["a", "b"], a: ["react"], b: ["react"], react: [] }],
    ["an import that is not a chunk", { entry: ["https://cdn.example.com/x.js"] }],
  ])("accepts %s", (_, imports) => {
    expect(findChunkCycle(imports)).toBeNull();
  });

  it.each([
    ["two chunks importing each other", { entry: ["antd"], antd: ["react"], react: ["antd"] }, ["antd", "react", "antd"]],
    ["a longer way round", { entry: ["a"], a: ["b"], b: ["c"], c: ["a"] }, ["a", "b", "c", "a"]],
    ["a chunk nothing imports", { entry: [], a: ["b"], b: ["a"] }, ["a", "b", "a"]],
  ])("finds %s", (_, imports, cycle) => {
    expect(findChunkCycle(imports)).toEqual(cycle);
  });
});
