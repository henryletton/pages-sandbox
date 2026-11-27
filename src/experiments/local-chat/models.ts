export interface LocalModel {
  id: string;
  name: string;
  label: string;
  description: string;
  baseUrl: string;
  libraryUrl: string;
  approximateBytes: number;
  memoryMB: number;
  needsF16: boolean;
  recurrent?: boolean;
}

// These libraries match the pinned WebLLM 0.2.89 dependency. Model files are
// fetched only by the explicit download action, never when this module loads.
const libraryBase =
  "https://raw.githubusercontent.com/mlc-ai/binary-mlc-llm-libs/main/web-llm-models/v0_2_87/base/";

export const MODELS: readonly LocalModel[] = [
  {
    id: "Llama-3.2-1B-Instruct-q4f32_1-MLC",
    name: "Llama 3.2 · 1B",
    label: "START SMALL",
    description: "The lightest download here. A good place to try local chat.",
    baseUrl: "https://huggingface.co/mlc-ai/Llama-3.2-1B-Instruct-q4f32_1-MLC/resolve/main/",
    libraryUrl: libraryBase + "Llama-3.2-1B-Instruct-q4f32_1_cs1k-webgpu.wasm",
    approximateBytes: 720_000_000,
    memoryMB: 1129,
    needsF16: false,
  },
  {
    id: "Qwen3.5-2B-q4f16_1-MLC",
    name: "Qwen 3.5 · 2B",
    label: "MIDDLE GROUND",
    description: "A little more room to think. Requires a GPU with float16 support.",
    baseUrl: "https://huggingface.co/mlc-ai/Qwen3.5-2B-q4f16_1-MLC/resolve/main/",
    libraryUrl: libraryBase + "Qwen3.5-2B-q4f16_1_cs1k-webgpu.wasm",
    approximateBytes: 1_100_000_000,
    memoryMB: 2246,
    needsF16: true,
    recurrent: true,
  },
  {
    id: "Qwen3.5-4B-q4f16_1-MLC",
    name: "Qwen 3.5 · 4B",
    label: "GO LARGER",
    description: "The largest option. Best tried with more GPU memory to spare.",
    baseUrl: "https://huggingface.co/mlc-ai/Qwen3.5-4B-q4f16_1-MLC/resolve/main/",
    libraryUrl: libraryBase + "Qwen3.5-4B-q4f16_1_cs1k-webgpu.wasm",
    approximateBytes: 2_410_000_000,
    memoryMB: 3868,
    needsF16: true,
    recurrent: true,
  },
];

export const DEFAULT_MODEL_ID = MODELS[0].id;
export const CONTEXT_TOKENS = 4096;
export const REPLY_TOKENS = 512;

export function findModel(id: string) {
  return MODELS.find((model) => model.id === id);
}

export function formatBytes(bytes: number) {
  return bytes >= 1_000_000_000
    ? `${(bytes / 1_000_000_000).toFixed(2)} GB`
    : `${Math.ceil(bytes / 1_000_000)} MB`;
}
