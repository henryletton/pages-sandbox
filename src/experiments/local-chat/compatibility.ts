import { MODELS } from "./models.ts";
import type { LocalModel } from "./models.ts";

export interface DeviceCapability {
  checking: boolean;
  supported: boolean;
  f16: boolean;
  mobile: boolean;
  memoryGB?: number;
  message: string;
}

// A conservative policy, not a measurement of available GPU or tab memory.
// iPadOS can identify as macOS, so include its touch-enabled desktop UA.
export function isMobileDevice(userAgent: string, maxTouchPoints: number) {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(userAgent)
    || (/Macintosh/i.test(userAgent) && maxTouchPoints > 1);
}

export function modelBlockReason(model: LocalModel, device: DeviceCapability) {
  if (device.checking) return "Checking this browser…";
  if (!device.supported) return device.message;
  if (model.needsF16 && !device.f16) return "This GPU lacks float16 support. Choose the small float32 model.";
  if (device.mobile && model.memoryMB > 600) {
    return "Unavailable under the phone/tablet memory limit. Choose SmolLM2 for lower memory use.";
  }
  if (device.memoryGB !== undefined && Number.isFinite(device.memoryGB) && device.memoryGB > 0
    && model.memoryMB > device.memoryGB * 1024 / 4) {
    return "Unavailable under the memory estimate for this device. Choose a smaller model.";
  }
  return "";
}

export function availableModels(device: DeviceCapability) {
  return MODELS.filter((model) => !modelBlockReason(model, device));
}

export function preferredModel(modelId: string, device: DeviceCapability) {
  const available = availableModels(device);
  return available.find((model) => model.id === modelId) ?? available[0];
}
