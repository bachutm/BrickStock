import { invoke } from "@tauri-apps/api/core";

export type ProfileSummary = {
  id: string;
  name: string;
  hasPassword: boolean;
  avatar?: string | null;
};

export function prepareProfiles(): Promise<ProfileSummary[]> {
  return invoke("prepare_profiles");
}

export function listProfiles(): Promise<ProfileSummary[]> {
  return invoke("list_profiles");
}

export function createProfile(name: string): Promise<ProfileSummary> {
  return invoke("create_profile", { name });
}

export function renameProfile(id: string, name: string): Promise<void> {
  return invoke("rename_profile", { id, name });
}

export function deleteProfile(
  id: string,
  password?: string,
  deleteBackups = false,
): Promise<void> {
  return invoke("delete_profile", {
    id,
    password: password ?? null,
    deleteBackups,
  });
}

export function openProfile(id: string, password?: string): Promise<ProfileSummary> {
  return invoke("open_profile", { id, password: password ?? null });
}

export function closeProfile(): Promise<void> {
  return invoke("close_profile");
}

export function activeProfile(): Promise<ProfileSummary | null> {
  return invoke("active_profile");
}

export function setProfilePassword(password: string, currentPassword?: string): Promise<void> {
  return invoke("set_profile_password", {
    password,
    currentPassword: currentPassword ?? null,
  });
}

export function clearProfilePassword(currentPassword: string): Promise<void> {
  return invoke("clear_profile_password", { currentPassword });
}

export function profileHintQuestion(id: string): Promise<string | null> {
  return invoke("profile_hint_question", { id });
}

export function setProfileAvatar(id: string, avatar: string | null): Promise<ProfileSummary> {
  return invoke("set_profile_avatar", { id, avatar });
}

export function setProfileAvatarFile(id: string, path: string): Promise<ProfileSummary> {
  return invoke("set_profile_avatar_file", { id, path });
}

export type AvatarPreview = {
  mimeType: string;
  dataBase64: string;
};

export function readProfileAvatar(path: string): Promise<AvatarPreview> {
  return invoke("read_profile_avatar", { path });
}

export function checkHintAnswer(answer: string): Promise<boolean> {
  return invoke("check_hint_answer", { answer });
}

export function replaceResetHint(
  answer: string,
  question: string,
  newAnswer: string,
): Promise<void> {
  return invoke("replace_reset_hint", { answer, question, newAnswer });
}

export function recoverProfilePassword(
  id: string,
  answer: string,
  newPassword: string,
): Promise<void> {
  return invoke("recover_profile_password", { id, answer, newPassword });
}

export const PROFILE_CHANGED = "brickstock-profile-changed";

export function notifyProfileChanged(): void {
  window.dispatchEvent(new Event(PROFILE_CHANGED));
}
