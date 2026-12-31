import { useEffect, useState } from "react";
import { readProfileAvatar } from "../../lib/profilesApi";

const PRESETS = ["1", "2", "3", "4"] as const;
const previewCache = new Map<string, string>();
const previewPending = new Map<string, Promise<string>>();

function loadAvatarPreview(path: string): Promise<string> {
  const cached = previewCache.get(path);
  if (cached) return Promise.resolve(cached);
  const pending = previewPending.get(path);
  if (pending) return pending;
  const job = readProfileAvatar(path).then((preview) => {
    const next = `data:${preview.mimeType};base64,${preview.dataBase64}`;
    previewCache.set(path, next);
    previewPending.delete(path);
    return next;
  });
  previewPending.set(path, job);
  void job.catch(() => {
    previewPending.delete(path);
  });
  return job;
}

export function avatarSrc(avatar: string | null | undefined): string | null {
  if (!avatar) return null;
  if ((PRESETS as readonly string[]).includes(avatar)) {
    return `/avatars/avatar-${avatar}.jpg`;
  }
  return previewCache.get(avatar) ?? null;
}

export function ProfileAvatar({
  avatar,
  name,
  size = 44,
}: {
  avatar?: string | null;
  name: string;
  size?: number;
}) {
  const preset = avatar && (PRESETS as readonly string[]).includes(avatar)
    ? `/avatars/avatar-${avatar}.jpg`
    : null;
  const [src, setSrc] = useState<string | null>(preset ?? (avatar ? previewCache.get(avatar) ?? null : null));
  const letter = name.trim().slice(0, 1).toUpperCase() || "?";

  useEffect(() => {
    if (!avatar) {
      setSrc(null);
      return;
    }
    if ((PRESETS as readonly string[]).includes(avatar)) {
      setSrc(`/avatars/avatar-${avatar}.jpg`);
      return;
    }
    const cached = previewCache.get(avatar);
    if (cached) {
      setSrc(cached);
      return;
    }
    let dead = false;
    void loadAvatarPreview(avatar)
      .then((next) => {
        if (!dead) setSrc(next);
      })
      .catch(() => {
        if (!dead) setSrc(null);
      });
    return () => {
      dead = true;
    };
  }, [avatar]);

  return (
    <span
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--panel)] text-sm font-semibold"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {src ? (
        <img
          src={src}
          alt=""
          className="block h-full w-full min-h-0 min-w-0 object-cover object-center"
        />
      ) : (
        letter
      )}
    </span>
  );
}

export const AVATAR_PRESETS = PRESETS;

export function AvatarEditButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="app-icon-btn"
      style={{ width: "1.6rem", height: "1.6rem", borderRadius: 8 }}
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M4 20h4l10-10-4-4L4 16v4z" />
        <path d="M13 7l4 4" />
      </svg>
    </button>
  );
}
