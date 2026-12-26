import { invoke } from "@tauri-apps/api/core";

export type PhoneStatus = {
  running: boolean;
  port: number;
  token: string;
  urls: string[];
};

export function phoneBridgeStatus(): Promise<PhoneStatus> {
  return invoke("phone_bridge_status");
}

export function startPhoneBridge(locale: string): Promise<PhoneStatus> {
  return invoke("start_phone_bridge", { locale });
}

export function stopPhoneBridge(): Promise<PhoneStatus> {
  return invoke("stop_phone_bridge");
}

export function resetPhoneBridge(): Promise<PhoneStatus> {
  return invoke("reset_phone_bridge");
}
