import { fileSrc } from "../../lib/fileSrc";

const PRESETS = ["1", "2", "3", "4"] as const;

export function avatarSrc(avatar: string | null | undefined): string | null {
  if (!avatar) return null;
  if ((PRESETS as readonly string[]).includes(avatar)) {
    return `/avatars/avatar-${avatar}.jpg`;
  }
  return fileSrc(avatar);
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
  const src = avatarSrc(avatar);
  const letter = name.trim().slice(0, 1).toUpperCase() || "?";
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border)] bg-[var(--panel)] text-sm font-semibold"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      {src ? (
        <img src={src} alt="" className="h-full w-full object-cover" />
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
